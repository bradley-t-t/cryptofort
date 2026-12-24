import { Crypto } from '../crypto/CryptoService.js';
import { Vault } from './VaultService.js';
import { SqliteAdapter } from '../stores/SQLiteService.js';
import { SupabaseAdapter } from '../stores/SupabaseService.js';
import { PostgresAdapter } from '../stores/PostgresService.js';
import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import { hasVaultEnv, loadVaultHome } from './VaultHomeService.js';
import { readEnv, requireEnv } from '../../utils/environment/EnvironmentUtility.js';

export function cryptoFromEnv(): Crypto {
  const key = requireEnv('CRYPTOFORT_MASTER_KEY');
  const keyId = readEnv('CRYPTOFORT_KEY_ID');
  return new Crypto({ key, keyId });
}

/** Open a raw postgres.js client; the driver is loaded only when it is needed. */
async function connectPostgres(url: string) {
  const { default: postgres } = await import('postgres');
  return postgres(url);
}

export async function adapterFromEnv(): Promise<CredentialStore> {
  const kind = (readEnv('CRYPTOFORT_ADAPTER') ?? 'supabase').toLowerCase();
  if (kind === 'sqlite') {
    // A file path never goes into a request, so it may keep spaces and accented letters.
    const adapter = new SqliteAdapter(readEnv('CRYPTOFORT_SQLITE_PATH', 'path'));
    await adapter.init();
    return adapter;
  }
  if (kind === 'postgres') {
    const pg = await connectPostgres(requireEnv('CRYPTOFORT_POSTGRES_URL'));
    const adapter = new PostgresAdapter(pg);
    await adapter.init();
    return adapter;
  }
  if (kind === 'supabase') {
    const { createClient } = await import('@supabase/supabase-js');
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
  throw new Error(`cryptofort: unknown CRYPTOFORT_ADAPTER '${kind}'`);
}

/** The vault the environment describes, or the one `cryptofort setup` made when it describes none.
 * The store is built first, so a bad store setting is
 * reported before a missing master key. */
export async function vaultFromEnv(): Promise<Vault> {
  loadVaultHome();
  if (!hasVaultEnv() && !readEnv('SUPABASE_URL')) {
    throw new Error('cryptofort: there is no vault yet. Run: npx cryptofort setup');
  }
  const adapter = await adapterFromEnv();
  return new Vault({ adapter, crypto: cryptoFromEnv() });
}
