import { defineConfig } from 'tsup';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';

// The server announces this over MCP. Reading it from package.json at build time
// keeps the two from drifting, which is the only way a released binary can go on
// reporting a version the project left behind.
const { version } = createRequire(import.meta.url)('./package.json') as { version: string };

const define = { __CRYPTOFORT_VERSION__: JSON.stringify(version) };

// The library entries ship as ESM and CJS with type files. The bins are only run
// through the `bin` paths, which point at the ESM files, so they get nothing else.
// tsup builds the two configs at the same time, so neither may clean: one could
// delete what the other just wrote. dist is removed once, before both start.
export default defineConfig(async () => {
  await rm('dist', { recursive: true, force: true });
  return [
    {
      entry: { index: 'src/index.ts', 'mcp/server': 'src/services/mcp/MCPServerService.ts' },
      format: ['esm', 'cjs'],
      dts: true,
      clean: false,
      target: 'node22',
      define,
    },
    {
      entry: { 'mcp/bin': 'src/MCP.ts', 'cli/bin': 'src/CLI.ts' },
      format: ['esm'],
      dts: false,
      clean: false,
      target: 'node22',
      define,
    },
  ];
});
