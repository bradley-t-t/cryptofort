#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Vault } from './services/vaults/VaultService.js';
import { buildServer } from './services/mcp/MCPServerService.js';
import { vaultFromEnv } from './services/vaults/VaultSetupService.js';
import { EnvValueError } from './utils/environment/EnvironmentUtility.js';

// Expired rows are already unreadable; this sweep deletes them at start and every hour. It carries
// out expiries the owner set, so it ignores --allow-write. unref() lets the process exit.
const PURGE_INTERVAL_MS = 60 * 60 * 1000;

function startPurgeLoop(vault: Vault): void {
  const purge = async (): Promise<void> => {
    try {
      const purged = await vault.purgeExpired();
      if (purged > 0) console.error(`cryptofort-mcp purged ${purged} expired credential(s)`);
    } catch (err) {
      console.error('cryptofort-mcp purge failed:', err);
    }
  };
  void purge();
  setInterval(purge, PURGE_INTERVAL_MS).unref();
}

async function main(): Promise<void> {
  const access = {
    allowWrite: process.argv.includes('--allow-write'),
    allowSecretRead: process.argv.includes('--allow-secret-read'),
    allowDelete: process.argv.includes('--allow-delete'),
  };
  const vault = await vaultFromEnv();
  const server = buildServer(vault, access);
  startPurgeLoop(vault);
  await server.connect(new StdioServerTransport());
  // stdout is the MCP channel, so diagnostics go to stderr. Every permission is named on every start
  // so a server with more access than intended gets noticed.
  const on = (v: boolean): string => (v ? 'enabled' : 'disabled');
  console.error(
    `cryptofort-mcp ready (secret read ${on(access.allowSecretRead)}, write ${on(access.allowWrite)}, delete ${on(access.allowDelete)})`,
  );
}

main().catch((err) => {
  // A refused setting prints as one sentence with no stack trace: operators read it in the MCP
  // client's log, where a trace would bury it. Unexpected failures keep their trace.
  console.error(err instanceof EnvValueError ? err.message : err);
  process.exit(1);
});
