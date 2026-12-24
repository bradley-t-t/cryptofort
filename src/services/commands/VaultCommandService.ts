import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';
import { Writable } from 'node:stream';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { SERVER_COMMAND, connectClaudeCode } from '../clients/ClaudeCodeService.js';
import { UsageError } from '../runs/RunService.js';
import { createVaultHome, hasVaultEnv, vaultHome } from '../vaults/VaultHomeService.js';
import { vaultFromEnv } from '../vaults/VaultSetupService.js';

function parsed<T extends ParseArgsConfig>(command: string, config: T) {
  try {
    return parseArgs(config);
  } catch (err) {
    throw new UsageError(`cryptofort ${command}: ${(err as Error).message}`);
  }
}

/** Reads a secret without showing it: typed at a hidden prompt, or piped in whole. */
async function readSecret(name: string): Promise<string> {
  if (!process.stdin.isTTY) return (await text(process.stdin)).replace(/\r?\n$/, '');
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  // The interface turns the terminal's own echo off, so it opens before anyone is asked to type.
  const prompt = createInterface({ input: process.stdin, output: hidden, terminal: true });
  process.stderr.write(`Value for ${name} (hidden): `);
  try {
    return await new Promise<string>((resolve, reject) => {
      prompt.once('line', resolve);
      prompt.once('SIGINT', () => prompt.close());
      prompt.once('close', () => reject(new Error('cryptofort add: cancelled, nothing stored')));
    });
  } finally {
    prompt.close();
    process.stderr.write('\n');
  }
}

/** `cryptofort setup`: creates the vault, then connects it to Claude Code when that is installed. */
export async function setupCommand(args: string[]): Promise<void> {
  parsed('setup', { args, options: {} });
  if (hasVaultEnv()) {
    throw new Error(
      'cryptofort setup: this shell already sets CRYPTOFORT_ variables, which win over the vault ' +
        'setup would make. Unset them first, or keep using the vault they name',
    );
  }
  const created = createVaultHome();
  // Opening it proves the key and the database work before anything is connected to them.
  await vaultFromEnv();
  const { folder, envFile } = vaultHome();
  console.log(created ? `Created a vault in ${folder}` : `Found your vault in ${folder}`);
  if (created) console.log(`Back up ${envFile}: it holds the only key, and there is no recovery.`);

  const claude = connectClaudeCode();
  if (claude === 'added') console.log('Added it to Claude Code. Restart open sessions to use it.');
  if (claude === 'already there') console.log('Claude Code already has a cryptofort server.');
  if (claude === 'absent' || claude === 'failed') {
    const [command, ...rest] = SERVER_COMMAND;
    const config = { mcpServers: { cryptofort: { command, args: rest } } };
    if (claude === 'failed') console.log('Claude Code would not add it.');
    console.log(`\nAdd this to your MCP client:\n${JSON.stringify(config, null, 2)}`);
  }
  console.log(`
Store a key:         npx cryptofort add stripe-key
Use it, unprinted:   npx cryptofort run stripe-key -- node refund.js`);
}

/** `cryptofort add`: stores one credential, replacing the value of one with the same name. */
export async function addCommand(args: string[]): Promise<void> {
  const { values, positionals } = parsed('add', {
    args,
    allowPositionals: true,
    options: {
      namespace: { type: 'string', short: 'n' },
      provider: { type: 'string' },
      description: { type: 'string' },
      tag: { type: 'string', multiple: true },
    },
  });
  const [name, ...extra] = positionals;
  if (!name) throw new UsageError('cryptofort add: name the credential to store');
  if (extra.length > 0) {
    throw new UsageError(
      'cryptofort add: give only a name. The value is asked for, so it stays out of shell history',
    );
  }
  const vault = await vaultFromEnv();
  const secret = await readSecret(name);
  if (secret === '') throw new Error('cryptofort add: the value was empty, nothing stored');
  const { namespace, provider, description, tag: tags } = values;
  await vault.put({ name, secret, namespace, provider, description, tags });
  console.log(`Stored ${name}`);
}

/** `cryptofort list`: one line per credential, never a value. */
export async function listCommand(args: string[]): Promise<void> {
  const { values } = parsed('list', {
    args,
    options: { namespace: { type: 'string', short: 'n' } },
  });
  const vault = await vaultFromEnv();
  const found = await vault.list({ namespace: values.namespace });
  if (found.length === 0) console.log('No credentials stored.');
  for (const { namespace, name, provider, description } of found) {
    console.log([`${namespace}/${name}`, provider, description].filter(Boolean).join('  '));
  }
}
