export const USAGE = `usage: cryptofort <command>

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

export const RUN_USAGE = `usage: cryptofort run [--namespace <ns>] [--env-file <path>] <credential>[=<ENV_VAR>]... -- <command> [args...]

Runs <command> with each named credential decrypted into its environment, so the
value never appears on a command line, in shell history, or in the output of the
process that asked for it. It cannot stop the command itself printing it. A
credential given without =<ENV_VAR> is read from its own name in upper case, with
every run of other characters turned into an underscore: stripe-secret-key
becomes STRIPE_SECRET_KEY.

The vault is configured by the same environment variables as cryptofort-mcp,
taken from this process's environment or from --env-file, a NAME=value file only
its owner can read. With neither, it is the vault cryptofort setup made. The command inherits neither: it gets the credentials it was
named and nothing that would let it open the vault itself.`;
