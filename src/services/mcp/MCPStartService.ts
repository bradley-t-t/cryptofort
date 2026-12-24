import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Vault } from '../vaults/VaultService.js';
import { metadataVaultFromEnv, vaultFromEnv } from '../vaults/VaultSetupService.js';
import { buildServer } from './MCPServerService.js';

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

/** Serves the vault over stdio with the permissions named in `args`, until the client goes away. */
export async function startMCPServer(args: string[]): Promise<void> {
  const access = {
    allowWrite: args.includes('--allow-write'),
    allowSecretRead: args.includes('--allow-secret-read'),
    allowDelete: args.includes('--allow-delete'),
  };
  const needsKey = access.allowSecretRead || access.allowWrite;
  const vault = await (needsKey ? vaultFromEnv() : metadataVaultFromEnv());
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
