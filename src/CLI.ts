#!/usr/bin/env node
import { constants } from 'node:os';
import { vaultFromEnv } from './services/vaults/VaultSetupService.js';
import {
  RUN_USAGE,
  UsageError,
  childEnv,
  loadEnvFile,
  parseRunArgs,
  resolveCredentials,
  runCommand,
} from './services/runs/RunService.js';
import { keyCommand, setupCommand } from './services/commands/SetupCommandService.js';
import {
  addCommand,
  importCommand,
  listCommand,
  removeCommand,
} from './services/commands/VaultCommandService.js';
import { createVaultHome, hasVaultEnv, vaultHome } from './services/vaults/VaultHomeService.js';
import { VERSION } from './constants/versions/VersionConstants.js';

const USAGE = `usage: cryptofort <command>

  setup [--key-in-file]        create a vault, keep its key in this computer's keychain, and
                               connect it to Claude Code, Codex, Cursor and VS Code
  add <name>                   store a credential, typed at a hidden prompt or piped in
      [--namespace <ns>] [--provider <name>] [--description <text>] [--tag <tag>]...
  import <file>                store every value in a .env file under its own name
      [--namespace <ns>] [--replace]
  list [--namespace <ns>]      show what is stored, never the values
  remove <name>                delete a credential for good
      [--namespace <ns>] [--yes]
  run <name>... -- <command>   run a command with credentials in its environment
  mcp                          start the MCP server
      [--allow-secret-read] [--allow-write] [--allow-delete]
  key                          show the master key, to back it up
  --version

cryptofort run --help explains run in full.

Setup keeps the vault in SQLite. To use another database, install its package and
set these in the environment or in ~/.cryptofort/env, with CRYPTOFORT_MASTER_KEY:

  CRYPTOFORT_ADAPTER  package                   settings
  postgres            postgres                  CRYPTOFORT_POSTGRES_URL
  mysql               mysql2                    CRYPTOFORT_MYSQL_URL
  mariadb             mysql2                    CRYPTOFORT_MARIADB_URL
  sqlserver           mssql                     CRYPTOFORT_SQLSERVER_URL
  oracle              oracledb                  CRYPTOFORT_ORACLE_USER, _PASSWORD
                                                and _CONNECT_STRING
  mongodb             mongodb                   CRYPTOFORT_MONGODB_URL
  redis               redis                     CRYPTOFORT_REDIS_URL
  elasticsearch       @elastic/elasticsearch    CRYPTOFORT_ELASTICSEARCH_URL
                                                and _API_KEY if it needs one
  dynamodb            @aws-sdk/client-dynamodb  the usual AWS_ variables
  supabase            @supabase/supabase-js     SUPABASE_URL and
                                                SUPABASE_SERVICE_ROLE_KEY`;

/** Starts the MCP server. A client that was only told to start it has no setup step, so the first
 * start makes the vault. Any vault or Supabase setting means one was meant, and it must open. */
async function serve(args: string[]): Promise<void> {
  if (!hasVaultEnv() && !process.env.SUPABASE_URL && createVaultHome()) {
    console.error(`cryptofort: created a vault in ${vaultHome().folder}`);
  }
  const { startMCPServer } = await import('./services/mcp/MCPStartService.js');
  await startMCPServer(args);
}

/** Returns the exit code, or undefined while the MCP server is left running. */
async function main(argv: string[]): Promise<number | undefined> {
  const [command, ...rest] = argv;
  if (command === '--version' || command === '-v') {
    console.log(VERSION);
    return 0;
  }
  if (command === '--help' || command === '-h' || command === 'help') {
    console.log(USAGE);
    return 0;
  }
  if (command === undefined) {
    console.error(USAGE);
    return 2;
  }
  if (command === 'mcp') {
    await serve(rest);
    return undefined;
  }
  const commands = {
    setup: setupCommand,
    key: keyCommand,
    add: addCommand,
    import: importCommand,
    list: listCommand,
    remove: removeCommand,
  };
  if (Object.hasOwn(commands, command)) {
    if (rest.includes('--help') || rest.includes('-h')) console.log(USAGE);
    else await commands[command as keyof typeof commands](rest);
    return 0;
  }
  if (command !== 'run') throw new UsageError(`cryptofort: unknown command '${command}'`);
  if (rest[0] === '--help' || rest[0] === '-h') {
    console.log(RUN_USAGE);
    return 0;
  }

  const plan = parseRunArgs(rest);
  // The command inherits the environment as it was before any env file was read,
  // so the vault configuration in the file reaches this process and no further.
  const inherited = { ...process.env };
  if (plan.envFile !== undefined) loadEnvFile(plan.envFile);
  const vault = await vaultFromEnv();
  const secrets = await resolveCredentials(vault, plan);
  let result;
  try {
    result = await runCommand(plan.command, childEnv(inherited, secrets));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      console.error(`cryptofort run: ${plan.command[0]}: command not found`);
      return 127;
    }
    if (code === 'EACCES') {
      console.error(`cryptofort run: ${plan.command[0]}: permission denied`);
      return 126;
    }
    throw err;
  }
  // A command stopped by a signal is reported the way a shell reports it, as
  // 128 plus the signal's number, so a caller sees an interrupt and not success.
  if (result.signal) return 128 + (constants.signals[result.signal] ?? 0);
  return result.code ?? 1;
}

// Node 22 calls its built-in SQLite experimental on every start, which is noise to someone storing a
// key. Every other warning still prints.
process.removeAllListeners('warning');
process.on('warning', (warning) => {
  if (warning.name !== 'ExperimentalWarning') console.error(`${warning.name}: ${warning.message}`);
});

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== undefined) process.exit(code);
  },
  (err) => {
    // Known failures print one sentence that says what to fix; only unexpected ones get a stack
    // trace. No message carries a credential: the values exist only in the command's environment.
    if (err instanceof UsageError) {
      console.error(
        `${err.message}\n\n${err.message.startsWith('cryptofort run') ? RUN_USAGE : USAGE}`,
      );
      process.exit(2);
    }
    if (err instanceof Error && err.message.startsWith('cryptofort')) {
      console.error(err.message);
    } else {
      console.error(err);
    }
    process.exit(1);
  },
);
