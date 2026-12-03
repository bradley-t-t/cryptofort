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
export type {
  SealedSecret,
  SealedRecord,
  CredentialMeta,
} from './models/credentials/SealedRecord.js';
export type {
  CredentialInput,
  SearchOptions,
  ListOptions,
} from './models/credentials/CredentialInput.js';
export { DEFAULT_NAMESPACE } from './constants/credentials/CredentialConstants.js';
