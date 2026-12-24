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
export { MySQLAdapter, type MySQLClient } from './services/stores/MySQLService.js';
export { SQLServerAdapter, type SQLServerClient } from './services/stores/SQLServerService.js';
export { OracleAdapter, type OracleClient } from './services/stores/OracleService.js';
export { MongoDBAdapter, type MongoDBClient } from './services/stores/MongoDBService.js';
export { RedisAdapter, type RedisClient } from './services/stores/RedisService.js';
export {
  ElasticsearchAdapter,
  type ElasticsearchClient,
} from './services/stores/ElasticsearchService.js';
export { DynamoDBAdapter, type DynamoDBClient } from './services/stores/DynamoDBService.js';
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
