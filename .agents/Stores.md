# Stores

The vault runs on PostgreSQL, SQLite, MySQL, MariaDB, SQL Server, Oracle, MongoDB, Redis,
Elasticsearch, DynamoDB or Supabase. Only the store changes; sealing, expiry and the MCP tools are
the same on all of them.

## Rules for every store

- Extend `KeyedStore` (`src/services/stores/KeyedStoreService.ts`) for a new store, or `SQLTable`
  when it speaks SQL. They hold search, keys and the row format, so a store only moves rows. SQLite,
  Postgres and Supabase are older and implement `CredentialStore` themselves.
- Implement `CredentialStore` (`src/models/stores/CredentialStore.ts`). Treat the sealed secret as
  opaque: a store never encrypts, decrypts or looks inside a ciphertext.
- `init()` runs on every start, so it must be idempotent: create the schema when it is missing and
  do nothing when it exists.
- Build the schema from `src/constants/stores/SchemaConstants.ts`, so every store keeps the same
  columns. The table is `cryptofort_credentials`; `(namespace, name)` is unique.
- `searchMeta` and `listMeta` return metadata only. Never select the ciphertext columns into them.
- Nothing alters an existing table on start. npm 0.1.0 and 0.2.0 created the table without
  `expires_at`; on such a table every write fails, so add the column by hand
  (`alter table cryptofort_credentials add column expires_at timestamptz`, `text` on SQLite).
- Store timestamps as ISO 8601 UTC. `removeExpired` compares strings, and on SQLite that compare is
  textual, so any other format breaks expiry.
- Load the driver with `await import(...)` inside the store, so importing the package never needs
  a driver the caller does not use.
- Export a new store from `src/index.ts`, and add a test that drives a fake or an in-memory
  database.
- Wire new configuration through `STORES` in `src/services/stores/StoreSetupService.ts`
  with `readEnv` / `requireEnv`, and add the variable to the table below.

## Stores built on KeyedStore

- Each credential is one row or document under `record_key`, a SHA-256 of namespace and name. Never
  look one up by name: databases disagree on case and trailing spaces, and MySQL, SQL Server and
  Elasticsearch limit how long a key may be.
- Search reads all metadata and filters in the process. That suits a vault of thousands, not
  millions.
- Describe a driver's client with an interface in the store's file, never an imported type, or every
  TypeScript user needs that driver installed.
- Redis can drop keys when memory is full. Tell nobody to use a server with an eviction policy other
  than `noeviction`, or one with no persistence.
- DynamoDB refuses a credential over 400 KB.
- A MySQL server on another machine needs TLS for its default login: end the URL with `?ssl={}`.
- A `CRYPTOFORT_MONGODB_URL` with no database name uses `cryptofort`, not the driver's `test`.

## Known differences

- SQLite also matches a free-text query against the JSON tag text; Postgres and Supabase do not.
  Use the `tags` option to filter by tag.
- With no `limit`, Postgres caps a search at 1000 rows. SQLite applies none. Supabase applies none
  either, but PostgREST has its own server-side maximum.
- SQLite keeps `tags` and `metadata` as JSON text and timestamps as text.
- SQLite uses better-sqlite3 when it is installed and `node:sqlite` when it is not. Both must pass
  the same statements, so use only what the two share.
- SQLite allows one writer at a time: fine for one process, not for several agents sharing a vault.

## Environment variables

The MCP server and the CLI read only these, or `~/.cryptofort/env` when none is set. The library takes constructor arguments
instead.

| Variable                           | Needed for    | Default         | Purpose                                                    |
| :--------------------------------- | :------------ | :-------------- | :--------------------------------------------------------- |
| `CRYPTOFORT_KEYCHAIN`              |               |                 | Keychain entry holding the key. Setup writes it.           |
| `CRYPTOFORT_MASTER_KEY`            | no keychain   |                 | Base64 key that decodes to exactly 32 bytes.               |
| `CRYPTOFORT_ADAPTER`               |               | `supabase`      | The store, any case. `cryptofort --help` lists them.       |
| `CRYPTOFORT_KEY_ID`                |               | `default`       | Id stamped on newly sealed records, for rotation.          |
| `SUPABASE_URL`                     | Supabase      |                 | Project URL.                                               |
| `SUPABASE_SERVICE_ROLE_KEY`        | Supabase      |                 | Service-role key; the anon key cannot write the table.     |
| `CRYPTOFORT_SUPABASE_DB_URL`       |               |                 | Direct Postgres URL, used only to create the schema.       |
| `CRYPTOFORT_POSTGRES_URL`          | Postgres      |                 | Connection string for the `postgres` driver.               |
| `CRYPTOFORT_MYSQL_URL`             | MySQL         |                 | Connection URL.                                            |
| `CRYPTOFORT_MARIADB_URL`           | MariaDB       |                 | Connection URL, `mysql://` or `mariadb://`.                |
| `CRYPTOFORT_SQLSERVER_URL`         | SQL Server    |                 | Connection string, `Server=host,1433;Database=...`.        |
| `CRYPTOFORT_ORACLE_USER`           | Oracle        |                 | User name.                                                 |
| `CRYPTOFORT_ORACLE_PASSWORD`       | Oracle        |                 | Password.                                                  |
| `CRYPTOFORT_ORACLE_CONNECT_STRING` | Oracle        |                 | `host:1521/service` or a TNS description.                  |
| `CRYPTOFORT_MONGODB_URL`           | MongoDB       |                 | Connection URL.                                            |
| `CRYPTOFORT_REDIS_URL`             | Redis         |                 | Connection URL, `redis://` or `rediss://`.                 |
| `CRYPTOFORT_ELASTICSEARCH_URL`     | Elasticsearch |                 | Node URL.                                                  |
| `CRYPTOFORT_ELASTICSEARCH_API_KEY` |               |                 | API key, when the URL holds no login.                      |
| `CRYPTOFORT_SQLITE_PATH`           |               | `cryptofort.db` | SQLite file. Relative paths resolve from the start folder. |

DynamoDB takes the usual `AWS_` variables or profile and has none of its own.

The store is built before the key is read, so a bad store setting is reported first. An unknown
`CRYPTOFORT_ADAPTER` fails at start with `cryptofort: unknown CRYPTOFORT_ADAPTER '<value>'`.
Under an MCP client the working folder is the client's, so a relative `CRYPTOFORT_SQLITE_PATH`
silently creates an empty vault somewhere else; use an absolute path.

## Supabase

- The Supabase client speaks PostgREST, which cannot run DDL. So `init()` probes for the table
  through PostgREST and, when it is missing, creates it through the direct connection in
  `CRYPTOFORT_SUPABASE_DB_URL`. Every read and write still goes through the Supabase client.
- `init()` outcomes: table present, a cheap no-op; table missing with the URL set, it creates the
  table, indexes and row-level security; table missing without the URL, it throws and names the
  variable; any other error (auth, network), it warns on stderr and goes on, so it never provisions
  over a real problem.
- The MCP server closes the provisioning connection once the DDL is done. The URL is a
  full-privilege credential that is not needed once the schema exists.
- The service-role key is full database access. It belongs on a server only, never in a browser.
- Row-level security is enabled with no policies as defense in depth, so the anon key reads
  nothing. The real protection is still the encryption.

## Postgres

`PostgresAdapter` takes a client the caller built, so pooling, TLS and timeouts are the caller's.
`init()` re-runs its DDL on every start, so the role must own the table. `gen_random_uuid()` fills
`id` by default (built in from Postgres 13).

## How environment values are checked

`src/utils/environment/EnvironmentUtility.ts` checks every value as it enters the process, because
several values go straight into HTTP headers. A character above U+00FF there makes `fetch` throw
deep inside the HTTP client with an error that names nothing useful.

- Removed without a word: surrounding whitespace, one matched pair of surrounding quotes, the
  byte-order mark and zero-width characters. A value left empty counts as unset.
- Refused by name, with the character and its position: anything outside printable ASCII
  (U+0021 to U+007E) in a credential, URL or id.
- A masked value (the dots a UI shows in place of a secret) gets its own message, because the fix
  is to copy the real value.
- `CRYPTOFORT_SQLITE_PATH` skips the ASCII rule: a file path never reaches a request and may hold
  spaces or accents.
- A refused value is printed as one line with no stack trace, because operators read it in the MCP
  client's log.
