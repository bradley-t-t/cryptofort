# Project

`cryptofort` is an encrypted credential vault for Node. It stores secrets in SQLite, Postgres or
Supabase, sealed with AES-256-GCM. It also ships an MCP server (`cryptofort-mcp`) and a CLI
(`cryptofort run`) that hands credentials to a command without printing them.

## Where things live

- The public surface is `src/index.ts` (the `cryptofort` entry) and
  `src/services/mcp/MCPServerService.ts` (the `cryptofort/mcp` entry). Anything not exported from
  those two is internal and can change.
- `src/MCP.ts` starts the `cryptofort-mcp` bin and `src/CLI.ts` starts the `cryptofort` bin.
- `tsup.config.ts` names every entry so the built files keep their paths: `dist/index.*`,
  `dist/mcp/server.*`, `dist/mcp/bin.js`, `dist/cli/bin.js`. package.json `bin` and `exports` point
  at them, and machines that run the MCP server start `dist/mcp/bin.js` directly. Keep those paths.
- The exported class names (`Vault`, `Crypto`, `PostgresAdapter`, `SqliteAdapter`,
  `SupabaseAdapter`) are the published API. Keep them even though their files are named
  `*Service.ts`.

## Commands

Node 22.18 or newer to build and test; the package itself runs on Node 22 or newer. Run these in
CI's order before opening a pull request:

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run format` and `npm run lint:fix` rewrite files. Install with `npm ci`; use `npm install`
only to change the lockfile.

## Rules

- TypeScript is strict. No `any` outside `__tests__` folders; prefer a precise type over a cast.
- ESM everywhere, with `.js` on every relative import specifier, even though the files are `.ts`.
- Error messages start with `cryptofort:` (or `cryptofort run:` in the CLI) and name the variable,
  table or key at fault and what to do about it.
- Never log a secret: not in an error, a debug line or a test fixture that looks real.
- The MCP server writes diagnostics to stderr, because stdout is the protocol channel.
- Database drivers and the MCP SDK are optional peer dependencies. Import them with
  `await import(...)` so nobody installs a client they do not use.
- No test may need a running database server: the Postgres and Supabase tests drive fakes and
  SQLite runs in memory. A test that needs a server stops being run.
- Anything touching crypto or expiry gets a test: those are the two places where a silent bug
  hands out a secret it should not.
- Tests sit in a `__tests__` folder beside the file they cover, named `<Subject>.test.ts`.

## Releasing

1. Bump `version` in package.json in a normal pull request. The scheme is `YEAR.WEEK.PATCH`; npm
   refuses a version it already published.
2. After it merges, publish a GitHub Release from `main`. `.github/workflows/publish.yml` builds,
   runs the tests, packs once and publishes to npm as `cryptofort` (trusted publishing) and to
   GitHub Packages as `@bradley-t-t/cryptofort`.
3. Keep the file name `publish.yml`: npm's trusted publisher is registered to it.

A merge to `main` deploys nothing.

## Other files here

- `Security.md`: read before touching sealing, keys, expiry or what is stored in plain text.
- `Stores.md`: read before changing a store, the schema or the environment variables.
- `MCP.md`: read before adding or changing an MCP tool or the server's start-up.
- `Run.md`: read before changing `cryptofort run`.
