import { describe, it, expect, beforeEach } from 'vitest';
import { MissingCredentialError, childEnv, resolveCredentials, runCommand } from '../RunService.js';
import { Vault } from '../../vaults/VaultService.js';
import { Crypto, generateKey } from '../../crypto/CryptoService.js';
import { SqliteAdapter } from '../../stores/SQLiteService.js';
import { parseRunArgs } from '../../../utils/runs/RunPlanUtility.js';

async function makeVault() {
  const adapter = new SqliteAdapter(':memory:');
  await adapter.init();
  return new Vault({ adapter, crypto: new Crypto({ key: generateKey() }) });
}

describe('childEnv', () => {
  it('drops the variables that open the vault and adds the named credentials', () => {
    const env = childEnv(
      {
        PATH: '/usr/bin',
        CRYPTOFORT_MASTER_KEY: 'master',
        CRYPTOFORT_POSTGRES_URL: 'postgres://vault',
        SUPABASE_SERVICE_ROLE_KEY: 'service',
        SUPABASE_URL: 'https://ref.supabase.co',
      },
      { STRIPE_KEY: 'made-up-value' },
    );
    expect(env).toEqual({
      PATH: '/usr/bin',
      SUPABASE_URL: 'https://ref.supabase.co',
      STRIPE_KEY: 'made-up-value',
    });
  });

  it('still sets a vault variable the command line mapped a credential onto', () => {
    const env = childEnv(
      { SUPABASE_SERVICE_ROLE_KEY: 'vault' },
      { SUPABASE_SERVICE_ROLE_KEY: 'app' },
    );
    expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe('app');
  });
});

describe('resolveCredentials', () => {
  let vault: Vault;
  beforeEach(async () => {
    vault = await makeVault();
    await vault.put({ name: 'stripe-key', secret: 'made-up-value' });
    await vault.put({ name: 'db-url', secret: 'postgres://staging', namespace: 'staging' });
  });

  it('decrypts each credential into the variable it was mapped to', async () => {
    const plan = parseRunArgs(['stripe-key', 'stripe-key=OTHER', '--', 'x']);
    expect(await resolveCredentials(vault, plan)).toEqual({
      STRIPE_KEY: 'made-up-value',
      OTHER: 'made-up-value',
    });
  });

  it('reads from the namespace the command line names', async () => {
    const plan = parseRunArgs(['-n', 'staging', 'db-url', '--', 'x']);
    expect(await resolveCredentials(vault, plan)).toEqual({ DB_URL: 'postgres://staging' });
  });

  it('names every missing credential and resolves none', async () => {
    const plan = parseRunArgs(['stripe-key', 'nope', 'db-url', '--', 'x']);
    const err = await resolveCredentials(vault, plan).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MissingCredentialError);
    expect((err as MissingCredentialError).names).toEqual(['nope', 'db-url']);
    expect((err as Error).message).not.toContain('made-up-value');
  });

  it('treats an expired credential as missing', async () => {
    await vault.put({ name: 'old', secret: 'v', expiresAt: '2000-01-01T00:00:00Z' });
    const plan = parseRunArgs(['old', '--', 'x']);
    await expect(resolveCredentials(vault, plan)).rejects.toThrow(MissingCredentialError);
  });
});

describe('runCommand', () => {
  it('runs the command with the environment it was given and returns its exit code', async () => {
    const script =
      'process.exit(process.env.STRIPE_KEY === "made-up-value" && !process.env.CRYPTOFORT_MASTER_KEY ? 7 : 1)';
    const env = childEnv(
      { ...process.env, CRYPTOFORT_MASTER_KEY: 'master' },
      { STRIPE_KEY: 'made-up-value' },
    );
    expect(await runCommand([process.execPath, '-e', script], env)).toEqual({
      code: 7,
      signal: null,
    });
  });

  it('reports a command stopped by a signal', async () => {
    const script = 'process.kill(process.pid, "SIGTERM")';
    expect(await runCommand([process.execPath, '-e', script], process.env)).toEqual({
      code: null,
      signal: 'SIGTERM',
    });
  });

  it('rejects with the spawn error when the command does not exist', async () => {
    await expect(runCommand(['cryptofort-no-such-command'], process.env)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
