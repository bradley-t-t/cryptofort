export { Vault, type VaultOptions } from './services/vaults/VaultService.js';
export {
  Crypto,
  generateKey,
  type Sealed,
  type CryptoOptions,
} from './services/crypto/CryptoService.js';
export { SqliteAdapter } from './services/stores/SQLiteService.js';
export { SupabaseAdapter } from './services/stores/SupabaseService.js';
export { PostgresAdapter, type Sql } from './services/stores/PostgresService.js';
export type { CredentialStore } from './models/stores/CredentialStore.js';
export {
  DEFAULT_NAMESPACE,
  type SealedSecret,
  type SealedRecord,
  type CredentialMeta,
  type CredentialInput,
  type SearchOptions,
  type ListOptions,
} from './models/credentials/Credential.js';
