---
id: F47
title: stainlex MCP server
status: built
area: platform
phase: 3
depends_on: [F4, F9, F20, F41, F42, F46]
stainless_keys: []
---

# F47 — stainlex MCP server

**Area: platform · Phase 3 (D129) · Stainless parity: replaced, not reproduced (`stl mcp` started the hosted platform's
own MCP server, and ended with that service)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is an **MCP server for the generator itself**: `stainlex mcp` lets a coding agent lint a
config, explain a diagnostic, look up a `stainless.yml` key, check a migration and build an SDK through the same
pipeline the [`stainlex` CLI](f42-stainlex-cli.md) calls. It is distinct from the MCP server stainlex generates
for an API ([F31](f31-mcp-server.md)). Added by [D130](../06-decisions/decision-log-phase-3.md) (proposed).

**Status: built; sign-off pending** (2026-12-26). The [proof page](../07-implementation/phase-3/m11-stainlex-mcp-proof-v1.md) has the
test and the run behind each acceptance criterion, and what is not proven.

## As built (amendment of 2026-12-26, M11 task 855)

This section replaces the original text below wherever the two differ. It applies the phase 3 decisions D210 to D219 and
the rulings R31, R43, R44 and R47. The [command page](../../docs/cli/commands/mcp.md) is the full reference, and the
[agent guide](../../docs/agents/stainlex-mcp.md) says how an agent works with it.

- **Command.** `stainlex mcp [--cwd <dir>] [--allow read|write|remote] [--toolsets <slugs>|all]`, over stdio.
- **Tools are derived, never written by hand.** Each tool is a command of the [CLI](f42-stainlex-cli.md), with the same
  arguments and options, run through the same command line. `release status` becomes `release_status`. A command or an
  option whose effect is not classified is not served.
- **Access levels.** `read` is the default: it changes nothing but caches and temporary directories, and stays offline.
  `write` adds what writes files, still offline. `remote` adds what may use the network. Below `remote`, `build`, `diff`
  and `conformance` are forced to `--offline`.
- **Toolsets** are the CLI's command groups. `get-started`, `build-and-release` and `migrate` are on by default; `test`,
  `monitor` and `postman` are added with `--toolsets`.

| Tools listed at | `read` | `write` | `remote` |
|---|---|---|---|
| the default toolsets | 8 | 11 | 13 |
| `--toolsets all` | 10 | 19 | 25 |

- **Never served, at any level:**
  - `monitor run`, `monitor daemon`, `monitor serve` and `mcp` itself;
  - `--watch` of `lint` and `preview`;
  - `--integrate`, `--push`, `--resume` and `--config-branch` of `build`;
  - `--push` and `--rollback` of `adopt`;
  - `--allow-dirty` of `init` and `migrate`;
  - `--runtime` of `conformance`;
  - `--token-env` and `--api-url` of `monitor import runscope`, and `--api-key-env` and `--api-url` of `postman push`;
  - the global `--format` and `--debug`.
- **Results.** The command's `--format json` document, as text and, when it is a JSON object, as `structuredContent`,
  with the exit code in `_meta["stainlex/exitCode"]`. Any exit code but `0` is an error result, and still carries the
  document if the command printed one. What does not fit in 40,000 characters goes to a private folder of that server run.
- **Calls run one at a time.** A cancelled call stops, or never starts. When the client closes stdin, every running
  build is killed and the server exits `0`.
- **No resources and no prompts.** The server gives short instructions instead, and `explain` answers one key or code.

| As written on 2026-12-09 | As built |
|---|---|
| `lint`, `schema`, `diff`, `release_status` | the same names; one key's part of the schema comes from `explain` |
| `explain_diagnostic`, `lookup_config_key` | `explain`, with a code or a key. For a code it returns no fix, because a fix belongs to one diagnostic and not to its code |
| `migrate_check` | `migrate` |
| `build` refused without an `outputPath` input | `build` from `--allow write`; it writes to the output paths the workspace configures, and refuses one it does not own |
| `init` and `migrate` with `write` dry-run unless `write: true` | `init` is served from `--allow write`, and writes. `migrate` only reports, unless a call at that level sets `write` or `out` |
| the principles, key mapping and catalogue as resources | none |

**Why a server as well as a skill (D219).** An agent with a shell can use the generated
[skill](../../skills/stainlex/SKILL.md) and run the commands itself. The server gives what a skill cannot: an access
limit that the user sets, results already parsed, and a way in for clients that have no shell.

---

**Must do** (as written on 2026-12-09)
- **Command.** `stainlex mcp [--cwd <dir>]` serves MCP over stdio. It needs no account and no network
  ([P8](../01-principles/principles.md)).
- **Read-only tools.** Each returns JSON and calls the existing core service, adding no behaviour of its own:

| Tool | What it returns | Feature |
|---|---|---|
| `lint` | The diagnostics for a config and spec, as `stainlex lint --format json` prints them | [F4](f04-diagnostics.md) |
| `explain_diagnostic` | A diagnostic code's severity, meaning, owner and fix, from the catalogue | [F4](f04-diagnostics.md) |
| `lookup_config_key` | A `stainless.yml` key's meaning, owning feature, phase and honoured state | [F2](f02-config-file.md) |
| `schema` | The bundled JSON schema, or one key's subtree | [F2](f02-config-file.md) |
| `migrate_check` | The `stainlex migrate` report, without `--write` | [F46](f46-stainless-migration.md) |
| `diff` | The public-surface diff and breaking changes between two builds | [F41](f41-breaking-change-detection.md) |
| `release_status` | The pending release version and changelog | [F38](f38-versioning-and-release.md) |

- **Write tools.** `build` writes to an explicit `outputPath` only. `init` and `migrate` with `write` are dry-run
  unless the call sets `write: true`. None writes the integrated branch ([P5](../01-principles/principles.md)).
- **Resources.** The principles, the key mapping and the diagnostics catalogue, as read-only MCP resources.
- **Errors.** A pipeline Fatal returns as a tool error carrying the diagnostic code; it never crashes the server.
- **Determinism.** The same inputs give the same tool output ([P3](../01-principles/principles.md)).

**Acceptance** (as written on 2026-12-09; the amended list follows)
1. An MCP client over stdio lists every tool above, and each returns the same result as its CLI command on the
   fixture workspace.
2. `lint` on a config with an unknown key returns `Config/UndocumentedKey` with its location.
3. `build` without `outputPath` is refused; with one, it writes only under that path.
4. `migrate` without `write: true` writes nothing.
5. With networking disabled, every tool succeeds on the fixture workspace.

**Acceptance, amended 2026-12-26**
1. An MCP client over stdio lists the tools of its access level, and a call returns the same result as its CLI command on
   the fixture workspace, with either protocol revision (2025-11-25 and 2026-07-28).
2. Unchanged.
3. `build` is not served at `read`. At `write` it writes only the configured output paths, refuses `integrate`, and
   refuses an output path it does not own.
4. `migrate` at `read` writes nothing and offers no input that would. At `write` it writes nothing unless the call asks.
5. At `read` and `write`, no tool makes a network request, even with every cache empty. A tool that lacks a toolchain
   there fails with a diagnostic; it does not succeed, as the original line asked.

---

**Depends on:** [F4](f04-diagnostics.md), [F9](f09-config-bootstrap.md), [F20](f20-target-contract.md),
[F41](f41-breaking-change-detection.md), [F42](f42-stainlex-cli.md), [F46](f46-stainless-migration.md)
**Applies:** [P3, P5, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
