import { SERVER_ENTRY, connectClients } from '../clients/ClientSetupService.js';
import {
  createVaultHome,
  hasKeyInFile,
  hasVaultEnv,
  loadVaultHome,
  moveKeyToKeychain,
  vaultHome,
} from '../vaults/VaultHomeService.js';
import { masterKeyFromEnv, vaultFromEnv } from '../vaults/VaultSetupService.js';
import { parseCommand } from './CommandLineService.js';

/** `cryptofort setup`: creates the vault, then connects it to the MCP clients on this computer. */
export async function setupCommand(args: string[]): Promise<void> {
  const { values } = parseCommand('setup', {
    args,
    options: { 'key-in-file': { type: 'boolean' } },
  });
  const keyInFile = values['key-in-file'] ?? false;
  if (hasVaultEnv()) {
    throw new Error(
      'cryptofort setup: this shell already sets CRYPTOFORT_ variables, which win over the vault ' +
        'setup would make. Unset them first, or keep using the vault they name',
    );
  }
  const { folder, envFile } = vaultHome();
  const created = createVaultHome(keyInFile);
  const moved = !created && !keyInFile && moveKeyToKeychain();
  // Opening it proves the key and the database work before anything is connected to them.
  await vaultFromEnv();
  console.log(created ? `Created a vault in ${folder}` : `Found your vault in ${folder}`);
  if (moved) console.log(`Moved its key out of ${envFile} and into this computer's keychain.`);
  if (hasKeyInFile()) {
    if (!keyInFile) console.log("The key could not be put in this computer's keychain right now.");
    console.log(`The key is in ${envFile}. Back that file up: there is no recovery without it.`);
  } else if (created) {
    console.log("Its key is in this computer's keychain, and there is no recovery without it.");
    console.log('To write down a backup: npx cryptofort@latest key');
  }

  const results = connectClients();
  for (const { client, outcome } of results) {
    if (outcome === 'added') console.log(`Added it to ${client}. Restart it to use the vault.`);
    if (outcome === 'already there') console.log(`${client} already has a cryptofort server.`);
    if (outcome === 'failed') console.log(`${client} could not be changed.`);
  }
  if (results.every((r) => r.outcome === 'absent') || results.some((r) => r.outcome === 'failed')) {
    const config = { mcpServers: { cryptofort: SERVER_ENTRY } };
    console.log(`\nAdd this to your MCP client:\n${JSON.stringify(config, null, 2)}`);
  }
  console.log(`
Store a key:           npx cryptofort@latest add stripe-key
Bring in a .env file:  npx cryptofort@latest import .env
Use one, unprinted:    npx cryptofort@latest run stripe-key -- node refund.js`);
}

/** `cryptofort key`: shows the master key to a person, for a backup. */
export async function keyCommand(args: string[]): Promise<void> {
  parseCommand('key', { args, options: {} });
  // An agent runs commands with their output captured, and what it captures stays in a transcript.
  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    throw new Error('cryptofort key: this only prints in a terminal, so the key is never captured');
  }
  loadVaultHome();
  console.log(masterKeyFromEnv());
  console.error(
    'Keep this somewhere safe and off this computer. To open the vault with it, set it as CRYPTOFORT_MASTER_KEY.',
  );
}
