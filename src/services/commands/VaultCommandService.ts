import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { DEFAULT_NAMESPACE } from '../../constants/credentials/CredentialConstants.js';
import type { CredentialMeta } from '../../models/credentials/SealedRecord.js';
import type { Vault } from '../vaults/VaultService.js';
import { metadataVaultFromEnv, vaultFromEnv } from '../vaults/VaultSetupService.js';
import { confirmed, onlyArgument, parseCommand, readSecret } from './CommandLineService.js';

const namespaceOption = { namespace: { type: 'string', short: 'n' } } as const;

/** `cryptofort add`: stores one credential, replacing the value of one with the same name. */
export async function addCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseCommand('add', {
    args,
    allowPositionals: true,
    options: {
      ...namespaceOption,
      provider: { type: 'string' },
      description: { type: 'string' },
      tag: { type: 'string', multiple: true },
    },
  });
  const name = onlyArgument(
    positionals,
    'cryptofort add: give one name. The value is asked for, so it stays out of shell history',
  );
  const vault = await vaultFromEnv();
  const secret = await readSecret(name);
  if (secret === '') throw new Error('cryptofort add: the value was empty, nothing stored');
  const { namespace, provider, description, tag: tags } = values;
  await vault.put({ name, secret, namespace, provider, description, tags });
  console.log(`Stored ${name}`);
}

/** `cryptofort import`: stores every value in a .env file under its own variable name. */
export async function importCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseCommand('import', {
    args,
    allowPositionals: true,
    options: { ...namespaceOption, replace: { type: 'boolean' } },
  });
  const file = onlyArgument(positionals, 'cryptofort import: give one file, such as .env');
  let content: string;
  try {
    content = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (err) {
    throw new Error(`cryptofort import: could not read ${file}`, { cause: err });
  }
  const namespace = values.namespace ?? DEFAULT_NAMESPACE;
  const vault = await vaultFromEnv();
  const stored: string[] = [];
  const skipped: string[] = [];
  for (const [name, secret] of Object.entries(parseEnv(content))) {
    if (secret === undefined || secret === '') skipped.push(`${name} (empty)`);
    // A vault's own key inside that vault helps nobody open it.
    else if (name.startsWith('CRYPTOFORT_')) skipped.push(`${name} (vault setting)`);
    else if (await vault.put({ name, secret, namespace }, { replace: values.replace ?? false }))
      stored.push(name);
    else skipped.push(`${name} (already stored)`);
  }
  console.log(`Stored ${stored.length} from ${file}${stored.map((n) => `\n  ${n}`).join('')}`);
  if (skipped.length > 0) {
    console.log(`Skipped ${skipped.length}${skipped.map((n) => `\n  ${n}`).join('')}`);
  }
  if (stored.length > 0) console.log(`${file} is unchanged and still holds these values.`);
}

/** `cryptofort list`: one line per credential, never a value. */
export async function listCommand(args: string[]): Promise<void> {
  const { values } = parseCommand('list', { args, options: namespaceOption });
  const vault = await metadataVaultFromEnv();
  const found = await vault.list({ namespace: values.namespace });
  if (found.length === 0) console.log('No credentials stored.');
  for (const { namespace, name, provider, description } of found) {
    console.log([`${namespace}/${name}`, provider, description].filter(Boolean).join('  '));
  }
}

async function findListed(
  vault: Vault,
  namespace: string,
  name: string,
): Promise<CredentialMeta | undefined> {
  return (await vault.list({ namespace })).find((meta) => meta.name === name);
}

// Compares instants, because the Postgres driver returns Date objects where other stores give text.
function sameVersion(before: CredentialMeta, now: CredentialMeta | undefined): boolean {
  return (
    now !== undefined && new Date(now.updatedAt).getTime() === new Date(before.updatedAt).getTime()
  );
}

/** `cryptofort remove`: deletes one credential for good, once a person or `--yes` confirms it. */
export async function removeCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseCommand('remove', {
    args,
    allowPositionals: true,
    options: { ...namespaceOption, yes: { type: 'boolean', short: 'y' } },
  });
  const name = onlyArgument(positionals, 'cryptofort remove: name the one credential to delete');
  const namespace = values.namespace ?? DEFAULT_NAMESPACE;
  const vault = await metadataVaultFromEnv();
  const missing = `cryptofort remove: there is no ${name} in namespace ${namespace}`;
  const listed = await findListed(vault, namespace, name);
  if (!listed) throw new Error(missing);
  if (!values.yes) {
    const kept = `cryptofort remove: ${name} was kept`;
    if (!process.stdin.isTTY)
      throw new Error(`${kept}. Add --yes to delete it without being asked`);
    if (!(await confirmed(`Delete ${namespace}/${name}? There is no undo.`, kept))) {
      throw new Error(kept);
    }
    // The prompt waits as long as the person takes, so another process can store a new value.
    if (!sameVersion(listed, await findListed(vault, namespace, name))) {
      throw new Error(
        `cryptofort remove: ${name} changed while you were being asked, so it was kept. ` +
          `Run it again to delete it`,
      );
    }
  }
  if (!(await vault.remove(name, { namespace }))) throw new Error(missing);
  console.log(`Deleted ${name}`);
}
