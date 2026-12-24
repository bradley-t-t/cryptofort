import { existsSync, linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { generateKey } from '../crypto/CryptoService.js';
import { loadEnvFile } from '../runs/RunService.js';

/** Where `cryptofort setup` keeps a vault: its settings file, master key included, and database. */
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

/** Creates the settings file with a new master key and returns true, or returns false and changes
 * nothing when it is already there: replacing the key would lose every stored secret. */
export function createVaultHome(): boolean {
  const { folder, envFile, database } = vaultHome();
  if (existsSync(envFile)) return false;
  // The settings file is always written before the database, so the second look rules out another
  // process that is creating the same vault right now.
  if (existsSync(database) && !existsSync(envFile)) {
    throw new Error(
      `cryptofort: ${database} exists but ${envFile}, which holds its key, does not. Put that ` +
        `file back to open the vault, or move the database away to start a new one`,
    );
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const draft = `${envFile}.${process.pid}`;
  writeFileSync(
    draft,
    `CRYPTOFORT_ADAPTER=sqlite\nCRYPTOFORT_SQLITE_PATH=${quoted(database)}\nCRYPTOFORT_MASTER_KEY=${generateKey()}\n`,
    { mode: 0o600, flag: 'wx' },
  );
  // A link appears whole or not at all and never replaces a file, so two processes starting at once
  // agree on one key and neither reads half of it.
  try {
    linkSync(draft, envFile);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  } finally {
    rmSync(draft, { force: true });
  }
}
