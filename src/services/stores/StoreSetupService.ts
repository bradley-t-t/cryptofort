import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import { readEnv, requireEnv } from '../../utils/environment/EnvironmentUtility.js';
import { DynamoDBAdapter } from './DynamoDBService.js';
import { ElasticsearchAdapter } from './ElasticsearchService.js';
import { MongoDBAdapter } from './MongoDBService.js';
import { MySQLAdapter } from './MySQLService.js';
import { OracleAdapter } from './OracleService.js';
import { PostgresAdapter } from './PostgresService.js';
import { RedisAdapter } from './RedisService.js';
import { SqliteAdapter } from './SQLiteService.js';
import { SQLServerAdapter } from './SQLServerService.js';
import { SupabaseAdapter } from './SupabaseService.js';

/** Loads a database driver, and names the package to install when it is missing. */
async function driver<T>(name: string, load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') throw err;
    throw new Error(
      `cryptofort: this store needs the ${name} package. Install it beside cryptofort, or run ` +
        `npx -y -p cryptofort -p ${name} cryptofort <command>`,
      { cause: err },
    );
  }
}

async function connectPostgres(url: string) {
  const { default: postgres } = await driver('postgres', import('postgres'));
  return postgres(url);
}

async function supabaseStore(): Promise<CredentialStore> {
  const { createClient } = await driver('@supabase/supabase-js', import('@supabase/supabase-js'));
  const url = readEnv('SUPABASE_URL');
  const serviceKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('cryptofort: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  }
  // Optional direct connection to create a missing schema, because PostgREST cannot run DDL.
  const dbUrl = readEnv('CRYPTOFORT_SUPABASE_DB_URL');
  const pg = dbUrl ? await connectPostgres(dbUrl) : undefined;
  const adapter = new SupabaseAdapter(createClient(url, serviceKey), { provisioner: pg });
  await adapter.init();
  // The provisioning connection is only needed for the one-time DDL; close it
  // so the long-running server does not hold an idle Postgres pool open.
  if (pg) await pg.end();
  return adapter;
}

async function mysqlStore(variable: string): Promise<CredentialStore> {
  const { createPool } = await driver('mysql2', import('mysql2/promise'));
  const uri = requireEnv(variable);
  // Without TLS, MySQL's default login first asks the server for its public key, which the driver
  // refuses because someone on the network could answer. Inside one computer there is no network.
  const local = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(uri);
  return new MySQLAdapter(createPool({ uri, ...(local ? { allowPublicKeyRetrieval: true } : {}) }));
}

async function sqlServerStore(): Promise<CredentialStore> {
  // A connection string has spaces in it, as in `User Id=`, and never goes into a request header.
  const settings = requireEnv('CRYPTOFORT_SQLSERVER_URL', 'path');
  const { default: mssql } = await driver('mssql', import('mssql'));
  return new SQLServerAdapter(await new mssql.ConnectionPool(settings).connect());
}

async function oracleStore(): Promise<CredentialStore> {
  const user = requireEnv('CRYPTOFORT_ORACLE_USER');
  const password = requireEnv('CRYPTOFORT_ORACLE_PASSWORD');
  const connectString = requireEnv('CRYPTOFORT_ORACLE_CONNECT_STRING', 'path');
  const { default: oracledb } = await driver('oracledb', import('oracledb'));
  return new OracleAdapter(
    await oracledb.createPool({ user, password, connectString, poolMin: 0 }),
  );
}

async function mongoDBStore(): Promise<CredentialStore> {
  const url = requireEnv('CRYPTOFORT_MONGODB_URL');
  const { MongoClient } = await driver('mongodb', import('mongodb'));
  const named = /^[^/]+\/\/[^/]+\/[^?]/.test(url);
  // Without a name in the URL the driver would use a database called `test`.
  return new MongoDBAdapter(new MongoClient(url).db(named ? undefined : 'cryptofort'));
}

async function redisStore(): Promise<CredentialStore> {
  const url = requireEnv('CRYPTOFORT_REDIS_URL');
  const { createClient } = await driver('redis', import('redis'));
  let connected = false;
  // A server that never answered is reported at once. One that drops out later is tried again.
  const reconnectStrategy = (retries: number): number | false =>
    connected ? Math.min(retries * 100, 3000) : false;
  const client = createClient({ url, socket: { reconnectStrategy } });
  client.on('error', (err: Error) => {
    if (connected) console.error(`cryptofort: redis: ${err.message}`);
  });
  await client.connect();
  connected = true;
  return new RedisAdapter(client);
}

async function elasticsearchStore(): Promise<CredentialStore> {
  const node = requireEnv('CRYPTOFORT_ELASTICSEARCH_URL');
  const apiKey = readEnv('CRYPTOFORT_ELASTICSEARCH_API_KEY');
  const { Client } = await driver('@elastic/elasticsearch', import('@elastic/elasticsearch'));
  return new ElasticsearchAdapter(new Client({ node, ...(apiKey ? { auth: { apiKey } } : {}) }));
}

async function dynamoDBStore(): Promise<CredentialStore> {
  const { DynamoDB } = await driver('@aws-sdk/client-dynamodb', import('@aws-sdk/client-dynamodb'));
  return new DynamoDBAdapter(new DynamoDB({}));
}

const STORES: Record<string, () => Promise<CredentialStore>> = {
  // A file path never goes into a request, so it may keep spaces and accented letters.
  sqlite: async () => new SqliteAdapter(readEnv('CRYPTOFORT_SQLITE_PATH', 'path')),
  postgres: async () =>
    new PostgresAdapter(await connectPostgres(requireEnv('CRYPTOFORT_POSTGRES_URL'))),
  mysql: () => mysqlStore('CRYPTOFORT_MYSQL_URL'),
  mariadb: () => mysqlStore('CRYPTOFORT_MARIADB_URL'),
  sqlserver: sqlServerStore,
  oracle: oracleStore,
  mongodb: mongoDBStore,
  redis: redisStore,
  elasticsearch: elasticsearchStore,
  dynamodb: dynamoDBStore,
};

/** Connects the store CRYPTOFORT_ADAPTER names and creates its table when it is missing. */
export async function adapterFromEnv(): Promise<CredentialStore> {
  const kind = (readEnv('CRYPTOFORT_ADAPTER') ?? 'supabase').toLowerCase();
  // Supabase makes its own table before it closes the connection that can.
  if (kind === 'supabase') return supabaseStore();
  if (!Object.hasOwn(STORES, kind)) {
    const known = ['supabase', ...Object.keys(STORES)].join(', ');
    throw new Error(`cryptofort: unknown CRYPTOFORT_ADAPTER '${kind}'. Use one of: ${known}`);
  }
  const adapter = await STORES[kind]();
  await adapter.init();
  return adapter;
}
