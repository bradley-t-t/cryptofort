import type { SupabaseClient } from '@supabase/supabase-js';
import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import type { Sql } from './PostgresService.js';
import type {
  CredentialMeta,
  SealedRecord,
  SealedSecret,
} from '../../models/credentials/SealedRecord.js';
import type { ListOptions, SearchOptions } from '../../models/credentials/CredentialInput.js';
import {
  POSTGRES_INDEX_DDL,
  POSTGRES_RLS_DDL,
  POSTGRES_TABLE_DDL,
  TABLE,
} from '../../constants/stores/SchemaConstants.js';
import {
  type PgRow,
  toMeta,
  toPatch,
  toRecord,
  toRow,
} from '../../utils/stores/PostgresRowUtility.js';

const META_COLUMNS =
  'id, namespace, name, description, tags, provider, metadata, created_at, updated_at, last_accessed_at, expires_at';

function check(op: string, error: { message: string } | null): void {
  if (error) throw new Error(`cryptofort: ${op} failed: ${error.message}`);
}

function isUndefinedTable(err: { code?: string; message?: string }): boolean {
  const code = err.code ?? '';
  const msg = err.message ?? '';
  // 42P01 is the Postgres undefined_table SQLSTATE; PGRST205 is PostgREST's
  // "Could not find the table ... in the schema cache".
  return code === '42P01' || code === 'PGRST205' || /does not exist|find the table/i.test(msg);
}

export interface SupabaseAdapterOptions {
  // Direct Postgres connection used only to create a missing schema, since PostgREST cannot run
  // DDL. Reads and writes still use the Supabase client. Set from CRYPTOFORT_SUPABASE_DB_URL.
  provisioner?: Sql;
}

export class SupabaseAdapter implements CredentialStore {
  private readonly provisioner?: Sql;

  constructor(
    private readonly client: SupabaseClient,
    opts: SupabaseAdapterOptions = {},
  ) {
    this.provisioner = opts.provisioner;
  }

  // Creates a missing table through the direct connection, because PostgREST cannot run DDL. When
  // the table exists this is one cheap probe, so it is safe on every start.
  async init(): Promise<void> {
    const { error } = await this.client.from(TABLE).select('id').limit(1);
    if (!error) return;
    if (!isUndefinedTable(error)) {
      // Not a missing table (auth, network): warn and let the real operations report it, rather
      // than provisioning over the problem or stopping the server.
      console.error(`cryptofort: could not verify Supabase schema: ${error.message}`);
      return;
    }
    if (!this.provisioner) {
      throw new Error(
        `cryptofort: table "${TABLE}" does not exist and no provisioning connection is configured. ` +
          `Set CRYPTOFORT_SUPABASE_DB_URL to a direct Postgres connection string so CryptoFort can ` +
          `create the schema automatically.`,
      );
    }
    await this.provisioner.unsafe(POSTGRES_TABLE_DDL);
    for (const ddl of POSTGRES_INDEX_DDL) await this.provisioner.unsafe(ddl);
    await this.provisioner.unsafe(POSTGRES_RLS_DDL);
  }

  async insert(row: SealedRecord): Promise<void> {
    const { error } = await this.client.from(TABLE).insert(toRow(row));
    check('insert', error);
  }

  async update(namespace: string, name: string, patch: Partial<SealedRecord>): Promise<void> {
    const { error } = await this.client
      .from(TABLE)
      .update(toPatch(patch))
      .eq('namespace', namespace)
      .eq('name', name);
    check('update', error);
  }

  async reseal(
    namespace: string,
    name: string,
    openedIv: string,
    sealed: SealedSecret,
  ): Promise<void> {
    const { error } = await this.client
      .from(TABLE)
      .update(toPatch(sealed))
      .eq('namespace', namespace)
      .eq('name', name)
      .eq('secret_iv', openedIv);
    check('reseal', error);
  }

  async findByName(namespace: string, name: string): Promise<SealedRecord | null> {
    const { data, error } = await this.client
      .from(TABLE)
      .select('*')
      .eq('namespace', namespace)
      .eq('name', name)
      .maybeSingle();
    check('findByName', error);
    return data ? toRecord(data as PgRow) : null;
  }

  async searchMeta(query: string, opts: SearchOptions): Promise<CredentialMeta[]> {
    let q = this.client.from(TABLE).select(META_COLUMNS);
    if (opts.namespace) q = q.eq('namespace', opts.namespace);
    if (query) {
      // PostgREST parses .or() as a filter grammar where commas and dots are syntax. Quote the value
      // and escape backslashes and quotes, or a query could break out and inject conditions.
      const escaped = query.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const like = `"%${escaped}%"`;
      q = q.or(`name.ilike.${like},description.ilike.${like},provider.ilike.${like}`);
    }
    if (opts.tags && opts.tags.length) q = q.contains('tags', opts.tags);
    q = q.order('name');
    if (opts.limit) q = q.limit(opts.limit);
    const { data, error } = await q;
    check('search', error);
    return (data as PgRow[]).map(toMeta);
  }

  async listMeta(opts: ListOptions): Promise<CredentialMeta[]> {
    return this.searchMeta('', { namespace: opts.namespace, tags: opts.tags });
  }

  async remove(namespace: string, name: string): Promise<void> {
    const { error } = await this.client
      .from(TABLE)
      .delete()
      .eq('namespace', namespace)
      .eq('name', name);
    check('remove', error);
  }

  async removeUnchanged(namespace: string, name: string, readIv: string): Promise<boolean> {
    const { data, error } = await this.client
      .from(TABLE)
      .delete()
      .eq('namespace', namespace)
      .eq('name', name)
      .eq('secret_iv', readIv)
      .select('id');
    check('remove', error);
    return (data ?? []).length > 0;
  }

  async removeExpired(now: string): Promise<number> {
    const { data, error } = await this.client
      .from(TABLE)
      .delete()
      .not('expires_at', 'is', null)
      .lte('expires_at', now)
      .select('id');
    check('purge', error);
    return (data ?? []).length;
  }

  async touchAccessed(namespace: string, name: string): Promise<void> {
    const { error } = await this.client
      .from(TABLE)
      .update({ last_accessed_at: new Date().toISOString() })
      .eq('namespace', namespace)
      .eq('name', name);
    check('touch', error);
  }
}
