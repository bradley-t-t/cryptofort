import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

/** One operating system's own place for secrets, reached with a tool it already ships. The key only
 * ever goes in and out through a pipe, because other programs can read a command line. */
interface Keychain {
  /** Stores the key and returns what `read` needs to find it again, or null when it could not. */
  keep(key: string): string | null;
  read(entry: string): string | null;
  forget(entry: string): void;
}

// Long enough for a person to answer an unlock prompt, short enough that nothing hangs for good.
const TIMEOUT_MS = 60_000;

function ask(command: string, args: string[], input = ''): string | null {
  const { status, stdout } = spawnSync(command, args, {
    input,
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  return status === 0 ? stdout.trim() : null;
}

const macOS: Keychain = {
  keep(key) {
    const entry = randomUUID();
    const add = `add-generic-password -a ${entry} -s cryptofort -l CryptoFort -w ${key}\n`;
    return ask('security', ['-i'], add) === null ? null : entry;
  },
  read: (entry) =>
    ask('security', ['find-generic-password', '-a', entry, '-s', 'cryptofort', '-w']),
  forget(entry) {
    ask('security', ['delete-generic-password', '-a', entry, '-s', 'cryptofort']);
  },
};

const linux: Keychain = {
  keep(key) {
    const entry = randomUUID();
    const args = ['store', '--label=CryptoFort', 'application', 'cryptofort', 'vault', entry];
    return ask('secret-tool', args, key) === null ? null : entry;
  },
  read: (entry) =>
    ask('secret-tool', ['lookup', 'application', 'cryptofort', 'vault', entry]) || null,
  forget(entry) {
    ask('secret-tool', ['clear', 'application', 'cryptofort', 'vault', entry]);
  },
};

// Windows encrypts for the signed-in account and hands the result back, so the entry is the
// encrypted key itself and there is nothing else to delete.
function protectedData(method: 'Protect' | 'Unprotect', input: string): string | null {
  const script =
    `$ErrorActionPreference='Stop';` +
    `[void][Reflection.Assembly]::LoadWithPartialName('System.Security');` +
    `$in=[Convert]::FromBase64String([Console]::In.ReadLine());` +
    `$out=[Security.Cryptography.ProtectedData]::${method}($in,$null,'CurrentUser');` +
    `[Console]::Out.Write([Convert]::ToBase64String($out))`;
  const args = ['-NoProfile', '-NonInteractive', '-Command', script];
  return ask('powershell.exe', args, `${input}\n`) || null;
}

const windows: Keychain = {
  keep: (key) => protectedData('Protect', key),
  read: (entry) => protectedData('Unprotect', entry),
  forget() {},
};

const KEYCHAINS: Partial<Record<NodeJS.Platform, Keychain>> = {
  darwin: macOS,
  linux,
  win32: windows,
};

/** Puts a master key in this computer's keychain. Returns the entry that finds it again, or null
 * when there is no keychain or it is locked, as on a server or over SSH. */
export function keepInKeychain(key: string): string | null {
  const keychain = KEYCHAINS[process.platform];
  const entry = keychain?.keep(key);
  if (!keychain || !entry) return null;
  // Read back before anyone relies on it: a key that was not really stored is a lost vault.
  if (keychain.read(entry) === key) return entry;
  keychain.forget(entry);
  return null;
}

export function readFromKeychain(entry: string): string {
  const key = KEYCHAINS[process.platform]?.read(entry);
  if (!key) {
    throw new Error(
      "cryptofort: could not read the master key from this computer's keychain. Unlock it and try " +
        'again from a signed-in session, or set CRYPTOFORT_MASTER_KEY to your backup of the key',
    );
  }
  return key;
}

export function forgetInKeychain(entry: string): void {
  KEYCHAINS[process.platform]?.forget(entry);
}
