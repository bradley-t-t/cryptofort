# Project

`cryptofort` is an encrypted credential vault for Node. It stores secrets in one of eleven
databases, sealed with AES-256-GCM. It also ships an MCP server (`cryptofort-mcp`) and a CLI
(`cryptofort`) that sets a vault up, stores credentials and hands them to a command without printing
them.

## Where things live

- The public surface is `src/index.ts` (the `cryptofort` entry) and
  `src/services/mcp/MCPServerService.ts` (the `cryptofort/mcp` entry). Anything not exported from
  those two is internal and can change.
- `src/MCP.ts` starts the `cryptofort-mcp` bin and `src/CLI.ts` starts the `cryptofort` bin.
- The help text of every command is in `src/constants/commands/UsageConstants.ts`.
- `docs/index.html` is the user guide, one page served by GitHub Pages from `main`. Change it with any
  command, flag, setting or error message it names, and run each command it shows before landing.
- `cryptofort setup` writes `~/.cryptofort/env` (settings) and `~/.cryptofort/vault.db`, and keeps
  the master key in the keychain, or in `env` when there is none. That file is read only when no
  `CRYPTOFORT_*` variable is set. Never replace it: setup changes only its key line, when it moves
  the key into a keychain.
- `tsup.config.ts` names every entry so the built files keep their paths: `dist/index.*`,
  `dist/mcp/server.*`, `dist/mcp/bin.js`, `dist/cli/bin.js`. package.json `bin` and `exports` point
  at them, and machines that run the MCP server start `dist/mcp/bin.js` directly. Keep those paths.
- `src/services/clients/ClientSetupService.ts` connects MCP clients. Check a client's own docs before
  changing its file or format, and never rewrite a file that does not parse.
- The exported class names (`Vault`, `Crypto`, `PostgresAdapter`, `SqliteAdapter`,
  `SupabaseAdapter`) are the published API. Keep them even though their files are named
  `*Service.ts`.

## Commands

Node 22.18 or newer to build and test; the package itself runs on Node 22.13 or newer. Run these in
CI's order before opening a pull request:

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Use `npm install` only to change the lockfile.

## Rules

- TypeScript is strict. No `any` outside `__tests__` folders; prefer a precise type over a cast.
- ESM everywhere, with `.js` on every relative import specifier, even though the files are `.ts`.
- Error messages start with `cryptofort:` (or `cryptofort <command>:` in the CLI) and name the
  variable, table or key at fault and what to do about it.
- Never log a secret: not in an error, a debug line or a test fixture that looks real.
- Database drivers are optional peer dependencies. Import them with `await import(...)` so nobody
  installs a client they do not use.
- `npx cryptofort setup` must work with nothing else installed, so the MCP SDK is a dependency and
  SQLite falls back to the one built into Node.
- No test may need a running database server: the Postgres and Supabase tests drive fakes and
  SQLite runs in memory. A test that needs a server stops being run.
- Anything touching crypto or expiry gets a test: those are the two places where a silent bug
  hands out a secret it should not.

## Vault behavior to keep

- `put` creates or updates by `(namespace, name)`. On update the secret is always resealed and only
  the optional fields passed are patched: a missing `tags` keeps the old tags, `tags: []` clears
  them, `expiresAt: null` removes an expiry.
- `put` returns whether it stored the credential. `replace: false` leaves a live one alone, which is
  how `import` skips.
- `put` tries again when another writer changed the record between its read and its write, and reports
  success only once a live record is there.
- `get`, `put` and `remove` default to the `default` namespace; `search` and `list` span all of
  them unless one is passed.
- `remove` returns whether a record was deleted, because a mistyped name otherwise looks exactly
  like a delete that worked. Given the `updatedAt` from a list or search, it keeps a record that
  has changed or expired since and returns false.
- A failed tag check on `get` means the wrong key or a record that was altered or copied; there is
  no repair but to `put` the right value again.

## Releasing

1. Bump `version` in package.json and both versions in `server.json` in a normal pull request. The
   scheme is `YEAR.WEEK.PATCH`; npm refuses a version it already published.
2. After it merges, publish a GitHub Release from `main`. `.github/workflows/publish.yml` builds,
   runs the tests, packs once and publishes to npm as `cryptofort` (trusted publishing) and to
   GitHub Packages as `@bradley-t-t/cryptofort`, then lists `server.json` in the MCP Registry, which
   refuses it unless its name matches `mcpName` in package.json.
3. Keep the file name `publish.yml`: npm's trusted publisher is registered to it.

A merge to `main` deploys nothing.

## Other files here

- `Security.md`: read before touching sealing, keys, expiry or what is stored in plain text.
- `Stores.md`: read before changing a store, the schema or the environment variables.
- `MCP.md`: read before adding or changing an MCP tool or the server's start-up.
- `Run.md`: read before changing `cryptofort run`.

## Contributing

- Open an issue before starting a large change, so its direction is agreed first. A small fix goes
  straight to a pull request.
- Keep secrets, master keys and connection strings out of issues, pull requests and logs, and use
  made-up values in tests.
- Report a security problem as `Security.md` says, never in a public issue.
- Fork, branch from `main`, keep the pull request to one change, and leave `version` in package.json
  alone.
- `npm run format` and `npm run lint:fix` fix most of what the first two checks report.
- Try the change on a throwaway vault, not one that holds real credentials.
- Say in the pull request what changed, why, how it was tried, and what it changes about who can
  read, write or delete a secret.
- Leave AI tool credits out of commits, the title and the description: `check` refuses them.
- Use only code whose license allows it in an MIT project, which rules out the GPL.
