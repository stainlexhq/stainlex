---
id: F42
title: stainlex CLI
status: built
area: platform
phase: 1
depends_on: [F1, F2, F3, F4, F20]
stainless_keys: []
---

# F42 — `stainlex` CLI

**Area: platform · Phase 1 · Stainless parity: full (local equivalents of every `stl` workflow command)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the **generator's own command-line tool**, the primary way to run stainlex
on a laptop or in CI. Every capability is reachable from it, and it needs no account, no network
service and no API key ([P8](../01-principles/principles.md)). The CI action
([F40](f40-preview-builds-and-ci.md)), the Studio ([F43](f43-studio.md)) and the language server
([F44](f44-language-server.md)) call the same pipeline. It is distinct from the end-user CLI that
stainlex generates for an API ([F30](f30-cli-target.md)).

**Must do**
- **Commands.** Each exists because a feature needs it; there are no others.

| Command | What it does | Feature |
|---|---|---|
| `stainlex init` | Import an existing project, or bootstrap a config from a spec, and write a workspace file | [F9](f09-config-bootstrap.md) |
| `stainlex lint [--watch] [--fix]` | Ingest, transform and normalise; print diagnostics only | [F4](f04-diagnostics.md) |
| `stainlex build [--target <t>...]` | Full pipeline: emit, format, lint, test; write each target to its output path | [F20](f20-target-contract.md)–[F35](f35-tests-and-mock-server.md) |
| `stainlex build --integrate [--target <t>...] [--push] [--resume]` | Also commit to `generated` and run the merge chain onto the integrated branch; `--target` integrates only the named targets (D110); `--push` pushes `generated` fast-forward only; `--resume` continues after the conflict review merges | [F37](f37-custom-code-preservation.md) |
| `stainlex build --integrate --config-branch <B>` | Commit to `codegen/<B>` and run the merge chain onto `integrated/<B>` instead, leaving `generated` and the integrated branch alone; takes neither `--push` nor `--resume` (569-W; stainlex-own, UNCONFIRMED) | [F37](f37-custom-code-preservation.md), [F40](f40-preview-builds-and-ci.md) |
| `stainlex preview [--base <rev>] [--watch]` | Build the base revision and the working tree, then show the diagnostics delta, SDK diff and breaking changes; rebuild on change with `--watch` | [F40](f40-preview-builds-and-ci.md) |
| `stainlex diff <base> [<head>] [--breaking] [--sdk-repo <dir>]` | SDK and public-surface diff between two revisions; `--sdk-repo` names the repository whose baseline tests the compile check uses | [F41](f41-breaking-change-detection.md) |
| `stainlex conformance --target <t>` | Run the conformance suite | [F20](f20-target-contract.md) |
| `stainlex schema` | Print the bundled config JSON schema | [F2](f02-config-file.md) |
| `stainlex spec --transformed` | Print the spec after `openapi.transforms` | [F5](f05-openapi-transforms.md) |
| `stainlex release status` | Next version, changelog preview and maturity-ladder position | [F38](f38-versioning-and-release.md) |
| `stainlex migrate [--check-export [--repo <path>]…] [--write]` | Read a `stainless.yml` and spec; write the migration report; check exported copies are complete | [F46](f46-stainless-migration.md) |
| `stainlex adopt <repo>` | Take over a Stainless-generated repo | [F46](f46-stainless-migration.md) |
| `stainlex workspace init` / `status` | Create or show the workspace file | [F2](f02-config-file.md) |
| `stainlex explain <subject>` | Explain a diagnostic code or a config key | [F4](f04-diagnostics.md), [F2](f02-config-file.md) |
| `stainlex mcp [--cwd <dir>] [--allow <level>] [--toolsets <slugs>]` | Serve these commands to a coding agent as MCP tools over stdio | [F47](f47-stainlex-mcp.md) |
| `stainlex studio [--port <n>]` | Start the self-hosted Studio | [F43](f43-studio.md) |
| `stainlex lsp --stdio` | Start the language server | [F44](f44-language-server.md) |

- **Workspace discovery.** Read `.stainless/workspace.json` (and the legacy `stainless-workspace.json`)
  natively ([P1](../01-principles/principles.md)), discovered by walking up from the current directory.
  Its `openapi_spec`, `stainless_config` and `targets.<lang>.output_path` fields are honoured; `project`
  names a hosted Stainless project and is ignored with a Note. Without a workspace file, fall back to
  `openapi.yml` or `openapi.json` plus `stainlex.yml`, `stainless.yml` or `*.stainless.yml` in the
  current directory ([workspace docs](https://www.stainless.com/docs/reference/workspace/)). The file
  format is owned by [F2](f02-config-file.md).
- **Global flags:** `--spec <path>` (repeatable: several root specs are combined, [F1](f01-openapi-ingestion.md)), `--allow-remote-refs`, `--config <path>`, `--format pretty|json|jsonl|yaml`,
  `--fail-on never|note|warning|error|fatal` (default `error`), `--debug`, `--version`.
- **Exit codes.** `0` success; `1` a diagnostic at or above `--fail-on`, or a failed build, format, lint
  or test step; `2` invalid usage; `3` an internal error (always reported with a stack trace under
  `--debug`).
- **Machine output.** `--format json` prints diagnostics and results in a documented, versioned schema
  that the CI action and the Studio consume.
- **Determinism.** The same inputs and generator version produce byte-identical output, and the CLI
  writes nothing outside the configured output paths and the repo it is integrating
  ([P3](../01-principles/principles.md)).
- **Offline.** No command makes a network request except git operations the user asked for, and the
  registry calls inside the user's own publish workflows. The one exception in stainlex itself is
  `--allow-remote-refs` ([D35](../06-decisions/decision-log-phase-1.md)): with it, a remote `$ref`
  document is fetched over HTTPS only (every redirect hop re-checked), at most 10 MiB, within 30 s
  and 5 redirects, once per run; without it, nothing is fetched and a remote `$ref` is
  `Schema/ExternalReference` ([F1](f01-openapi-ingestion.md)).

**Stainless behaviour honoured** — every `stl` command has a local equivalent or is not applicable
([quickstart CLI](https://www.stainless.com/docs/quickstart-cli/),
[stainless-api-cli](https://github.com/stainless-api/stainless-api-cli)):

| `stl` | Stainlex |
|---|---|
| `init`, `workspace init/status` | `init`, `workspace init/status` |
| `preview` / `dev` (`--watch`) | `preview` (`--watch`) |
| `lint` (`--watch`) | `lint` (`--watch`) |
| `builds create`, `builds compare`, `builds:diagnostics list` | `build`, `diff`, `lint --format json` |
| `projects:configs guess` | `init`; LLM drafting is [D13](../06-decisions/decision-log.md) |
| `projects:branches *` | Ordinary git branches of the config ([F40](f40-preview-builds-and-ci.md)) |
| `auth`, `orgs`, `projects`, `user`, `builds:target-outputs`, `mcp` | Not applicable: no hosted service |
| `skills` | Out of scope |

References: [platform workflow](../03-stainless-reference/platform-workflow.md).

**Out of scope**
- Publishing from a laptop. Publishing runs in CI ([F39](f39-publishing.md)).
- A TUI. Stainless's `stl preview` opened one; `stainlex preview` prints a report and links to the Studio for interactive browsing.

**Evidence**
- https://www.stainless.com/docs/quickstart-cli/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/workspace/, retrieved 2026-10-28.
- https://github.com/stainless-api/stainless-api-cli, retrieved 2026-10-28.
- Notes: [raw 06 §17](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §2](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. In a directory containing only `openapi.yml` and an unchanged `stainless.yml`, `stainlex build` with
   networking disabled produces every target that has shipped. In phase 1 that is TypeScript only.
   *Amended 2026-11-10 (task 503): there is no default output path (D36), so the directory also names an
   `output_path` for each target, in a workspace file; a target without one is refused with
   `missingOutputPath` and exit `2`. See the note at the end of this page.*
2. A workspace file with `project: acme` and per-target `output_path`s builds into those paths and prints one Note about `project`.
3. `stainlex lint --fail-on warning` exits `1` when a Warning is present and `0` with `--fail-on error`.
4. `stainlex build` run twice produces byte-identical output trees.
5. `stainlex lint --format json` output validates against the published result schema.

**Status** (M0 2026-10-29, M1a 2026-11-01, then `in-progress`; `built` since M5c task 502, 2026-11-11, see the last note on this page; the bullets below read as of M1a to M3). Rulings G*n* are in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`, R*n* in
`.superpowers/sdd/m0-foundations-plan-v1/progress.md`.
- **Built:** `build` and `lint`; in M5c also `lint --fix` and `--watch --format jsonl`; in M1a also `schema [--result]`, `spec --transformed`, `workspace init|status` and `lint --watch` (below). Every other command in the table prints "lands in phase N" and exits `2`. Flags: `--spec` (repeatable), `--allow-remote-refs`, `--config`, `--format pretty|json`, `--fail-on`, `--verbose`,
  `--debug`, `--version`. `--verbose` turns each discovery step and the resolved editions into Notes.
  `yaml` is refused as invalid usage, and `jsonl` outside `lint --watch`.
- **`workspace init [--spec <p>] [--config <p>] [--output-path <target>=<dir>]…`** writes
  `.stainless/workspace.json` in the current directory, every path relative to that file and
  POSIX-separated (G31), keys in S14's order, two-space JSON with a final LF. The spec and config
  default to F2's fallback files; with no fallback spec there is no `openapi_spec`, and with no
  config it refuses `configFileNotFound`. A named `--spec` or `--config` that does not exist is
  `specFileNotFound` or `configFileNotFound` (M68). Without `--output-path` there is no `targets`
  (D36). It never overwrites: any of the three workspace file names already in the directory is
  `workspaceFileExists` (exit `2`), checked first, the file left byte for byte as it was. The write
  is atomic where the file system has hard links: a temporary file beside it, hard-linked to its
  name, so a file that appears meanwhile is refused too. Without hard links (FAT, exFAT, some
  network or bind mounts) it is an exclusive direct write: never an overwrite, but not atomic.
  Nothing is left behind on failure. A refusal by the operating system (no permission, a read-only
  file system) is `workspaceFileWriteFailed` (exit `2`). More
  than one `--spec` is `tooManyWorkspaceSpecs` (exit `2`), since `openapi_spec` names one spec.
  Output paths pass the `outputPathOverlap` guard before anything is written. A malformed or
  repeated `--output-path` is invalid usage.
- **`workspace status`** prints the workspace discovery finds: workspace file, config, specs,
  targets and `generator_version`, every path relative to the workspace root, and discovery's
  findings about it (`Migration/LeftoverStainlessFile`, `Migration/HostedServiceKey`, a misplaced
  `generator_version`), on stderr under `pretty` (M66). No config is loaded, so
  `diagnostics.ignored` does not apply, and the findings do not change the exit code. Under
  `--format json` it is a document of its own, not the run result: `workspaceFile`, `config`,
  `specs`, `targets` (`{ target, outputPath }`), `generatorVersion`, `diagnostics` (F4's shape),
  schema `apps/cli/src/schemas/workspace-status.schema.ts`, unversioned and unpublished for now.
  `workspace init` prints the same for the file it wrote, with no diagnostics.
- **`lint --watch`** lints, then lints again 200 ms after the last change (trailing). Before the
  first run it watches the named and fallback config and spec files and every workspace file
  discovery looks for (names, never a whole directory); after
  each run, the workspace file, the config and every local spec file the run read or tried to read,
  a missing or broken `$ref` target included. A run that stopped before reading every input keeps
  the files watched before. Each run is a whole `lint`, with no stage cache and remote refs fetched
  again. Every run is printed; a failing run, a thrown fault or a watch that fails is printed and
  watching goes on, except that a first watch that cannot be opened at all ends the command (exit
  `3`). SIGINT ends it with exit `130`. `--watch --format jsonl` (M5c task 501, 2026-11-10) prints each
  run as one compact result object (result schema v2, the `--format json` document) on one line of
  stdout, one write per line; a fault still goes to stderr, so stdout stays parseable line by line.
  `--watch --format json` stays invalid usage and its message names `jsonl`; `jsonl` on any command
  but `lint --watch` is invalid usage too. Stainless's own `lint --watch` output format is
  UNCONFIRMED in `wiki/03-stainless-reference/` (it records only that `--watch` exists), so this
  stream is stainlex's own design.
- **`build --skip-tests`** (2026-11-05, M1b; a status note, since the command table above is the
  spec's original text, which does not list the flag). Skips each target's test step after
  generation: Jest and the mock server are not started. The lint step, the `tsc` type-check, still
  runs, and a failed type-check still fails the build. Each target built raises one
  `Build/TestsSkipped` Note naming it ([F4](f04-diagnostics.md), stainlex-only). Default off; only
  `build` has the flag, and `lint` and the other commands are unaffected. Stainless has no such
  flag.
- **`build --skip-unsupported`** (2026-12-23, M18 task 1313; design v1 §4, H-5 (d) to H-8 (a); D148). Off by
  default. It leaves out of a target's SDK each method or model the target cannot write yet, as a config `skip`
  would, with one `Unsupported/Skipped` Warning each. Members that name a skipped model, and the methods of an
  unwritable pagination scheme, are left out too. A client-level shape still blocks. The summary adds "python:
  written without 6 methods (see the Warnings)."; the run exits `0`, or `1` under `--fail-on warning`. `preview`
  takes the same flag. Stainless has no such flag.
- **Signals.** SIGINT exits `130` and SIGTERM `143`, the POSIX `128 + n` convention, after every child
  process stainlex started has been stopped (G39). Exit codes `0`–`3` describe a normal run.
- **Acceptance 1** cannot pass in phase 1: it needs a default output path, and none is invented.
  Without a workspace file naming `output_path`, `build` stops with `missingOutputPath` (exit `2`)
  and an actionable message (G35, [D36](../06-decisions/decision-log-phase-1.md)). So F42 stays
  `in-progress` then, with the commands still to land in later phases; `built` since task 502.
- **Acceptances 2–5 pass** as tests named `f42-acceptance-N`. 2 and 4 are in the M1a end-to-end test
  (`test/e2e/m1a-pipeline.e2e.spec.ts`): a workspace file with `project: acme` gives one
  `Migration/HostedServiceKey` Note and writes to its `output_path`, and two builds of the same
  inputs write byte-identical trees.
- **`--fail-on` and `build`.** A build that stops before the SDK model (an invalid config or spec,
  nothing written) fails whatever `--fail-on` says. `lint` follows `--fail-on` alone (G45).
- **`--format json`** prints one JSON document on stdout, two-space indented with a final LF, keys in
  this order. It is the **result schema v1**: `stainlex schema --result` prints it as a JSON schema
  (`apps/cli/src/schemas/cli-result.schema.ts`), and every result validates against it
  (acceptance 5). The version is `cliResultSchemaVersion`, bumped only on a breaking change: a key
  removed, renamed or retyped, or a value an earlier consumer could not accept. Two runs on the same
  inputs print the same bytes ([F4](f04-diagnostics.md) acceptance 4).

| Key | Holds |
|---|---|
| `schemaVersion` | `1`, the result schema's version |
| `isFailing` | `true` exactly when the run's own exit code is `1`: a diagnostic at or above `--fail-on`, a Fatal, or a failed step. A deliberate failure that exits `2` (for example `missingOutputPath`) is `false`, with the failure in `error`. A signal that interrupts the run after the result is printed exits `130` or `143` and does not change the printed value |
| `diagnostics` | [F4](f04-diagnostics.md)'s diagnostic objects: `code`, `severity`, `message`, `location`, `target`, `fix`. `location` is `{ spec, config }`, each `null` or `{ file, line, column }` plus `jsonPointer` (spec) or `keyPath` (config) |
| `writtenTargets` | one `{ target, outputPath, fileCount, committedBranch }` per target written; `committedBranch` is the branch `build --integrate` committed it onto (`generated`, or `codegen/<B>` under `--config-branch`), else `null` (schema v5) |
| `failedTargets` | the names of targets not written: each has a shape it cannot write yet (`Unsupported/NotYetWritten`, [F4](f04-diagnostics.md)) or a failed lint or test step |
| `skipped` | one `{ target, member, kind }` per method or model `build --skip-unsupported` left out of a written target, `kind` being `method` or `model`; `[]` when none (schema v7, M18 task 1313) |
| `applied` | one `{ code, description }` per patch `lint --fix` applied to the config before the run's lint, in the order applied, `description` being the patch's operations in words (``added `readme: {}` ``); `[]` for every other run (M18 task 1365) |
| `error` | `{ code, message, exitCode }` for the deliberate failure that ended the run, or `null` |

- **Paths are relative to the workspace root** (the workspace file's project directory, or the
  current directory when there is none), POSIX-separated: every location `file`, every
  `outputPath`, and the paths in a diagnostic's `message` and `fix` and in the message of the
  deliberate failure in `error`. In text, only paths the run knows are rewritten: the diagnostic's own
  location files, the paths the failure reports, and the workspace file, config, specs and output
  paths, each with whatever lies below it, in POSIX or native Windows spelling. The root standing
  alone is written `./`. A match never starts inside a word, path, URL or JSON pointer, so an
  endpoint or pointer that contains the root is left alone. An unknown file below the root, or a
  directory outside it that nothing reports, stays absolute. Text that is literally the absolute
  root, standing alone, is rewritten whatever it means: with a short root such as `/app` or `/api`,
  an endpoint `get /api` or a quoted endpoint key `"/app"` becomes `./`. A filesystem root (`/`,
  `C:/`) is never rewritten standing alone. A remote document's URL stays
  a URL. Before discovery has found the root (a workspace file that cannot be read, a missing config
  or an overlapping output path, for example) paths are relative to the current directory.
- **`stainlex schema`** prints the bundled `stainless.yml` JSON schema ([F2](f02-config-file.md)), and
  **`stainlex schema --result`** the result schema v1, both as two-space JSON with a final LF.
- **`stainlex spec --transformed`** runs discovery, the config stages and the spec load, then prints the
  spec after `openapi.transforms` ([F5](f05-openapi-transforms.md)), before validation and
  normalisation, in source key order: YAML under `--format pretty` (no anchors, no folded lines),
  JSON under `--format json`. Diagnostics go to stderr, as lines under `pretty` and as F4's JSON array
  under `json`. The exit follows `--fail-on`; an invalid config or spec, a pinned-version mismatch or
  a Fatal prints no document and exits `1` whatever `--fail-on` says. `spec` without `--transformed`
  is invalid usage (exit `2`). A deliberate failure (no config, no spec) is printed on stderr and
  exits with its own code.
- **Codes `error` can hold:** `configFileNotFound` (`2`), `configFileMoved` (`2`), `revisionConfigNotFound` (`2`),
  `specFileNotFound` (`2`), `missingOutputPath` (`2`), `outputPathOverlap` (`2`), `outputPathNotOwned` (`2`),
  `missingPackageName` (`1`), `unwritableSdkModel` (`1`, an internal guard since M1a: an unwritable
  shape is the diagnostic `Unsupported/NotYetWritten`),
  `outputWriteFailed` (`1`), `mockServerStart` (`1`), `checkCommandUnavailable` (`1`, since M2a: a
  toolchain such as `tsc` or Jest missing from stainlex's installation, ruling F-1). An unreadable config is
  `configFileNotFound`; an unreadable or unparsable workspace file or config is the Fatal
  `UserGeneratedFatalError`, and an unreadable spec is the Fatal `OpenAPISpecFatalError`. A Fatal is a
  diagnostic, not an `error`. Invalid usage,
  `commandNotYetAvailable` and internal faults print no JSON document, only a message on stderr.
- **M0 contract: build into a directory you do not work in.** `stainlex build` replaces everything at
  a target's `output_path`, so it refuses (`outputPathNotOwned`, exit `2`) an `output_path` holding
  `.git` or anything the build does not write. That includes what working in the SDK leaves there:
  `node_modules/`, lockfiles, `dist/`, and the `.prism.log` that `scripts/test` writes. It also refuses
  (`outputPathOverlap`, exit `2`, `lint` too) an `output_path` that is or contains the workspace
  file's directory, the config, a spec, the current or home directory, or a filesystem root. Adopting
  an existing SDK repository is [F37](f37-custom-code-preservation.md). This contract may be relaxed,
  for example by tolerating a known list of tool output; that decision is pending.

**Status note, 2026-11-07 (M2b task 83, MB-14).** The **Built** list above gains `conformance`, which no
longer answers "lands in phase N".
- **`stainlex conformance --target <t> [--scenario <pattern>]...`** runs the [F20](f20-target-contract.md)
  scenarios against a target's conformance driver. `--scenario` is repeatable; each pattern is matched
  against `<row>/<id>` and `<id>`, and `*` matches any run of characters except `/`.
- **Row audit.** A run with no `--scenario` audits every contract row except `harness`: each with no
  passing scenario is listed in `uncoveredRows` and fails the run; an excepted row does too when nothing passed.
- **Exit codes.** `0` everything passed; `1` a failed scenario or an uncovered row; `2` an unknown target
  (`conformanceDriverMissing`), an invalid scenario (`scenarioInvalid`), a pattern matching nothing
  (`scenarioPatternUnmatched`) or a Python or Go run under `--offline` outside a source checkout whose
  environment or modules are not cached (`conformanceSeedMissing`, M18 task 1355); `3` internal. As for the other commands, a failure that exits `2` prints
  no JSON document, only a message on stderr.
- **Output.** `pretty` prints one `PASS` or `FAIL <row>/<id>` line per scenario, each failure indented
  below it, one `UNCOVERED <row>` line per uncovered row, then `N passed, M failed; rows covered k/13`.
  `--format json` prints `{ schemaVersion, target, runtime, results, uncoveredRows, isFailing }`;
  `runtime` is `null` until `--runtime` lands (M2b task 84, UNCONFIRMED shape).
- **`stainlex schema --result`** now prints `resultSchema` (`apps/cli/src/schemas/result.schema.ts`): an
  `anyOf` of the build and lint result schema (`cli-result.schema.ts`) and the conformance result schema
  (`conformance-result.schema.ts`), each without its own `$schema` and `title`. Every build and lint
  result that validated before still validates, so the result schema stays at version `1`. The form is
  UNCONFIRMED: the plan says only that the conformance schema is registered for `schema --result`.

**Note, 2026-11-10 (M3 task 231, D86).** Each diagnostic in a `--format json` result gains a seventh key,
`patch`, after `fix`: `null`, or [F4](f04-diagnostics.md)'s machine-applicable patch
`{ operations: [{ kind, keyPath, value }] }`. The key is always printed, but the result schema lists it as
optional, so a v1 result printed before it existed still validates and the schema stays at version `1`.
The diagnostic keys row in the table above is read with this key added. Stainlex-only (Beyond Stainless).

**Note, 2026-11-10 (M3 task 231 fix round, ruling OM-5): result schema v2.** The note above is
superseded on two points. A v1 consumer validates against a closed diagnostic schema, so any new key
is a value it could not accept: `cliResultSchemaVersion` is now `2` and every result (build, lint,
conformance) prints `schemaVersion: 2`. And `patch` is printed only when the diagnostic has one; a
diagnostic without a patch prints the same six keys as before. No consumer of v1 existed before the
first release.

**Note, 2026-11-11 (M6 task 543): result schema v3.** Each diagnostic's `location` gains a required
`surface` key (`{ target, symbol }`, or `null` when the diagnostic is not about the public surface),
so a break can be acknowledged by its surface symbol ([F41](f41-breaking-change-detection.md)
acceptance 5). Following the rule of the v2 note (a closed schema cannot accept a new key, and keys
are `null`, never optional), `cliResultSchemaVersion` is now `3` and every result prints
`schemaVersion: 3`.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F2](f02-config-file.md), [F3](f03-editions.md),
[F4](f04-diagnostics.md), [F20](f20-target-contract.md)
**Applies:** [P1, P3, P6, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status stays `in-progress`.** Acceptance 2 to 5 pass (`f42-acceptance-2` to `-5`, `cli-program.acceptance.spec.ts` and the M1a end-to-end test; result schema v2 per OM-5). Acceptance 1 is re-owned to phase 2 (D86) and listed in the front-matter `open_in_later_phase` with `lint --watch --format jsonl` (OD-76); the commands that land in later phases do not hold F42 (ruling M74).

**Note, 2026-11-10 (M5 task 503, ON-15, M5 design decision 9): F42 acceptance 1 keeps D36.** No default
output path is invented: a target without `output_path` is refused with `missingOutputPath` and exit `2`
([D36](../06-decisions/decision-log-phase-1.md), [open questions](../06-decisions/open-questions.md)).
Acceptance 1 is amended as above and is no longer open, so it leaves `open_in_later_phase`. `lint --fix` (Task 502, M5c) remains open, so F42
stays `in-progress` until it lands. It landed in Task 502, below.

**Note, 2026-11-11 (M5c task 502): `lint --fix`, and F42 is `built`.** `stainlex lint --fix` lints, applies
every machine-applicable patch ([F4](f04-diagnostics.md) acceptance 6) to the config file each
diagnostic was raised on, and lints again; it prints and exits by the re-lint, so a fixed finding is
not reported and what remains is. It reuses F4's patches and the config package's patch service; it is
stainlex-only, since Stainless's `stl lint` has no fix flag (UNCONFIRMED in `wiki/03-stainless-reference/`).
- **Config only, enforced.** It never edits a spec file (F4, OM-4). A patch exists only on a diagnostic
  with a config location, and `--fix` also refuses to write any file that is not the run's discovered
  config: `LintFixTargetNotConfigException` (an internal fault, exit `3`), with nothing written. A file
  is written only when its text changed, so `--fix` on a clean config writes nothing, and running it
  twice changes nothing more than once (every operation is idempotent). A diagnostic with no patch is
  untouched, in the file and in the report.
- **Atomic write, line endings, formatting.** The write goes to a temporary file in the config's
  directory, with the config's mode, and is renamed over it, so a kill never leaves a truncated
  config; on failure the temporary file is removed. A config that read or write cannot reach is
  `LintFixConfigIoException` (code `lintFixConfigIo`, exit `1`). LF and CRLF are both kept: a file with
  any CRLF is written back all CRLF. Limitations: the YAML printer still normalises some formatting
  where it edits (a multi-line flow mapping is joined onto one line, a flow sequence gains inner
  spaces, some blank lines between sections go; see F4 "Applying"), and a byte order mark is not
  specially handled (UNCONFIRMED: untested).
- **With `--watch`.** Every run is a fixing run: lint, fix, re-lint, and the re-lint is the run's
  one outcome. The write is a change to a watched file, so the watch runs once more; that run has
  nothing to fix, writes nothing, and the watch settles. The watch is bounded: if the config changes on
  `lintFixMaxConsecutiveFixes` (3) runs in a row, the next run writes nothing and reports
  `LintFixNotConvergingException` as a fault (an internal fault: every shipped patch is idempotent),
  and the next change fixes again.
- **With `--format jsonl`.** Unchanged: each run is one result line (result schema v2) holding the
  re-lint. No field says what was fixed; the config file is the record.
- **With `--format json` and `--fail-on`.** As for `lint`: `--format json` prints the re-lint's
  document, and the exit code follows `--fail-on` over the re-lint. `--watch --format json` stays
  invalid usage.
- Tests: `lint-fix.service.spec.ts` (a fixable diagnostic is fixed and not re-reported, an unfixable
  one and the spec file are untouched, several patches keep comments, a second run changes nothing),
  `lint-watch.service.spec.ts` (`--watch --fix`) and `cli-program.workspace.spec.ts` (the flags).

Every acceptance criterion passes (acceptance 1 as amended by Task 503) and no `open_in_later_phase`
entry is left, so F42 is `built`; the commands that land in later phases do not hold it (ruling M74).

**Note, 2026-11-11 (M6 task 557): `build --integrate [--push] [--resume]`.** The flags are on the existing `build` command ([F37](f37-custom-code-preservation.md) has the behaviour). Result schema v3 is unchanged: `--integrate` adds no key. `--push` and `--resume` without `--integrate`, and `--resume` at all until the conflict pull request lands, are usage errors (exit `2`), as is an output path that is not a clone of its `production_repo` (`integrateRepoInvalid`). These rules are stainlex's own, UNCONFIRMED.

**Note, 2026-11-12 (M6 task 557, fix round): `--integrate` needs `production_repo` on every enabled target.** Every enabled target that has a writer must set `targets.<target>.production_repo` (`org/repo[#branch]`) and have an `output_path` that is a clone of it; one that does not stops the whole run before anything is built, with `integrateRepoInvalid` (exit `2`). Stainlex's own rule, UNCONFIRMED. A written target is printed as committed to the clone's `generated` branch, with the working tree untouched.

**Note, 2026-11-12 (M6 task 544, close task 548): the `diff` row is built.** `stainlex diff <base> [<head>]` builds the base and head revisions into scratch directories (never an output path; `head` defaults to the working tree), reads both surfaces from emitted code, and prints the classified surface changes and the SDK-model diff in result schema v3. `--breaking` adds `Breaking/*` diagnostics and the baseline compile check, using the base build's own tests or, with `--sdk-repo <dir>`, that repository's baseline; an acknowledged break is listed with its reason and does not fail the run ([F41](f41-breaking-change-detection.md)). `diff` is no longer a later-phase stub. Running it in CI is the F40 action (M6b), per ON-38.

**Note, 2026-11-13 (M5 task 401): result schema v4, and the conformance outcomes.** Each conformance result's
boolean `isPassed` is replaced by `outcome`, which is one of `pass`, `fail`, `divergence`, `notApplicable` and
`notWritten` ([F20](f20-target-contract.md)). The document also gains `exceptedRows` after `uncoveredRows`.
- **Version 4.** A renamed and retyped key is a break under the rule of the v2 and v3 notes, so
  `cliResultSchemaVersion` is now `4` and every result prints `schemaVersion: 4`.
- **Pretty output.** Each scenario line starts with `PASS`, `FAIL`, `DIVERGENCE`, `NOT-APPLICABLE` or `NOT-WRITTEN`.
  `DIVERGENCE`, `NOT-APPLICABLE` and `NOT-WRITTEN` are UNCONFIRMED, as is the `EXCEPTED` row word below.
  - One `EXCEPTED <row>` line follows the `UNCOVERED` lines for each excepted row.
  - The summary counts a divergence as passed. It adds `, E excepted` after `M failed` only when some result is
    excepted, so a TypeScript run prints exactly what it printed before.
- **Exit code.** It is `1` on any `fail` or uncovered row. An excepted row does not fail the run.

**Note, 2026-11-13 (M7 task 617): `adopt <repo>`.** `adopt` is built as far as step 0: it takes one `<repo>` (a clone or a `git clone --mirror`, resolved against where stainlex was run), prints the layout variant and exits `0`, or exits `1` on an `Adoption/ForeignGenerator` or `Adoption/NotStainlessLayout` Fatal or a path that is not a git repository. `--format json` exits `2` until the adoption report exists. Details in [F46](f46-stainless-migration.md).

**Note, 2026-11-13 (M7 task 615): `migrate --check-export`.** `migrate` gains `--check-export` and the flags that say what it checks: `--repo <path>` (repeatable), `--config-repo <path>`, `--transformed-spec <path>` and `--build-record <path>`. Each of the four is a usage error (exit `2`) without `--check-export`, so none is silently ignored (P1). The export check's findings are ordinary diagnostics in the report's `findings`, and its manual items are lines in `nextSteps`, so the migrate JSON document keeps its shape and the result schema stays at version `4`. The exit code is `1` on an unsuppressed Error or Fatal, as for every `migrate` run, which includes the `Adoption/GeneratedNotIntegrated` Fatal. Details and the UNCONFIRMED choices are in [F46](f46-stainless-migration.md).

**Note, 2026-11-13 (M7 task 618): `adopt --frozen-at`.** `adopt` requires `--frozen-at <ISO 8601 time>`; a missing or unparseable value is a usage error (exit `2`, `stainlex.adoptFrozenAt`). A dirty working tree, or an integrated branch that lost commits its remote-tracking copy has, is `AdoptionRepositoryUnsafeException` (`adoptionRepositoryUnsafe`, exit `2`) naming the branch. `Adoption/StainlessBotActive` (Error) and `Adoption/GeneratedNotIntegrated` (Fatal) exit `1`. The App write-access check prints as a manual line. Details in [F46](f46-stainless-migration.md).

**Note, 2026-11-14 (M7 task 619): `adopt --spec --config`, `--config-repo`, `--transformed-spec`.** `adopt` reads its candidate inputs from the global `--spec` and `--config`, given together (one without the other is a usage error, exit `2`, `stainlex.adoptCandidate`), and adds `--config-repo <path>` and `--transformed-spec <path>` for rungs 4 and 5 of the input-pinning ladder; either naming a path that does not exist is a usage error naming it (exit `2`, `stainlex.adoptInputPath`). It prints one `Inputs, rung N:` line per rung. Unpinned inputs raise `Adoption/InputsUnpinned` (Error) and a hash or count disagreement `Adoption/InputHashMismatch` (Error), so a run with no `--spec` and `--config` now exits `1`, unless a reasoned `diagnostics.ignored` entry in the candidate config suppresses `Adoption/InputsUnpinned`. Details in [F46](f46-stainless-migration.md).

**Note, 2026-11-14 (M7 task 620): `adopt`'s scratch clone.** `adopt` makes its scratch clone at `.stainlex/adopt/<repo-name>/` under where stainlex was run and writes T1 there, printing a `Regeneration:` line; the repository itself is never written. An existing scratch clone, or running from inside the repository being adopted or the `--config-repo` repository, is `AdoptionWorkspaceUnavailableException` (`adoptionWorkspaceUnavailable`, exit `2`). Delete the scratch clone to roll a run back before `--push`. Details in [F46](f46-stainless-migration.md).

**Note, 2026-12-04 (M7 task 628-W): `adopt`'s report, `--bot-identity`, `--push`, `--resume`, `--rollback`.** This supersedes the task 617 note's `--format json` exit `2`. `adopt` prints the adoption report: Markdown under `--format pretty`, and under `--format json` the report with `schemaVersion` (`stainlex schema --result` publishes its schema). `--bot-identity '<name> <email>'` commits the adoption and verifies it (an invalid value is a usage error, exit `2`, `stainlex.adoptUsage`); `--push` (which needs `--bot-identity`, else exit `2`) pushes it and opens the adoption PR; `--resume` and `--rollback` (not together, exit `2`) act on the adoption recorded in the scratch clone and need no `--frozen-at`. A failure of the push is printed after the report and exits with its own code. Details in [F46](f46-stainless-migration.md).

**Note, 2026-12-05 (M7 task 628-W, fix round 1): result schema v6.** The `adopt` document gains `push` (`remoteUrl`, `pushedBranches`, `pullRequest: { id, url }` or `null`) and `rollback` (`generatedRevert`, `integratedRevert`, `closedPullRequest`, `revertPullRequest`), each `null` when that step did not run. The closed v5 adopt schema refuses the new keys, so under the rule of the v2 to v5 notes `cliResultSchemaVersion` is now `6` and every result prints `schemaVersion: 6`. `--resume` and `--rollback` now refuse every flag only a fresh adoption reads (`--frozen-at`, `--bot-identity`, `--config-repo`, `--transformed-spec`, `--spec`, `--config`), and `--rollback` refuses `--push`, each a usage error (exit `2`, `stainlex.adoptUsage`) naming the flag (P1). `Push: stopped` now prints the failure's message after its code.

**Note, 2026-11-14 (M6b task 577): `release status`.** `stainlex release status` replaces the `release` stub. Offline, from the local repository, it prints the root package's manifest version, the next version, the changelog section the next release would add, and the maturity-ladder rung with the counts behind it; the findings behind the rung go to stderr. It lints the config and spec to get them, so a missing config or spec fails as `lint` does. The commits run from the tag of the manifest's version (`v` per `include-v-in-tag`) to `HEAD` (UNCONFIRMED choice), and the compare link's address is the `origin` remote's (a repository with none is `releaseRepositoryUrl`, exit `2`; a tag the clone lacks surfaces as the repo package's revision-not-found error). With no manifest the next version is `0.1.0-alpha.1` and the preview is its heading alone. It honours the global `--fail-on` as `lint` does: a finding at or above the threshold exits `1` after the output is printed (default `error`). `--format json` prints a document of its own, registered in `schema --result` without a `schemaVersion` bump. Details in [F38](f38-versioning-and-release.md).

**Note, 2026-11-15 (M6b task 595): `preview`.** `stainlex preview [--base <rev>] [--watch]` replaces the `preview` stub. Offline, it runs `diff --breaking` of the base against the working tree (the same pipeline, so F41's result is that command's) and the diagnostics delta of the two builds (the findings the change introduced and fixed, matched as the action's `preview` mode does). With no `--base` the base is the merge base of `HEAD` and the release branch: `targets.<target>.publish.release.branch` from the config if set (the first of `typescript`, `python` that sets it), else `origin/HEAD` (stainlex's own order, UNCONFIRMED). A branch that is missing or shares no history with `HEAD` is a typed refusal (`previewBaseNotFound`, exit `2`) that names `--base`, and no other base is tried. It honours the global `--fail-on`: it exits `1` when the diff fails or a finding the change introduced is at or above the threshold (F40 acceptance 3). `--format json` prints a document of its own (`schemaVersion`, `isFailing`, `base`, `diagnostics: {introduced, fixed}`, `breaking`: F41's document), registered in `schema --result` without a `schemaVersion` bump. `--watch` previews again after every settled change to the config and spec files (the candidates `lint --watch` starts from, not `$ref`ed files or custom code; `--fail-on` does not change its exit code, which is `130` or `143` as for `lint --watch`), through the same watch loop as `lint --watch`; it prints `--format jsonl`, one line per run, and `--format json` is a usage error as for `lint --watch`.

**Note, 2026-11-28 (M6 task 598): the M6 command rows, and acceptance 1 under D36.** The commands M6 built are in the table above as the built CLI prints them (`--help`), and each has its note on this page:
- **`diff`** (task 544, `diff <base> [<head>] [--breaking] [--sdk-repo <dir>]`; the note of 2026-11-12) classifies the surface change between two revisions; `--breaking` adds the `Breaking/*` diagnostics and the baseline compile check ([F41](f41-breaking-change-detection.md)).
- **`preview`** (task 595, `preview [--base <rev>] [--watch]`, merged `d7425959`; the note of 2026-11-15) runs `diff --breaking` against the base and the diagnostics delta. The base defaults to the merge base of `HEAD` and the release branch, else `origin/HEAD`.
- **`release status`** (task 577, merged `82759b37`; the note of 2026-11-14) prints the next version, the changelog preview and the maturity-ladder rung. It takes no flag and is the only `release` subcommand; publishing runs in CI ([F39](f39-publishing.md)).
- **`build --integrate`** gained `--push` and `--resume` during M6b. On a laptop it uses the local review host; only the action opens a conflict pull request on a forge ([F37](f37-custom-code-preservation.md), note of 2026-11-28).

Acceptance 1 is **already amended** to keep D36: the note of 2026-11-10 (task 503, ON-15) says no default output path is invented, and a target without an `output_path` is refused with `missingOutputPath` and exit `2`. M6 design decision 11 (the section 4 row "F42-1 against D36", settled "keep D36") is met by that amendment, and M6 adds no second one. F42 stays `built`.

**Note, 2026-11-28 (M6 follow-up 569-W): result schema v5.** Each written target gains `committedBranch`: the branch `build --integrate` committed it onto, `generated` or `codegen/<B>` under `--config-branch`, and `null` for a target written to its output path. The closed v4 written-target schema refuses the new key, so under the rule of the v2 to v4 notes `cliResultSchemaVersion` is now `5` and every result prints `schemaVersion: 5`. The pretty report names the same branch. The `--config-branch` row above is stainlex-own and UNCONFIRMED (names-to-confirm-v1).

**Note, 2026-12-06 (M7, [D110](../06-decisions/decision-log-phase-2.md)): `build --target`.** `build` gains `--target <target>`, repeatable as `--spec` is (`--target python --target typescript`; a comma is part of the name). It is honoured with or without `--integrate`: a plain build writes only the named targets (plain `build` honouring `--target` is the implementer's call, D110), and `build --integrate` builds, commits and integrates only them, so only their output paths need to be clones of their `production_repo`. With no `--target`, the rule of the 2026-11-12 note stands: every enabled target needs a mapped clone. A name the config's `targets` does not list or lists with `skip: true` (the user's decision), or that stainlex has no writer for (the implementer's call, D110), is refused with `targetSelectionInvalid` (exit `2`), naming the target and listing the ones `--target` can name, before anything is built. `--target node` is refused with the reason that `targets.node` is built as the typescript target and the hint to pass `--target typescript`; there is no alias. The SDK model is still built from every enabled target, so a selected target's files are what a build of every target writes for it. `lint` takes no `--target`. The result document echoes no options, so the schema and `cliResultSchemaVersion` are unchanged. Stainlex's own rule, UNCONFIRMED.

**Note, 2026-12-08 (M7 close, after task 520-G): an enabled `go` target needs an output path.** With the Go writer shipped, `build` selects an enabled `targets.go` like any shipped target, so a workspace file with no `targets.go.output_path` stops the whole build with `missingOutputPath` (exit `2`) before anything is written (`TargetBuildService.selectTargets`, `packages/core/src/services/target-build.service.ts`). This is D36's rule, unchanged; what is new is that it now reaches a config that enables Go. F42 stays `built`.

**Note, 2026-12-26 (M11 task 855): `mcp` and `explain` are built.** This replaces the planning note of 2026-12-09. `stainlex mcp [--cwd <dir>] [--allow <level>] [--toolsets <slugs>]` serves this page's commands to a coding agent as MCP tools over stdio ([F47](f47-stainlex-mcp.md), [reference](../../docs/cli/commands/mcp.md)). It takes no other global flag (exit `2`), exits `0` when the client closes stdin, and prints no `--format json` document of its own. `stainlex explain <subject>` prints what a diagnostic code or a config key means; its document (`schemaVersion`, `subject`, `kind`, `diagnostic`, `configKey`) is one of those `stainlex schema --result` describes, and an unknown subject exits `2` (`explainSubjectNotFound`). The `stl` table still maps `stl mcp` to "not applicable": that command started the hosted platform's server, and stainlex's own server replaces its use, not its tools.

**Note, 2026-12-14 (release 0.1, task 1156): release 0.1 is built, pending R8.** The CLI is packed as the one bundled `@stainlex/cli` npm package (R-1) by `pnpm pack:cli`, which runs the tarball checks, and `release-tarball.e2e.spec.ts` installs that tarball offline and runs it on Windows. The package gains `stainlex monitor setup` (R-2). Nothing is published yet: the npm publish, at `0.1.0` (R-3), is the maintainer's R8 launch in the [release 0.1 plan](../07-implementation/release-0.1/release-0.1-plan-v1.md). F42 stays `built`.

**Note, 2026-12-14 (release 0.1, CLI fixes): `workspace status` is published, and four usage fixes.** This supersedes the `workspace status` row's "unversioned and unpublished for now". (1) `stainlex schema --result` now lists `workspaceStatusSchema` in its `anyOf`, and the document `workspace status --format json` and `workspace init --format json` print gains `schemaVersion` (`cliResultSchemaVersion`) as its first key, as every published result carries it. A newly published document, not a changed one, so the result schema stays at version `6`. (2) A `monitor run`, `daemon`, `init` or `bundle` whose `--dir` is missing or is a file is a usage error, `checkDirectoryMissing` (exit `2`), naming the directory; it was an internal error (exit `3`), and the daemon now refuses before its first pass instead of failing every pass. (3) `monitor init` with neither `--target` nor `--ci` prints commander's own `error: required option '--target <target>' not specified` (exit `2`), and its help marks `--target` `(required)`; it stays a hand check, as `adopt --frozen-at` does, so the hidden `--ci` alias keeps working. (4) `monitor import runscope` with no export file and no `--bucket` is a usage error (`stainlex.importInput`, exit `2`) raised before anything is written; it exited `0` and wrote an empty import. (5) A stdout reader that closes early (`stainlex --help | head -1`) is ignored quietly, never an `EPIPE` stack trace, and the run keeps its own exit code (`0`, or `1` or `2` on a failure, so `set -o pipefail` still sees it). `monitor bundle --target` and `conformance --target` are marked `(required)` in their help too. Stainlex's own rules, UNCONFIRMED.

**Note, 2026-12-18 (F49, [D158](../06-decisions/decision-log-phase-3-f49.md), [D161](../06-decisions/decision-log-phase-3-f49.md)): the `postman` group.** `stainlex postman` has three commands, `setup`, `generate` and `push`, built and specified on [F49](f49-postman-collection.md). `generate` stays offline. `postman push` is an exception to the Offline rule above (D158): an opt-in call, with the user's own key, that reaches only the Postman API at `--api-url`. `postman setup` reaches only the npm registry (`NPM_CONFIG_REGISTRY`), to install the pinned converter, as `monitor setup` does (D161). Usage errors exit `2` under `stainlex.postmanCollection`, `stainlex.postmanWorkspace` and `stainlex.postmanCollectionFile`.

**Note, 2026-12-23 (M18 task 1311): result schema v7 and `--debug`.** A diagnostic may carry `detail` ([F4](f04-diagnostics.md); H-9, design v1 §5.2): the owner, the phase, the internal reason and the evidence refs its message no longer holds. `Unsupported/NotYetWritten` moves its owner and its shape's description there, and the key report's `Config/NotYetHonoured` its feature and phase. The closed v6 diagnostic schema refuses the new key, so under the rule of the v2 to v6 notes `cliResultSchemaVersion` is now `7` and every result prints `schemaVersion: 7`. `--debug` now also prints each diagnostic's `detail` under its message in `pretty`; `--format json` writes it whatever `--debug` says.

**Note, 2026-12-23 (M18 task 1314, C8): a blocked target always exits `1`.** Cause, traced by reproducing SG `08` (exit `2`) and `09` (exit `1`): both runs had Python and Go blocked by `Unsupported/NotYetWritten`; they differed only in the workspace file. `08` mapped no `output_path` for Python, and `TargetBuildService.selectTargets` resolved a path for every enabled target, blocked or not, so it threw `missingOutputPath` (exit `2`) for a target that would never have been written. `09` mapped every target, so the same refusal exited `1`. A blocked target now needs no output path, so the refusal exits `1` in both. An enabled target that will be written and has no path still exits `2`, before anything is written.

**Note, 2026-12-23 (M18 task 1365): `lint --fix` says what it changed.** Each patch the fix applied prints one line before the diagnostics, ``added `readme: {}` (Config/DefaultApplied)``, for every operation kind; `--format json` lists them under `applied` (result schema stays version 7). See [F4 dated notes](f04-diagnostics-notes.md).

**Note, 2026-12-25 (M19 tasks 1501, 1522 to 1524): one config name, importing `init`, result schema v8.** `--config` reads any file, and without it only `stainlex.yml` is found ([F2](f02-config-file.md)). `init` takes `--from`, `--api` and `--allow-dirty`, imports a Stainless, Fern, Speakeasy or Mintlify project, and prints the commands that undo it. `migrate` previews that import, and `migrate --write` applies it. The `init` and `migrate` documents gain `import` and `existingConfig`, so `cliResultSchemaVersion` is `8` (0.3.0 printed `7`). **Note, 2027-01-02 (F46, D277, D279): result schema v9.** The `adopt` document's `drift` gains `acceptedItems`, the accepted differences of the public surface by kind, which the closed v8 schema refuses, so `cliResultSchemaVersion` is `9`.
