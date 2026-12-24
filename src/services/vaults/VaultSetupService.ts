import { Crypto, generateKey } from '../crypto/CryptoService.js';
import { readFromKeychain } from '../keychain/KeychainService.js';
import { Vault } from './VaultService.js';
import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import { adapterFromEnv } from '../stores/StoreSetupService.js';
import { hasVaultEnv, loadVaultHome } from './VaultHomeService.js';
import { readEnv, requireEnv } from '../../utils/environment/EnvironmentUtility.js';

/** The master key: from the environment, or from the keychain entry the settings name. */
export function masterKeyFromEnv(): string {
  const entry = readEnv('CRYPTOFORT_KEYCHAIN');
  if (entry && !readEnv('CRYPTOFORT_MASTER_KEY')) return readFromKeychain(entry);
  return requireEnv('CRYPTOFORT_MASTER_KEY');
}

function cryptoFromEnv(): Crypto {
  return new Crypto({ key: masterKeyFromEnv(), keyId: readEnv('CRYPTOFORT_KEY_ID') });
}

async function storeFromEnv(): Promise<CredentialStore> {
  loadVaultHome();
  if (!hasVaultEnv() && !readEnv('SUPABASE_URL')) {
    throw new Error('cryptofort: there is no vault yet. Run: npx cryptofort@latest setup');
  }
  return adapterFromEnv();
}

/** The vault the environment describes, or the one `cryptofort setup` made when it describes none.
 * The store is built first, so a bad store setting is reported before a missing master key. */
export async function vaultFromEnv(): Promise<Vault> {
  const adapter = await storeFromEnv();
  return new Vault({ adapter, crypto: cryptoFromEnv() });
}

/** The same vault for work that never seals or opens a secret: search, list, remove and purge. It
 * leaves a key in the keychain alone and holds a throwaway one, so it could not open one either. */
export async function metadataVaultFromEnv(): Promise<Vault> {
  const adapter = await storeFromEnv();
  const inKeychain = !readEnv('CRYPTOFORT_MASTER_KEY') && readEnv('CRYPTOFORT_KEYCHAIN');
  return new Vault({
    adapter,
    crypto: inKeychain ? new Crypto({ key: generateKey() }) : cryptoFromEnv(),
  });
}
