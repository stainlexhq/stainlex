---
title: Code conventions, amendments from 2026-11-13 (v1)
status: enforced alongside code-conventions-v1
derived_from: wiki/07-implementation/conventions/code-conventions-v1.md
---

# Code conventions — amendments from 2026-11-13

Dated amendments to [code-conventions-v1](code-conventions-v1.md), moved here verbatim so that page stays within the page budget. Each governs where it differs from the base page.

## Amendment, 2026-11-13 (M4 task 327, D103 items 9 and 10)

This amends §8; the text above stays as written. **`pnpm check` needs uv, Python and Go**, and runs the Python and
Go walking skeletons end to end. Two gates are added:

| Command | Catches |
|---|---|
| `pnpm check:toolchains` | a missing uv, Python or Go, or a uv that cannot find the skeleton's Python (3.12, the wheelhouse's ABI). Each is one `Toolchain/NotFound` line with its install hint, and the step exits 1. It runs inside `pnpm check`, after `pnpm build` (it uses core's `ToolchainService`, the lookup the product uses) and before `pnpm test`, because the unit suite already needs Go |
| `pnpm check:matrix` | the skeletons across the runtime matrix: Python 3.9 and 3.14 × Pydantic v2 and v1 (v1 on 3.14 skipped: Pydantic v1 does not support it), and Go 1.22.12 (the `go 1.22` directive a new SDK declares) and 1.27.3. **Not part of `pnpm check` or the pre-push hook.** |

- **One version per language in `pnpm check`.** It runs `test/e2e/m4-python-skeleton.e2e.spec.ts` on Python 3.12 ×
  Pydantic v2 and `test/e2e/m4-go-skeleton.e2e.spec.ts` on the `go` on `PATH` (1.27.3), offline, from the seeded
  caches. A missing cache fails naming `pnpm seed:python` or `pnpm seed:go`; nothing in a check reads the network.
- **The matrix cells are declared once**, in `matrixLegs` (`tools/check-matrix.mjs`). Each cell runs its skeleton spec
  in its own Vitest process, with the cell in `STAINLEX_MATRIX_PYTHON`, `STAINLEX_MATRIX_PYDANTIC` or
  `STAINLEX_MATRIX_GO` (`GOTOOLCHAIN=go<version>`, read from the seeded module proxy). Before a cell runs, its
  interpreter is looked up offline: `uv python find` for a Python, and for a Go version, the `go` on `PATH` or its
  `golang.org/toolchain` module in the seeded cache. A missing one fails that cell with `Toolchain/NotFound` and its
  install hint; every other cell still runs and is reported, and the command exits 1 if any cell failed.
- **On 2026-11-13 the matrix is red by design** until M5 seeds its interpreters: Python 3.9 and 3.14 are not
  installed (M5 design §3.0.6 seeds them), and the Go 1.22.12 toolchain module is not yet seeded (M5 task 465). Go
  1.27.3 passes. M5 tasks 426 and 465 make the cells green by extending `matrixLegs` and the seeds, not the runner.
- `.husky/pre-push` is unchanged: it runs `pnpm check`.

### The specs that were timing-sensitive under load (M4 task 327)

This also amends §6 and the 2026-11-06 P-flake amendment, whose rule stands: a timeout from **load** is fixed by
capping workers, never by raising a limit. Three causes were found and fixed at the source:
- **A PID file read before it held the PID.** The process-kill specs (core `child-process.service.spec.ts`, the CLI's
  SIGINT/SIGTERM specs) waited for a child's PID file to exist, then read it. `writeFileSync` creates the file before
  it writes, so a loaded machine let the spec read `''`, PID `0` (7 of 200 polls on 2026-11-13). The children now
  write a temporary file and rename it into place. The core spec also fails a child that ended without a PID with
  how it ended (a spawn error), not as a PID that never came.
- **A spawn Node throws on.** Node throws, rather than emits, every spawn failure but `EACCES`, `EAGAIN`, `EMFILE`,
  `ENFILE` and `ENOENT`, and Windows reports a refused `CreateProcess` as `EPERM`. `ChildProcessService.run` then
  rejected and `launch` threw, against their contracts; both now report it as the outcome's `spawnError`, or as a
  launch already exited with the reason. Why Windows refuses the spawn under load is not known.
- **A Go command that compiles is genuinely slow on a cold Go build cache**, not starved: on 2026-11-13, idle, the Go
  surface reader's first `go run` took 23 s and `go vet` over the client-core SDK 55 s, which load has pushed past
  the unit project's 90 s. Those specs alone take `goColdBuildTimeoutMs` (300 s, `test/support/go-build-limit.mts`),
  the Go reader's own cold-cache limit. This is the one kind of spec that may raise its limit, because the work
  itself, not the load, is slow.

The process-timeout spec keeps its 3 s limit, on a fake clock (`vi.useFakeTimers` for `setTimeout` only) that the
spec advances once the child has recorded its grandchild. On a real clock a loaded machine could reach 3 s before the
child had started, so the child's readiness no longer depends on the limit. The fix round of 2026-11-13 replaced a
first fix that had raised the limit to 15 s, which this amendment's rule forbids.

## Amendment, 2026-11-14 (M5 task 473)

This amends the §1 table; the text above stays as written. A new adapter suffix, `*.test-value-type-reader.ts`, goes
in `services/`. It holds a target's `ITestValueTypeReader`, the writer-kit port the test-value deriver reads a
target's types through, for example `typescript.test-value-type-reader.ts`. The placement checker has the row.

## Amendment, 2026-11-14 (M5 task 474)

This amends the 2026-11-06 amendment (M2a foundation task 3); the text above stays as written. A package may export,
beside its entry `create…Module`, one more `create…Module` from its own `*.module.ts` when the consumers that wire it
are built before the entry module is. `writer-kit`'s `test-value.module.ts` exports `createTestValueModule(target)`:
every target's own module wires the test-value deriver through it, and the target modules are the `writers` that
`createWriterKitModule` takes, so the deriver cannot ride in the entry module. One factory replaces the three copies
of the wiring that task 473 left (its review, minor 5), and its return type `ITestValueModule` is a production
interface, replacing the spec-only `ITestValueDeriverSetup` (minor 6). The placement checker already accepts any
`*.module.ts` at a package root, so it does not change.

## Amendment, 2026-11-15 (M6 task 561)

This amends the §1 table; the text above stays as written. A new adapter suffix, `*.merge-grammar.ts`, goes in
`services/`. It holds an `IMergeGrammar`, the port the AST merge (F37) parses a language through, for example
`typescript.merge-grammar.ts`; `tree-sitter.merge-grammar.ts` is the base class the web-tree-sitter grammars share.
The placement checker has the row.

## Amendment, 2026-11-15 (M5 task 426)

This amends the 2026-11-13 amendment; the text above stays as written. Each Python cell of `pnpm check:matrix` runs
the conformance gate (`m5-python-conformance.e2e.spec.ts`), with the cell in `STAINLEX_PYTHON_VERSION` and
`STAINLEX_PYDANTIC_MAJOR` (proposed names), which replace the unread `STAINLEX_MATRIX_PYTHON` and `_PYDANTIC`. Core
reads them, the conformance driver and the target-python process specs follow them, and a bad value exits 2.

## Amendment, 2026-12-11 (F48 task 905)

This amends the §1 table; the text above stays as written. Five adapter suffixes go in `services/`:
`*.http-requester.ts` (the monitor's `IHttpRequester`, e.g. `node.http-requester.ts`), `*.slack-notifier.ts` (its
`ISlackNotifier`), `*.monitor-state-store.ts` (its `IMonitorStateStore`), `*.script-sandbox.ts` (its `IScriptSandbox`,
the Deno adapter) and `*.timer.ts` (its `ITimer`). The placement checker has the five rows.

`packages/monitor/sandbox/` is a shipped tree under the §0 runtime rule: the scripts there run inside the Deno sandbox,
beside which `@stainlex/*` does not exist, so a file in it imports no `@stainlex/*` package and nothing outside
`sandbox/`. The runtime ESLint block covers it. `packages/monitor/src/test-support/` holds only `*.spec-support.ts`
files, the targets' rule: spec-only, never built into `dist`, never re-exported by `src/index.ts`; the package's
`./test-support` export names it.

## Amendment, 2026-12-12 (F48, M16 task 1009)

This amends the §1 table; the text above stays as written. Five adapter suffixes of the serverless runners go in
`services/` (M16 design §5.3): `*.monitor-file-source.ts` (the monitor's `IMonitorFileSource`), `*.run-report-store.ts`
(its `IRunReportStore`), `*.validator-source.ts` (its `ISchemaValidatorSource`), `*.run-lease.ts` (its `IRunLease`)
and `*.runner-environment.ts` (`IRunnerEnvironment` of `@stainlex/monitor-runners`, such as
`process.runner-environment.ts`). Tasks 1004 to 1008 added the first four rows; task 1009 adds the fifth. The
placement checker has the five rows.

The allowed direct readers of `process.env` (beside `env.schema.ts` and `env.service.ts`) gain one file,
`packages/monitor-runners/src/services/process.runner-environment.ts`, the Lambda runner's environment: core is not in
that runtime. No other file of the package is exempt, its entries included.

The packages the monitor's run path reaches, `config`, `conformance`, `openapi`, `diagnostics`, `sdk-model`,
`source-positions`, `writer-kit` and `monitor`, declare `"sideEffects": false`, so the Workers runtime build drops the
modules the run never reaches, with their Node built-ins. A module of these packages therefore has no top-level side
effect: no global or prototype change, no registration, no import for effect alone. A module the run does reach imports
no Node built-in (imported or `require`d) and names no `Buffer`, `process` or `setImmediate`; the runtime build's scan
fails on any of them, and on `eval`, `new Function` and esbuild's `__require(`.

## Amendment, 2026-12-17 (F49 task 1401)

This amends the §1 table; the text above stays as written. One adapter suffix goes in `services/`:
`*.collection-converter.ts` (the `ICollectionConverter` of `@stainlex/postman`, e.g.
`openapi-to-postman.collection-converter.ts`, [F49 design §2.2](../phase-3/f49-postman-design-v1.md)). The placement
checker has the row. The new package declares `"sideEffects": false`, like the monitor's.

## Amendment, 2026-12-18 (F48, M17 task 1204)

This amends the §1 table; the text above stays as written. One adapter suffix goes in `services/`:
`*.alert-channel.ts` (the monitor's `IAlertChannel`, e.g. `slack.alert-channel.ts`,
[M17 design §5.4](../phase-3/m17-monitor-gaps-design-v1.md)). The placement checker has the row.

## Amendment, 2026-12-29 (F50 task 1720)

This amends the §1 table; the text above stays as written. Six adapter suffixes of the status page go in `services/`
([F50 design §3](../phase-4/f50-status-page-design-v1.md)): `*.status-database.ts` (`IStatusDatabase`),
`*.publish-target.ts` (`IPublishTarget`), `*.status-mailer.ts` (`IStatusMailer`), `*.sign-in-method.ts`
(`ISignInMethod`), `*.team-alerter.ts` (`ITeamAlerter`) and `*.dns-lookup.ts` (`IDnsLookup`). The placement checker has
the six rows. `src/test-support/` of `packages/status` and `packages/status-server` follows the monitor's rule; another
package's spec imports a file of it as `@stainlex/status/test-support/<name>`.

ESLint refuses a `node:` import, `import()` included, in `packages/status/src` and `packages/status-server/src`, specs and
their support excepted, and any import of `status-server` in `packages/status/src`.

## Amendment, 2026-12-29 (F50 task 1737)

`packages/status/src/browser/` holds the script of the public status page. It runs in a reader's browser, so it has its own
`tsconfig.json` (DOM types, no Node types) and browser globals in ESLint, and reads the browser's clocks and `Math.random`
instead of `IClock` and `IRandom`. The placement checker lets it import only `browser/` and `interfaces/` of its package.
After a change run `pnpm --filter @stainlex/status page-script`; `pnpm harness` fails when the committed text is stale.

## Amendment, 2026-12-29 (F50 task 1746)

This amends the §1 table; the text above stays as written. One adapter suffix goes in `services/`: `*.secret-source.ts`
(the status page's `ISecretSource`, e.g. `web-crypto.secret-source.ts`, which makes every secret of the admin; `IRandom`
never does). The placement checker has the row.

## Amendment, 2026-12-29 (F50 task 1755)

A line of the status page's log is a `LogLine`, which only the tag `logLine` of `@stainlex/status` makes, and which takes
every address out of its values. ESLint also refuses a value named like an address (`email`, `clientAddress`, `to`) in
`logLine` and `reportFailure`, in the three status packages, specs and their support excepted. Name a person by their id.

## Amendment, 2026-12-29 (F50 task 1750)

`packages/status-server/src/browser/` holds the script of the admin, under the same rules as the public page's (task 1737).
One tool makes both constants: after a change to either run `pnpm --filter @stainlex/status page-script`.

## Amendment, 2026-12-29 (F50 task 1751)

The script of the admin may also import `@stainlex/status/preview`, and nothing else from another package: the public page's own
Markdown function and rule for marks, so that a preview cannot differ from the page. That entry imports nothing a browser
lacks. The public page's script may not import it, because every reader would load it.

## Amendment, 2026-12-29 (F50 task 1774)

This amends the §1 table; the text above stays as written. One adapter suffix goes in `services/`: `*.host-disk.ts` (the
`IHostDisk` of `status doctor`, `node.host-disk.ts`). The placement checker has the row.

## Amendment, 2026-12-29 (the CLI loads what a command needs)

This amends the M16 amendment above. **Every package under `packages/` declares `"sideEffects": false`** and keeps its
rule: no module has a top-level side effect. The CLI's bundle is split into chunks, and `tools/lib/barrel-imports.mjs`
points each import of a workspace package at the file that declares the name. So an `index.ts` re-exports by name or with
`export *` and declares nothing itself, and a module imports a workspace package by name only; the bundle fails on any
other form. `generator.wiring.ts` is imported only through `import()`, in `core.module.ts`.
