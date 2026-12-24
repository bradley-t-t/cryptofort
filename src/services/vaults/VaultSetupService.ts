import { Crypto } from '../crypto/CryptoService.js';
import { Vault } from './VaultService.js';
import { adapterFromEnv } from '../stores/StoreSetupService.js';
import { hasVaultEnv, loadVaultHome } from './VaultHomeService.js';
import { readEnv, requireEnv } from '../../utils/environment/EnvironmentUtility.js';

export function cryptoFromEnv(): Crypto {
  const key = requireEnv('CRYPTOFORT_MASTER_KEY');
  const keyId = readEnv('CRYPTOFORT_KEY_ID');
  return new Crypto({ key, keyId });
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
