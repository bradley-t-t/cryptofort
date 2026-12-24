# cryptofort run

`cryptofort run` decrypts named credentials into a command's environment, runs the command, and
exits with its exit code. It prints nothing, so the value stays off the command line, out of shell
history and out of an agent's transcript.

- `src/utils/runs/RunPlanUtility.ts` parses the command line.
- `src/services/environment/EnvironmentFileService.ts` reads the env file.
- `src/services/runs/RunService.ts` resolves the credentials and runs the command.

```
cryptofort run [--namespace <ns>] [--env-file <path>] <credential>[=<ENV_VAR>]... -- <command> [args...]
```

## Behavior to keep

- `<credential>` without `=<ENV_VAR>` goes into its name in upper case, with every run of other
  characters turned into one `_`, leading and trailing `_` dropped, and a `_` put in front of a
  leading digit: `stripe-secret-key` becomes `STRIPE_SECRET_KEY`, `db.url` becomes `DB_URL`.
- `--namespace` (or `-n`) applies to every credential and defaults to `default`.
- `--` is required. Everything after it runs as given, with no shell in between.
- It reads the same variables as `cryptofort-mcp`, from its own environment or from `--env-file`
  (a `NAME=value` file, `~/` allowed). With neither, it opens the vault `cryptofort setup` made.
- An env file that anyone but its owner can read is refused, because a key others could read has to
  be treated as read.
- The command gets this process's environment minus every `CRYPTOFORT_*` variable and
  `SUPABASE_SERVICE_ROLE_KEY`, and nothing from the env file. Named credentials are applied last,
  so one mapped onto a removed name on purpose is still set. `PG*` and `AWS_*` variables pass
  through.
- Every credential is resolved before the command starts. If any is missing or expired, it names
  each one and runs nothing: a command missing a value fails later and further from the cause.
- Exit codes: the command's own; 128 + n when signal n stopped it; 1 for a missing credential or a
  vault that would not open; 2 for a bad command line; 126 when the command cannot be executed;
  127 when it is not found.
- Ctrl-C reaches the command straight from the terminal. A `SIGTERM` or `SIGHUP` sent to
  `cryptofort run` alone is passed on to the command.

## What it does not protect

- The command can print the value. This keeps a secret away from an agent that runs trusted
  scripts, not from one that writes its own command.
- It runs as the user. Anyone who can read the env file can open the vault without it.
- Child processes of the command inherit the credentials.
