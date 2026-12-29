---
title: SQL target (Stainless reference)
sources:
  - https://www.stainless.com/docs/sdks/sql/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/diagnostics/
retrieved: 2026-10-28
---

# SQL target — `targets.sql`

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on; this page records the Stainless **SQL target**. It generated a
PostgreSQL extension that exposes the customer's REST API as typed SQL functions. The owning stainlex
feature is [F33](../../02-spec/f33-sql-target.md).

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [SQL] | https://www.stainless.com/docs/sdks/sql/ |
| [R] | https://www.stainless.com/docs/reference/config/ (the `targets.sql` entry in the top-level table) |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Experimental** [SQL].
- Stainless said it had not been tested exhaustively in production, might lack expected features, and
  could change in breaking ways.
- The first edition is dated `sql.2025-12-08`, so the target dates from around December 2025 [SQL][R].

## Requirements

- **PostgreSQL 14 or later**, with **PL/Python** (`plpython3u`) available. The extension makes its HTTP
  calls from Python running inside the database [SQL].
- PostgreSQL builds compiled from source need `--with-python` [SQL].
- **A `python` target.** The extension depends on the generated Python SDK [SQL].

## What is generated and its shape

**Mapping from API to PostgreSQL** [SQL]

| API concept | PostgreSQL construct |
|---|---|
| Resource | A schema, e.g. `users` |
| Object | A composite type |
| Operation | A SQL function (retrieve, list, create, update, delete) |
| Paginated list | A set-returning function that pages automatically |

**Usage shape**
- Load the extensions: `CREATE EXTENSION plpython3u;`, then `CREATE EXTENSION <extension_name>;` [SQL].
- Set the API key as a database-level setting named `<extension_name>.api_key`. It takes effect in the
  next session [SQL].
- **Call shapes** [SQL]:
  - positional, e.g. a retrieve that takes an ID;
  - named, with `:=`;
  - set-returning lists that are queried with `SELECT * FROM …`.

**Limits**
- PostgreSQL caps function arguments at 100. An operation with more is skipped, with the warning
  `Sql/TooManyFunctionArgs` [D].
- PostgreSQL functions have no HTTP timeout of their own. Stainless advises `statement_timeout` at
  session or database level [SQL].

**Troubleshooting** [SQL]
- `plpython3u` is missing: install the distro's PL/Python package.
- Permission is denied when setting the API key: it needs superuser or `ALTER DATABASE` rights.
- The extension is not found: check `pg_config --sharedir`/extension and the `.control` file, then
  restart the server.

## Editions

| Edition | Change |
|---|---|
| `sql.2025-12-08` | The initial SQL edition, and the default when `edition` is absent [SQL][R] |

See [editions](../editions.md).

## Config keys

All keys are from [R]. `targets.sql` is defined inline in the top-level `targets` table rather than in its
own section. The shared keys `readme_title`, `screencast`, `skip` and `keep_files` are in
[config reference — targets](../config-reference-targets.md).

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.sql.edition` | string | oldest (`sql.2025-12-08`) | Target edition |
| `targets.sql.extension_name` | string (required) | — | The PostgreSQL extension name used in `CREATE EXTENSION`. Must be a valid identifier: lowercase letters, digits and underscores, starting with a letter [SQL] |
| `targets.sql.production_repo` | string \| null | — | Repo the extension is pushed to. `#branch` is optional |
| `targets.sql.publish.pgxn` | boolean (required) | — | Publish to PGXN on release |
| `targets.sql.publish.github.release_assets` | (string \| {name, path})[] | — | Extra files attached to GitHub Releases |
| `targets.sql.publish.release.branch` | string | — | release-please target branch |
| `targets.sql.publish.release.prerelease` | boolean | — | Mark GitHub Releases as pre-releases |
| `targets.sql.options` | object (empty) | — | Reserved. No options are documented |

## Registry and secrets

- **PGXN** (PostgreSQL Extension Network) [SQL]:
  - Merging a release PR tags the version.
  - The extension is then packaged and uploaded to PGXN.
  - Users install it with `pgxn install <extension_name>`.
- The PGXN credentials or secrets the publish workflow needs are **not documented** (**UNCONFIRMED**).
- General release mechanics are in [repo and release](../repo-and-release.md).

## Stainlex owner

- Feature: [F33 — SQL target (Postgres extension)](../../02-spec/f33-sql-target.md).
- It depends on the Python target, [F22](../../02-spec/f22-python.md).
- Keys: [config reference — targets](../config-reference-targets.md).

## Open items

- The PGXN publishing secrets (**UNCONFIRMED**).
- How auth schemes other than a single API key map to database settings (**UNCONFIRMED**).
- How streaming, uploads and webhooks behave in SQL, if they are supported at all (**UNCONFIRMED**).
- Whether the extension pins the Python SDK version it imports (**UNCONFIRMED**).
