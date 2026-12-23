# Contributing to CryptoFort

Bug reports, ideas and pull requests are welcome.

## Report a bug or suggest a change

- Search the [open issues](https://github.com/bradley-t-t/cryptofort/issues) first, then [open a new one](https://github.com/bradley-t-t/cryptofort/issues/new/choose).
- Never post a secret, a master key or a connection string, in an issue, a pull request or a log.
- Open an issue before starting a large change, so its direction is agreed before the work is done. A small fix can go straight to a pull request.
- Report a security problem privately, as [SECURITY.md](SECURITY.md) says.

## Set up

Node 22.18 or newer. No database server is needed.

```bash
git clone https://github.com/<your account>/cryptofort.git
cd cryptofort
npm ci
```

`npm ci` also builds the package into `dist/`. Use `npm install` only to change the lockfile.

Run the commands the `check` job runs, in its order:

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run format` and `npm run lint:fix` fix most of what the first two report.

On a pull request, `check` also refuses:

- a commit that credits an AI tool, in a `Co-authored-by` trailer, a "generated with" line, or its author or committer;
- an added key or token, private network address, phone number or personal email address;
- an added query that selects every column of a table (`.from('table').select('*')`);
- a file put back the way it was before a recent commit on `main`, unless the pull request names that commit.

## Write the change

- Read [agents/Project.md](../agents/Project.md) for where things live and the rules that hold everywhere. It names the file to read before changing encryption, a store, the MCP server or `cryptofort run`.
- Name each file in PascalCase for what is in it, with acronyms in capitals: `VaultSetupService.ts`.
- Put code under its layer (`models`, `services`, `utils`, `constants`), then a folder for its subject: `src/services/stores/`.
- Write a comment only for a reason the code cannot show.
- Add a test for anything that touches encryption or expiry. No test may need a running database server.
- Never print or log a secret, and use made-up values in tests and examples.
- Use only code whose license allows it in an MIT project, which rules out the GPL.

## Open a pull request

1. Fork the repository and branch from `main`.
2. Keep the pull request to one change, and leave `version` in `package.json` alone.
3. Try the change on a throwaway vault, never one that holds real credentials.
4. Say what changed, why, and how it was tried. Say so plainly if it changes what an MCP tool can read, write or delete.
5. Leave AI tool credits out of the title and description too. The title can become the commit subject on `main`.
6. Wait for `check` and `Dependency audit` to pass. A maintainer reviews it and squashes it into one commit on `main`.

Contributions are released under the [MIT License](../LICENSE).

## Conduct

Be respectful and keep discussion on the work. Harassment, insults and personal attacks are removed, and repeating them ends access to the project.
