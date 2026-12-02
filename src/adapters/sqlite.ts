import { closeSync, existsSync, openSync, statSync } from 'node:fs';
import type { CredentialStore } from './types.js';
import type { CredentialMeta, ListOptions, SealedRecord, SearchOptions } from '../types.js';
import { SQLITE_TABLE_DDL, TABLE } from './schema.js';

interface Db {
  exec(sql: string): unknown;
  prepare(sql: string): {
    run(...args: unknown[]): unknown;
    get(...args: unknown[]): Record<string, unknown> | undefined;
    all(...args: unknown[]): Record<string, unknown>[];
  };
}

interface DatabaseCtor {
  new (path: string): Db;
}

interface DbRow {
  id: string;
  namespace: string;
  name: string;
  description: string | null;
  tags: string;
  provider: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
  last_accessed_at: string | null;
  expires_at: string | null;
  secret_ciphertext: string;
  secret_iv: string;
  secret_tag: string;
  key_id: string;
}

function toMeta(r: DbRow): CredentialMeta {
  return {
    id: r.id,
    namespace: r.namespace,
    name: r.name,
    description: r.description,
    tags: JSON.parse(r.tags) as string[],
    provider: r.provider,
    metadata: JSON.parse(r.metadata) as Record<string, unknown>,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastAccessedAt: r.last_accessed_at,
    expiresAt: r.expires_at,
  };
}

function toRecord(r: DbRow): SealedRecord {
  return {
    ...toMeta(r),
    secretCiphertext: r.secret_ciphertext,
    secretIv: r.secret_iv,
    secretTag: r.secret_tag,
    keyId: r.key_id,
  };
}

/**
 * Keep the vault file private. A new file is created with mode 0600 before
 * SQLite opens it, so it never exists with the umask's looser mode. If that
 * create fails (say the directory is missing), it is skipped and better-sqlite3
 * raises its own error when it opens the path, the same error as without this
 * step. An existing regular file that its group or others can read gets one
 * warning; it is not changed. Skipped for ':memory:', the empty (temporary)
 * path and on Windows.
 */
function protectFile(path: string): void {
  if (path === ':memory:' || path === '' || process.platform === 'win32') return;
  if (!existsSync(path)) {
    try {
      closeSync(openSync(path, 'a', 0o600));
    } catch {
      // Let new Database(path) fail with its usual error instead.
    }
    return;
  }
  const stat = statSync(path);
  if (stat.isFile() && (stat.mode & 0o077) !== 0) {
    console.error(
      `cryptofort: ${path} can be read by its group or others; run chmod 600 on it to keep the vault private`,
    );
  }
}

export class SqliteAdapter implements CredentialStore {
  private readonly path: string;
  private db: Db | undefined;

  constructor(path = 'cryptofort.db') {
    this.path = path;
  }

  async init(): Promise<void> {
    // Load the native driver lazily so merely importing cryptofort (e.g. for the
    // Supabase adapter) does not require better-sqlite3 to be installed.
    const mod = (await import('better-sqlite3')) as unknown as {
      default?: DatabaseCtor;
    } & DatabaseCtor;
    const Database = mod.default ?? mod;
    protectFile(this.path);
    this.db = new Database(this.path);
    this.db.exec(SQLITE_TABLE_DDL);
    // SQLite has no `add column if not exists`, so probe for columns added
    // after the first release and alter a pre-existing table into shape.
    const columns = this.db.prepare(`select name from pragma_table_info('${TABLE}')`).all() as {
      name: string;
    }[];
    if (!columns.some((c) => c.name === 'expires_at')) {
      this.db.exec(`alter table ${TABLE} add column expires_at text`);
    }
  }

  private conn(): Db {
    if (!this.db) throw new Error('cryptofort: SqliteAdapter.init() must be called before use');
    return this.db;
  }

  async insert(row: SealedRecord): Promise<void> {
    this.conn()
      .prepare(
        `insert into ${TABLE}
         (id, namespace, name, description, tags, provider, metadata,
          created_at, updated_at, last_accessed_at, expires_at,
          secret_ciphertext, secret_iv, secret_tag, key_id)
         values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        row.id,
        row.namespace,
        row.name,
        row.description,
        JSON.stringify(row.tags),
        row.provider,
        JSON.stringify(row.metadata),
        row.createdAt,
        row.updatedAt,
        row.lastAccessedAt,
        row.expiresAt,
        row.secretCiphertext,
        row.secretIv,
        row.secretTag,
        row.keyId,
      );
  }

  async update(namespace: string, name: string, patch: Partial<SealedRecord>): Promise<void> {
    const map: Record<string, string> = {
      description: 'description',
      provider: 'provider',
      secretCiphertext: 'secret_ciphertext',
      secretIv: 'secret_iv',
      secretTag: 'secret_tag',
      keyId: 'key_id',
      updatedAt: 'updated_at',
      lastAccessedAt: 'last_accessed_at',
      expiresAt: 'expires_at',
    };
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, col] of Object.entries(map)) {
      if (k in patch) {
        sets.push(`${col} = ?`);
        vals.push((patch as Record<string, unknown>)[k]);
      }
    }
    if ('tags' in patch) {
      sets.push('tags = ?');
      vals.push(JSON.stringify(patch.tags));
    }
    if ('metadata' in patch) {
      sets.push('metadata = ?');
      vals.push(JSON.stringify(patch.metadata));
    }
    if (sets.length === 0) return;
    vals.push(namespace, name);
    this.conn()
      .prepare(`update ${TABLE} set ${sets.join(', ')} where namespace = ? and name = ?`)
      .run(...vals);
  }

  async findByName(namespace: string, name: string): Promise<SealedRecord | null> {
    const r = this.conn()
      .prepare(`select * from ${TABLE} where namespace = ? and name = ?`)
      .get(namespace, name) as DbRow | undefined;
    return r ? toRecord(r) : null;
  }

  async searchMeta(query: string, opts: SearchOptions): Promise<CredentialMeta[]> {
    const where: string[] = [];
    const vals: unknown[] = [];
    if (opts.namespace) {
      where.push('namespace = ?');
      vals.push(opts.namespace);
    }
    if (query) {
      const like = `%${query.toLowerCase()}%`;
      where.push(
        "(lower(name) like ? or lower(coalesce(description,'')) like ? or lower(coalesce(provider,'')) like ? or lower(tags) like ?)",
      );
      vals.push(like, like, like, like);
    }
    for (const tag of opts.tags ?? []) {
      where.push('tags like ?');
      vals.push(`%"${tag}"%`);
    }
    let sql = `select * from ${TABLE}`;
    if (where.length) sql += ' where ' + where.join(' and ');
    sql += ' order by name asc';
    if (opts.limit) sql += ` limit ${Number(opts.limit)}`;
    const rows = this.conn()
      .prepare(sql)
      .all(...vals) as unknown as DbRow[];
    return rows.map(toMeta);
  }

  async listMeta(opts: ListOptions): Promise<CredentialMeta[]> {
    return this.searchMeta('', { namespace: opts.namespace, tags: opts.tags });
  }

  async remove(namespace: string, name: string): Promise<void> {
    this.conn()
      .prepare(`delete from ${TABLE} where namespace = ? and name = ?`)
      .run(namespace, name);
  }

  async removeExpired(now: string): Promise<number> {
    const info = this.conn()
      .prepare(`delete from ${TABLE} where expires_at is not null and expires_at <= ?`)
      .run(now) as { changes?: number };
    return info?.changes ?? 0;
  }

  async touchAccessed(namespace: string, name: string): Promise<void> {
    this.conn()
      .prepare(`update ${TABLE} set last_accessed_at = ? where namespace = ? and name = ?`)
      .run(new Date().toISOString(), namespace, name);
  }
}
