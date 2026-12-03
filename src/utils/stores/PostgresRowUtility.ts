import type { CredentialMeta, SealedRecord } from '../../models/credentials/SealedRecord.js';

/** A row of cryptofort_credentials as Postgres and Supabase return it. */
// A type alias, not an interface, so it fits `Record<string, unknown>` for `sql(row)`.
export type PgRow = {
  id: string;
  namespace: string;
  name: string;
  description: string | null;
  tags: string[];
  provider: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  last_accessed_at: string | null;
  expires_at: string | null;
  secret_ciphertext: string;
  secret_iv: string;
  secret_tag: string;
  key_id: string;
};

export function toMeta(r: PgRow): CredentialMeta {
  return {
    id: r.id,
    namespace: r.namespace,
    name: r.name,
    description: r.description,
    tags: r.tags ?? [],
    provider: r.provider,
    metadata: r.metadata ?? {},
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastAccessedAt: r.last_accessed_at,
    expiresAt: r.expires_at,
  };
}

export function toRecord(r: PgRow): SealedRecord {
  return {
    ...toMeta(r),
    secretCiphertext: r.secret_ciphertext,
    secretIv: r.secret_iv,
    secretTag: r.secret_tag,
    keyId: r.key_id,
  };
}

/** Insert payload. Key order sets the column order of the generated insert. */
export function toRow(record: SealedRecord): PgRow {
  return {
    id: record.id,
    namespace: record.namespace,
    name: record.name,
    description: record.description,
    tags: record.tags,
    provider: record.provider,
    metadata: record.metadata,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
    last_accessed_at: record.lastAccessedAt,
    expires_at: record.expiresAt,
    secret_ciphertext: record.secretCiphertext,
    secret_iv: record.secretIv,
    secret_tag: record.secretTag,
    key_id: record.keyId,
  };
}

/** Columns for an update. Key order sets the order of the SET columns. */
export function toPatch(patch: Partial<SealedRecord>): Record<string, unknown> {
  const map: Record<string, string> = {
    description: 'description',
    tags: 'tags',
    provider: 'provider',
    metadata: 'metadata',
    updatedAt: 'updated_at',
    lastAccessedAt: 'last_accessed_at',
    expiresAt: 'expires_at',
    secretCiphertext: 'secret_ciphertext',
    secretIv: 'secret_iv',
    secretTag: 'secret_tag',
    keyId: 'key_id',
  };
  const out: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(map)) {
    if (k in patch) out[col] = (patch as Record<string, unknown>)[k];
  }
  return out;
}
