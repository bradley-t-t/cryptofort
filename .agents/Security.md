# Security

## What is sealed

- Only `secret` is encrypted. `name`, `description`, `provider`, `tags`, `metadata`, `namespace`,
  the timestamps, `expiresAt` and `keyId` are plain text, so search and list work without a key.
  This is how the MCP server can describe the vault without a secret leaving the database.
- Never put a secret in a name, description, provider, tag or metadata value: anyone who can read
  the table can read them all.
- Metadata also reveals shape (which providers have live keys, when a token was last used).

## How a secret is sealed

- AES-256-GCM through Web Crypto (`src/services/crypto/CryptoService.ts`).
- The key is 32 bytes, base64, read from `CRYPTOFORT_MASTER_KEY`, or from the keychain entry named by
  `CRYPTOFORT_KEYCHAIN` when that is unset. It is never written to the
  database. Any other length is refused at construction.
- Every seal uses a fresh random 12-byte IV, stored beside the ciphertext, so the same secret
  written twice gives different ciphertext.
- The 16-byte tag sits in its own column and is checked on every read.
- The additional authenticated data (AAD) is `` `${namespace}\0${name}` ``. It is bound into the
  tag but not stored. So a sealed value copied onto another row fails the tag check instead of
  opening there. Someone with write access can destroy a record but cannot swap one in.
- Names and namespaces holding a NUL character are refused, because NUL separates them in the AAD.
- Records sealed before AAD binding existed still open without it. The first successful read
  reseals them with the binding and writes them back, even on a read-only MCP server. A write that
  lands during that first-read reseal can be overwritten by it.
- `new Vault({ ..., allowUnboundLegacy: false })` refuses unbound records outright.

## Where setup keeps the key

- `KeychainService.ts` uses what each system ships: `security` on macOS, `secret-tool` on Linux, and
  encryption tied to the signed-in account on Windows. No package is added for it: a dependency
  there would see the master key.
- Pass the key through a pipe, never as an argument, because other programs can read a command line.
- Read the key back before relying on it. One that was not really stored is a lost vault.
- With no usable keychain, as on a server or over SSH, setup says so and keeps the key in
  `~/.cryptofort/env`. Running setup again moves it once a keychain is there.
- A server with no read or write permission never asks the keychain for the key.
- `cryptofort key` prints the key only to a terminal, so an agent's captured output never holds it.

## Key ids and rotation

Every record carries a `keyId`. `Crypto` seals new writes with the active key and opens old
records with the `keys` map, so rotating a key is a config change:

1. Build `Crypto` with the new `key`, a new `keyId`, and `keys` holding both the new key and the
   old one under its old id.
2. Read every record and `put` it back to reseal it under the new key.
3. Once no record names the old `keyId`, drop it from `keys` and destroy the old key.

The MCP server cannot rotate: it builds `Crypto` from `CRYPTOFORT_MASTER_KEY` and
`CRYPTOFORT_KEY_ID` only, with no `keys` map. Rotate with a script that uses the library, then
restart the server with the new key and id. Resealing does not rotate the credentials themselves:
if the old key leaked, rotate each credential at its provider.

## Expiry

- Expiry is checked on read. `get` deletes an expired record and returns `null`; search and list
  skip it even while the row exists.
- `purgeExpired()` deletes the rows. The MCP server runs it at start and every hour, whether or not
  `--allow-write` is on, because it carries out a decision the owner already made.
- `put` on a record that has already expired deletes it and writes the new one whole, so a stale
  expiry or tag set cannot carry over and kill the new secret.
- Timestamps are stored as canonical UTC ISO 8601. SQLite compares them as text, so a value in
  another offset or format would sort wrongly and its expiry would never fire.
- Expiry limits exposure over time. It is not revocation: a leaked secret must be rotated at its
  provider.

## The permission model

- MCP tools are gated by omission: a server started without a permission never registers the tools
  it covers. There is no handler that checks a flag, so there is nothing for a model to argue past.
- Reading a secret is the only operation that produces plain text. Writing can be undone by
  writing again. Deleting cannot be undone. That is why each has its own flag.

## The transcript problem

A secret returned into an agent's chat is written into its transcript, which is stored, synced and
read later. The credential then outlives the job it was fetched for by weeks. So the default MCP
server serves metadata only. The agent finds which credential a job needs, and a separate process
uses the value: `cryptofort run`, or a second MCP server started with `--allow-secret-read` for a
worker. `credential_put` has the same problem in reverse: the agent had to type the secret. Store
values with `cryptofort add`, which reads them from a hidden prompt or a pipe.

## Other properties to keep

- Search terms cannot become filters: they are quoted for PostgREST's filter grammar on Supabase
  and passed as parameters on Postgres and SQLite.
- Environment values are checked as they enter the process (see `Stores.md`).
- Diagnostics never carry a secret. A driver error can name its connection, so treat the server's
  stderr like a database log.
- A new SQLite file is created with mode 0600, and an existing one readable by group or others
  gets one warning at start (not on Windows).
- Row-level security is enabled on the Supabase table as defense in depth; the rows hold
  ciphertext either way.

## What it does not protect

- No users, roles or per-caller permissions. Anyone with the key and a connection reads everything.
  Namespaces organize credentials; they are not a permission boundary.
- No wall between the vault and an agent that runs commands as the user. The keychain keeps the key
  out of files, backups and transcripts, but it answers that user's programs, and `cryptofort run`
  opens the vault for anyone who can run it. Never claim more than that.
- No memory protection: a decrypted secret is an ordinary string a heap dump can read.
- No audit trail: `lastAccessedAt` records that a secret was read, not by whom.
- No secure deletion: `remove` issues a `delete`; backups and unvacuumed pages are the database's
  business.
- No defense once `CRYPTOFORT_MASTER_KEY` is out. A database dump without it is useless; the two
  together are a full compromise. A lost key is a lost vault: there is no recovery.

## Reporting a problem

- Use a [private security advisory](https://github.com/bradley-t-t/cryptofort/security/advisories/new). If that is not
  available, open an issue that says only that a security report is waiting, with no details.
- Include what an attacker gains and needs to start with, the affected version, store and Node
  version, and a minimal reproduction.
- Fixes land on the latest release only, so check the problem is still there on it.
- Out of scope: anything that assumes possession of the master key, the database credentials or the
  host; the plain-text columns above; `--allow-secret-read` returning a secret to its caller; and a
  dependency advisory with no path through this package's code.
