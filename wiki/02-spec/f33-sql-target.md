---
id: F33
title: SQL target (Postgres extension)
status: specified
area: target
phase: 6
depends_on: [F6, F13, F20, F22, F38, F39]
stainless_keys: [targets.sql, targets.sql.extension_name, targets.sql.options]
---

# F33 — SQL target (Postgres extension)

**Area: target · Phase 5 · Stainless parity: full (Stainless marked it experimental)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates a **PostgreSQL extension** that lets SQL users call the API from inside
the database. It wraps the [Python SDK](f22-python.md) with PL/Python functions, so a query such as
`select * from acme.accounts_list()` returns rows fetched from the API.

**Must do**
- **Prerequisites.** The `python` target must be enabled; without it the build is an Error. The
  extension needs PostgreSQL 14+ with `plpython3u` ([SQL docs](https://www.stainless.com/docs/sdks/sql/)).
- **Mapping** ([SQL docs](https://www.stainless.com/docs/sdks/sql/)):
  - each resource becomes a Postgres schema;
  - each response object becomes a composite type;
  - each operation becomes a SQL function (retrieve, list, create, update, delete);
  - a paginated list becomes a set-returning function that follows pages as rows are consumed
    ([F13](f13-pagination.md)).
- **Credentials.** The API key is a database setting, `ALTER DATABASE <db> SET <extension>.api_key = ...`,
  read at call time; it takes effect from the next session.
- **Timeouts.** The extension sets no HTTP timeout of its own; callers bound calls with Postgres's
  `statement_timeout`. Retries and errors follow the [target contract](f20-target-contract.md) through the
  Python SDK, with SDK errors raised as Postgres errors.
- **Name.** `extension_name` (required, a lowercase identifier) names the extension, its control file
  and its settings prefix.
- **Files.** A `<extension>.control` file, versioned SQL install scripts and the packaged Python SDK,
  installable into `pg_config --sharedir`/extension.

**Stainless behaviour honoured**
- `targets.sql` and `extension_name` as above; edition `sql.2025-12-08`; options empty
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- Publishing to PGXN (`publish.pgxn`) is owned by [F39](f39-publishing.md). Which PGXN credentials
  Stainless used is **UNCONFIRMED**; the docs do not name them.
- References: [SQL target](../03-stainless-reference/targets/sql.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).

**Out of scope**
- Databases other than PostgreSQL.
- Write-through foreign data wrappers; the extension exposes functions only, as Stainless's did.

**Evidence**
- https://www.stainless.com/docs/sdks/sql/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- Notes: [raw 06 §13](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. `CREATE EXTENSION <name>` succeeds on PostgreSQL 14 and the latest release.
2. With the API key set, `select count(*) from <schema>.<resource>_list()` against the F35 mock server
   returns rows from every page.
3. Enabling `sql` without `python` fails with an Error naming the missing target.
4. An API 404 surfaces as a Postgres error carrying the status and request id.

---

**Depends on:** [F6](f06-resources-and-methods.md), [F13](f13-pagination.md), [F20](f20-target-contract.md),
[F22](f22-python.md), [F38](f38-versioning-and-release.md), [F39](f39-publishing.md)
**Applies:** [P1, P4, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
