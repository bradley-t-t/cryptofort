# Security policy

Report a security problem in `cryptofort` privately, never in a public issue: a flaw in a credential
vault exposes whatever it holds.

## Reporting

- Use a
  [private security advisory](https://github.com/bradley-t-t/cryptofort/security/advisories/new).
  Only the maintainers see it.
- If private reporting is not available, open a public issue that says only that a security report
  is waiting and asks for a private channel. Give no details in it.
- Include what an attacker gains and what they need to start with; the affected version, store and
  Node version; a minimal reproduction (a failing test against this repository is best); and
  whether the problem is already public.
- Give the maintainers time to release a fix before publishing. If disclosure is set for a fixed
  date, say so in the report.

| Stage                                   | Target                    |
| :-------------------------------------- | :------------------------ |
| Acknowledgement that the report arrived | 3 working days            |
| Initial assessment and severity         | 7 working days            |
| Fix released, or a plan with a date     | 30 days for high severity |

Reporters are credited in the advisory unless they ask not to be.

## Supported versions

Versions follow the calendar (`YEAR.WEEK.PATCH`). Fixes land on the latest release only; there are
no long-term support branches. Upgrade before reporting a bug seen only on an old version.

| Version               | Supported |
| :-------------------- | :-------- |
| Latest release on npm | Yes       |
| Anything older        | No        |

## Out of scope

- Anything that already assumes possession of `CRYPTOFORT_MASTER_KEY`, the database credentials or
  the host.
- Plain-text metadata columns (`name`, `description`, `provider`, `tags`, `metadata`). That is the
  design: search works without the master key.
- `--allow-secret-read` returning a secret to its caller. That is what the flag is for.
- Dependency advisories with no shown path through this package's own code. Report those as
  ordinary issues.
- Missing hardening headers, rate limiting or brute-force protection: the package is a library and
  a stdio MCP server with no network service.
- Social engineering, physical access, and denial of service against the reporter's own database.
- Supabase, Postgres, SQLite, the MCP SDK and MCP clients: report those to their own maintainers.
