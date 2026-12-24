import { closeSync, fstatSync, openSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/** Loads a `NAME=value` file into this process only, never the command; `~/` means home. Throws
 * when the file is missing or others can read it: a key others could read must count as read. */
export function loadEnvFile(given: string, target: NodeJS.ProcessEnv = process.env): void {
  const path = given.startsWith('~/') ? join(homedir(), given.slice(2)) : given;
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch (openErr) {
    // A file that exists but can't be opened still gets its mode checked, so one
    // other users can read is reported as exposed rather than as missing.
    let mode: number;
    try {
      mode = statSync(path).mode;
    } catch {
      throw new Error(`cryptofort: no env file at ${path}`);
    }
    assertPrivate(path, mode);
    throw openErr;
  }
  // The mode is checked on the open descriptor and the text read from it, so the
  // file checked is the file read even if the path is swapped in between.
  try {
    assertPrivate(path, fstatSync(fd).mode);
    Object.assign(target, parseEnv(readFileSync(fd, 'utf8')));
  } finally {
    closeSync(fd);
  }
}

/** Refuse an env file its group or other users can read. */
function assertPrivate(path: string, mode: number): void {
  if (process.platform !== 'win32' && (mode & 0o077) !== 0) {
    throw new Error(
      `cryptofort: ${path} can be read by other users; chmod 600 it, and treat the key ` +
        `in it as exposed if anyone else could have read it`,
    );
  }
}
