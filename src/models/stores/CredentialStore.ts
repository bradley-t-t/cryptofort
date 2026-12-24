import type { CredentialMeta, SealedRecord, SealedSecret } from '../credentials/SealedRecord.js';
import type { ListOptions, SearchOptions } from '../credentials/CredentialInput.js';

/** Persistence contract. Implementations treat the sealed secret as opaque. */
export interface CredentialStore {
  /** Create the table/schema if it does not exist. Idempotent. */
  init(): Promise<void>;
  insert(row: SealedRecord): Promise<void>;
  update(namespace: string, name: string, patch: Partial<SealedRecord>): Promise<void>;
  /** Replaces the sealed fields only while the record still holds `openedIv`, so a newer secret is
   * kept. Without it, a record sealed before name binding stays unbound until its next put. */
  reseal?(namespace: string, name: string, openedIv: string, sealed: SealedSecret): Promise<void>;
  findByName(namespace: string, name: string): Promise<SealedRecord | null>;
  searchMeta(query: string, opts: SearchOptions): Promise<CredentialMeta[]>;
  listMeta(opts: ListOptions): Promise<CredentialMeta[]>;
  remove(namespace: string, name: string): Promise<void>;
  /** Deletes the record only while it still holds `readIv`, in one step, and returns whether it
   * did. Without it, a secret stored just before a delete meant for the old one is lost. */
  removeUnchanged?(namespace: string, name: string, readIv: string): Promise<boolean>;
  /** Delete every record whose expires_at is at or before `now` (ISO). Returns how many were deleted. */
  removeExpired(now: string): Promise<number>;
  touchAccessed(namespace: string, name: string): Promise<void>;
}
