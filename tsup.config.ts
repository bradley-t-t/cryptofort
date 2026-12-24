import { defineConfig } from 'tsup';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';

// Read from package.json at build time, so the version the MCP server reports always matches it.
const { version } = createRequire(import.meta.url)('./package.json') as { version: string };

const define = { __CRYPTOFORT_VERSION__: JSON.stringify(version) };

// node:sqlite only exists under its full name, so removeNodeProtocol stays false in both configs.
export default defineConfig(async () => {
  // Both configs build at once, so neither cleans: one could delete the other's output.
  await rm('dist', { recursive: true, force: true });
  return [
    {
      entry: { index: 'src/index.ts', 'mcp/server': 'src/services/mcp/MCPServerService.ts' },
      format: ['esm', 'cjs'],
      dts: true,
      clean: false,
      target: 'node22',
      removeNodeProtocol: false,
      define,
    },
    {
      entry: { 'mcp/bin': 'src/MCP.ts', 'cli/bin': 'src/CLI.ts' },
      format: ['esm'],
      dts: false,
      clean: false,
      target: 'node22',
      removeNodeProtocol: false,
      define,
    },
  ];
});
