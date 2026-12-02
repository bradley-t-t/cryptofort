import { defineConfig } from 'tsup';
import { createRequire } from 'node:module';

// The server announces this over MCP. Reading it from package.json at build time
// keeps the two from drifting, which is the only way a released binary can go on
// reporting a version the project left behind.
const { version } = createRequire(import.meta.url)('./package.json') as { version: string };

const define = { __CRYPTOFORT_VERSION__: JSON.stringify(version) };

// The library entries ship as ESM and CJS with type files. The bins are only run
// through the `bin` paths, which point at the ESM files, so they get nothing else.
export default defineConfig([
  {
    entry: ['src/index.ts', 'src/mcp/server.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    target: 'node22',
    define,
  },
  {
    entry: ['src/mcp/bin.ts', 'src/cli/bin.ts'],
    format: ['esm'],
    dts: false,
    clean: false,
    target: 'node22',
    define,
  },
]);
