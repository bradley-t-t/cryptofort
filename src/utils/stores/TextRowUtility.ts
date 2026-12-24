import type { CredentialMeta, SealedRecord } from '../../models/credentials/SealedRecord.js';
import { toPatch } from './PostgresRowUtility.js';

/** A credential with every value as text, so any database can hold it. Tags and metadata are JSON. */
export type TextRow = Record<string, string | null>;

export const META_COLUMNS = [
  'id',
  'namespace',
  'name',
  'description',
  'tags',
  'provider',
  'metadata',
  'created_at',
  'updated_at',
  'last_accessed_at',
  'expires_at',
] as const;

export const SEALED_COLUMNS = ['secret_ciphertext', 'secret_iv', 'secret_tag', 'key_id'] as const;

export const COLUMNS = [...META_COLUMNS, ...SEALED_COLUMNS];

const encode = (value: unknown): string | null =>
  value === null || value === undefined || typeof value === 'string'
    ? (value ?? null)
    : JSON.stringify(value);

export function toTextPatch(patch: Partial<SealedRecord>): TextRow {
  return Object.fromEntries(Object.entries(toPatch(patch)).map(([k, v]) => [k, encode(v)]));
}

export function toTextRow(record: SealedRecord): TextRow {
  return {
    id: record.id,
    namespace: record.namespace,
    name: record.name,
    created_at: record.createdAt,
    ...toTextPatch(record),
  };
}

// Oracle stores an empty string as null, so a required column that reads as null was empty.
export function metaFromText(row: TextRow): CredentialMeta {
  return {
    id: row.id ?? '',
    namespace: row.namespace ?? '',
    name: row.name ?? '',
    description: row.description ?? null,
    tags: JSON.parse(row.tags ?? '[]') as string[],
    provider: row.provider ?? null,
    metadata: JSON.parse(row.metadata ?? '{}') as Record<string, unknown>,
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
    lastAccessedAt: row.last_accessed_at ?? null,
    expiresAt: row.expires_at ?? null,
  };
}

export function recordFromText(row: TextRow): SealedRecord {
  return {
    ...metaFromText(row),
    secretCiphertext: row.secret_ciphertext ?? '',
    secretIv: row.secret_iv ?? '',
    secretTag: row.secret_tag ?? '',
    keyId: row.key_id ?? '',
  };
}
