import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFile } from '../EnvironmentFileService.js';

describe('loadEnvFile', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cryptofort-run-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function envFile(mode: number): string {
    const path = join(dir, 'vault.env');
    writeFileSync(path, 'CRYPTOFORT_ADAPTER=sqlite\nCRYPTOFORT_MASTER_KEY="abc="\n');
    chmodSync(path, mode);
    return path;
  }

  it('loads a file only its owner can read', () => {
    const target: NodeJS.ProcessEnv = {};
    loadEnvFile(envFile(0o600), target);
    expect(target).toEqual({ CRYPTOFORT_ADAPTER: 'sqlite', CRYPTOFORT_MASTER_KEY: 'abc=' });
  });

  it.skipIf(process.platform === 'win32')('refuses a file other users can read', () => {
    const target: NodeJS.ProcessEnv = {};
    expect(() => loadEnvFile(envFile(0o644), target)).toThrow('chmod 600');
    expect(target).toEqual({});
  });

  it('reads a leading ~/ as the home directory', () => {
    expect(() => loadEnvFile('~/cryptofort-no-such-file.env', {})).toThrow(
      join(homedir(), 'cryptofort-no-such-file.env'),
    );
  });

  it('names a file that is not there', () => {
    expect(() => loadEnvFile(join(dir, 'absent.env'), {})).toThrow('no env file at');
  });
});
