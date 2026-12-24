import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { generateKey } from '../crypto/CryptoService.js';
import { loadEnvFile } from '../environment/EnvironmentFileService.js';
import { forgetInKeychain, keepInKeychain } from '../keychain/KeychainService.js';

/** Where `cryptofort setup` keeps a vault: its settings file and its database. */
export function vaultHome(): { folder: string; envFile: string; database: string } {
  const folder = join(homedir(), '.cryptofort');
  return { folder, envFile: join(folder, 'env'), database: join(folder, 'vault.db') };
}

/** Whether this process was given vault settings. One is enough: mixing them with the settings file
 * could open one vault with another one's key. */
export function hasVaultEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return Object.keys(env).some((key) => key.startsWith('CRYPTOFORT_'));
}

/** Loads the settings file when the environment has no vault settings. */
export function loadVaultHome(): void {
  const { envFile } = vaultHome();
  if (!hasVaultEnv() && existsSync(envFile)) loadEnvFile(envFile);
}

/** Quotes a path for the settings file. Double quotes would turn the `\n` in a Windows path into a
 * line break, so they are never used. */
function quoted(path: string): string {
  const quote = path.includes("'") ? '`' : "'";
  return `${quote}${path}${quote}`;
}

/** The settings line that says where the master key is. */
function keyLine(key: string, entry: string | null): string {
  return entry ? `CRYPTOFORT_KEYCHAIN=${entry}` : `CRYPTOFORT_MASTER_KEY=${key}`;
}

/** Returns true once the settings file is made, with the key in the keychain if it can be, or false
 * when the file already exists: nothing is replaced, as a new key would lose every stored secret. */
export function createVaultHome(keyInFile = false): boolean {
  const { folder, envFile, database } = vaultHome();
  if (existsSync(envFile)) return false;
  // The settings file is always written before the database, so the second look rules out another
  // process that is creating the same vault right now.
  if (existsSync(database) && !existsSync(envFile)) {
    throw new Error(
      `cryptofort: ${database} exists but ${envFile}, which leads to its key, does not. Put that ` +
        `file back to open the vault, or move the database away to start a new one`,
    );
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const key = generateKey();
  // Each process gets an entry of its own, so one that loses the race below never replaces the key
  // of the one that won.
  const entry = keyInFile ? null : keepInKeychain(key);
  const draft = `${envFile}.${process.pid}`;
  let created = false;
  try {
    writeFileSync(
      draft,
      `CRYPTOFORT_ADAPTER=sqlite\nCRYPTOFORT_SQLITE_PATH=${quoted(database)}\n${keyLine(key, entry)}\n`,
      { mode: 0o600, flag: 'wx' },
    );
    // A link appears whole or not at all and never replaces a file, so two processes starting at
    // once agree on one key and neither reads half of it.
    linkSync(draft, envFile);
    created = true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  } finally {
    rmSync(draft, { force: true });
    if (!created && entry) forgetInKeychain(entry);
  }
  return created;
}

/** Whether the settings file still holds the master key itself. */
export function hasKeyInFile(): boolean {
  return Boolean(parseEnv(readFileSync(vaultHome().envFile, 'utf8')).CRYPTOFORT_MASTER_KEY);
}

/** Moves the master key from the settings file into the keychain. Returns whether it did. */
export function moveKeyToKeychain(): boolean {
  const file = realpathSync(vaultHome().envFile);
  const settings = readFileSync(file, 'utf8');
  const key = parseEnv(settings).CRYPTOFORT_MASTER_KEY;
  const line = /^[ \t]*(?:export[ \t]+)?CRYPTOFORT_MASTER_KEY[ \t]*=.*$/gm;
  if (!key || settings.match(line)?.length !== 1) return false;
  const entry = keepInKeychain(key);
  if (!entry) return false;
  // The keychain can wait a minute for an unlock. A settings file edited meanwhile is left alone,
  // because writing back the text read before the wait would undo the edit.
  if (readFileSync(file, 'utf8') !== settings) {
    forgetInKeychain(entry);
    return false;
  }
  const draft = `${file}.${process.pid}`;
  writeFileSync(
    draft,
    settings.replace(line, () => keyLine(key, entry)),
    {
      mode: 0o600,
      flag: 'wx',
    },
  );
  renameSync(draft, file);
  return true;
}
