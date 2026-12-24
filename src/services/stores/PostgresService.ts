import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import type {
  CredentialMeta,
  SealedRecord,
  SealedSecret,
} from '../../models/credentials/SealedRecord.js';
import type { ListOptions, SearchOptions } from '../../models/credentials/CredentialInput.js';
import { POSTGRES_INDEX_DDL, POSTGRES_TABLE_DDL } from '../../constants/stores/SchemaConstants.js';
import {
  type PgRow,
  toMeta,
  toPatch,
  toRecord,
  toRow,
} from '../../utils/stores/PostgresRowUtility.js';

// Declared as methods, then pulled out: TypeScript checks method parameters loosely, so a real
// porsager client, whose parameters are narrower than `unknown`, fits `Sql` without a cast.
type Query = {
  call(
    strings: TemplateStringsArray,
    ...args: unknown[]
  ): PromiseLike<readonly Record<string, unknown>[]>;
}['call'];
type Fragment = {
  call(values: Record<string, unknown> | Record<string, unknown>[], ...columns: string[]): unknown;
}['call'];

/** The part of porsager `postgres` used here: a tagged template that runs a query and resolves to
 * rows, and `sql(object)`, which builds the column list of an insert or update. */
export interface Sql extends Query, Fragment {
  unsafe(query: string): unknown;
}

export class PostgresAdapter implements CredentialStore {
  constructor(private readonly sql: Sql) {}

  async init(): Promise<void> {
    await this.sql.unsafe(POSTGRES_TABLE_DDL);
    for (const ddl of POSTGRES_INDEX_DDL) await this.sql.unsafe(ddl);
  }

  async insert(row: SealedRecord): Promise<void> {
    await this.sql`insert into cryptofort_credentials ${this.sql(toRow(row))}`;
  }

  async update(namespace: string, name: string, patch: Partial<SealedRecord>): Promise<void> {
    const payload = toPatch(patch);
    if (!Object.keys(payload).length) return;
    await this.sql`update cryptofort_credentials set ${this.sql(payload)}
      where namespace = ${namespace} and name = ${name}`;
  }

  async reseal(
    namespace: string,
    name: string,
    openedIv: string,
    sealed: SealedSecret,
  ): Promise<void> {
    await this.sql`update cryptofort_credentials set ${this.sql(toPatch(sealed))}
      where namespace = ${namespace} and name = ${name} and secret_iv = ${openedIv}`;
  }

  async findByName(namespace: string, name: string): Promise<SealedRecord | null> {
    const rows = (await this.sql`select * from cryptofort_credentials
      where namespace = ${namespace} and name = ${name} limit 1`) as unknown as PgRow[];
    return rows.length ? toRecord(rows[0]) : null;
  }

  async searchMeta(query: string, opts: SearchOptions): Promise<CredentialMeta[]> {
    const like = `%${query}%`;
    const rows = (await this.sql`
      select id, namespace, name, description, tags, provider, metadata,
             created_at, updated_at, last_accessed_at, expires_at
      from cryptofort_credentials
      where (${!opts.namespace} or namespace = ${opts.namespace ?? ''})
        and (${!query} or name ilike ${like} or description ilike ${like} or provider ilike ${like})
        and (${!opts.tags || !opts.tags.length} or tags @> ${opts.tags ?? []})
      order by name asc
      limit ${opts.limit ?? 1000}`) as unknown as PgRow[];
    return rows.map(toMeta);
  }

  async listMeta(opts: ListOptions): Promise<CredentialMeta[]> {
    return this.searchMeta('', { namespace: opts.namespace, tags: opts.tags });
  }

  async remove(namespace: string, name: string): Promise<void> {
    await this.sql`delete from cryptofort_credentials
      where namespace = ${namespace} and name = ${name}`;
  }

  async removeUnchanged(namespace: string, name: string, readIv: string): Promise<boolean> {
    const rows = await this.sql`delete from cryptofort_credentials
      where namespace = ${namespace} and name = ${name} and secret_iv = ${readIv}
      returning id`;
    return rows.length > 0;
  }

  async removeExpired(now: string): Promise<number> {
    const rows = await this.sql`delete from cryptofort_credentials
      where expires_at is not null and expires_at <= ${now}
      returning id`;
    return rows.length;
  }

  async touchAccessed(namespace: string, name: string): Promise<void> {
    await this.sql`update cryptofort_credentials set last_accessed_at = now()
      where namespace = ${namespace} and name = ${name}`;
  }
}
