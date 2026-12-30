---
title: Architecture v2
version: 2
status: current 2026-10-28 — supersedes architecture v1; amended after M0 on 2026-10-29
---

# Architecture v2

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. This page describes the codebase: the pipeline stages as packages, the seams
between them, and the failure modes designed out from the start.

**Changes from [v1](architecture-v1.md):**
- the plain-word vocabulary of [D20](../06-decisions/decision-log-phase-1.md): the IR is now the **SDK model**,
  and an emitter is now a **target writer**;
- the composition root that replaces a DI framework;
- the SDK runtime files and their exemption from generator conventions;
- cache keys separated from `.stats.yml` hashes ([D24](../06-decisions/decision-log-phase-1.md));
- the `IClock` and `IRandom` ports that make determinism enforceable.

The user-level walkthrough is [how stainlex works](../00-orientation/how-stainlex-works.md). Coding rules
are in [code conventions](conventions/code-conventions-v1.md).

---

## Design goals, in order

1. **One pipeline, many front ends.** The CLI, the CI action, the Studio and the language server all call
   `@stainlex/core`. None of them generates anything itself ([P8](../01-principles/principles.md)).
2. **The SDK model is the only contract between config semantics and target writers.** A target writer
   never reads the spec or `stainless.yml`. That keeps the meaning of `stainless.yml` in one place, and
   makes adding a target purely additive.
3. **Determinism by construction** ([P3](../01-principles/principles.md)). Collections are ordered
   arrays. Time and randomness come only through ports.
4. **Scale is configuration, never a rewrite.** Large specs and many targets are handled by caching and
   bounded parallelism behind the same interfaces.

---

## Packages (pnpm workspace, scope `@stainlex/`)

```
packages/
  diagnostics/     IDiagnostic, collector, code catalogue, ignore rules, fail-on evaluation   F4
  source-positions/ YAML parsing, a line and column for every key, duplicate keys            F1, F2
  config/          stainless.yml / stainlex.yml loading, JSON schema, editions, workspace    F2, F3
  openapi/         ingest, $ref resolution, Swagger 2 upgrade, combine, transforms          F1, F5
  sdk-model/       ISdkModel types; builders for resources, models, naming, extensions,      F6–F8,
                   client, auth, retries, pagination, streaming, uploads, errors, webhooks   F10–F19
  writer-kit/      ports, target-writer registry, output-file writer                         F20
  targets/
    typescript/    TypeScriptWriter + runtime/ (SDK runtime files, placeholder-renamed)     F21
    python/ go/ …  one package per target, later phases                                    F22–F33
  artefacts/       README, api.md, scripts, CI workflow, .stats.yml, LICENSE                 F34, F36
  conformance/     language-neutral scenarios, scripted server, per-target adapters          F20
  mock-server/     IMockServer + Prism adapter                                              F35
  core/            composition root; runs a build stage by stage; the check runner           —
  surface/ repo/ release/ migrate/                                                          phase 2
apps/
  cli/             `stainlex` command and the diagnostics reporter                           F42
  action/ studio/ language-server/ docs-site/                                               phases 2–5
```

**Dependencies flow downwards.** The edges M0 built, from each package's `dependencies`:

| Package | Depends on |
|---|---|
| `apps/cli` | `core`, `diagnostics` |
| `core` | every package below: it is the composition root |
| `artefacts` | `config`, `openapi`, `source-positions`, `sdk-model`, `writer-kit`, `diagnostics`, `surface`, and `targets/typescript` |
| `targets/typescript` | `sdk-model`, `writer-kit` (plus Prettier) |
| `mock-server` | `sdk-model`, `diagnostics` |
| `writer-kit` | `sdk-model`, `diagnostics` |
| `sdk-model` | `config`, `openapi`, `diagnostics` |
| `bootstrap` | `openapi`, `sdk-model` (phase 2) |
| `migrate` | `config`, `diagnostics`, `sdk-model`, `source-positions` (phase 2) |
| `config`, `openapi` | `source-positions`, `diagnostics` |
| `source-positions`, `diagnostics` | no stainlex package |

*Note, 2026-11-11 (M6 task 545).* `artefacts → surface` is a downward edge (`surface` depends on `diagnostics`,
`repo` and `writer-kit`, not on `artefacts`): the generated breaking-change workflow reuses the baseline test layouts
instead of listing the paths again.

`artefacts → targets/typescript` is a sideways edge, taken so the README uses the writer's own name
casing. It is to be inverted when a second target arrives. Some packages' specs also use other
packages as `devDependencies`; product code does not.

**Note (2026-11-11, M7 task 605).** `bootstrap` also depends on `diagnostics`, which the table above does not list: its method naming raises `Name/Collision` through the diagnostic collector, as `sdk-model` and the other packages do. The edge runs downwards.

**Note (2026-11-12, M7 task 612).** `migrate` depends on `config` (key ownership, the honoured-key judgement, editions, the deprecated-key table), `sdk-model` (F8's extension catalogue and honoured list) and `diagnostics` (the collector the edition resolution fills). All three edges run downwards. `source-positions` was a `devDependency`, used only by its specs; see the task 614 note.

**Note (2026-11-12, M7 task 614).** Correcting the task 612 note: `migrate` depends on `source-positions` at runtime, because `MigrationRewriteService` (`migrate --write`) edits the config through `YamlEditService`. The edge runs downwards; `source-positions` depends on no stainlex package, and `config` already uses it.

**Note (2026-11-13, M6b task 571).** `release` (`@stainlex/release`) is built: `ConventionalCommitService` and `VersionRulesService`, the version rules of [F38](../02-spec/f38-versioning-and-release.md) reimplemented without release-please (ON-36), with the release-please field values from [release and publish workflows observed](../03-stainless-reference/release-workflow-observed-v1.md) §2. It depends on `repo` (first-parent history through `GitCommitReaderService`, and its `IGitTrailer`) and `diagnostics` (`DomainException`), both downwards; `writer-kit` is a `devDependency`, used only by its specs. Task 571 also adds `GitCommitReaderService` to `repo` (a commit's whole message, and the commits a release covers with each merge's commits counted once); its rules are pinned to release-please by `test/reference/release-please-ea20bc26` (ON-43, [F38 update](../02-spec/f38-versioning-and-release.md)). The file-placement harness needed no change: it scans every `packages/*/src`.

**Note (2026-11-13, M6b task 579).** `release` gains the `IRegistryPublisher` port (`ports/registry-publisher.port.ts`) and its npm adapter, `NpmRegistryPublisher`, which writes `.github/workflows/publish-npm.yml` and `bin/publish-npm` from the SDK model ([F39](../02-spec/f39-publishing.md)). `release` now depends on `sdk-model` (the model it reads) and `writer-kit` (`IOutputFile`, `packageManagerCommands`) at runtime; `writer-kit` was a `devDependency`. `core` depends on `release`: `target-build.wiring.ts` binds the registry publishers, each with the target whose output carries its files (npm for TypeScript), and `TargetBuildService` writes them with that target's files. All edges run downwards. The npm setting reaches the publisher through `ITargetPackageModel.registries`, read by `TargetOptionModelService`, never from the raw config. The placement table gains the `.registry-publisher.ts` row.

**Note (2026-11-14, M5 task 473).** `writer-kit` gains F35's test-value deriver, lifted from the TypeScript target
(ON-67): `TestValueDeriverService` and the services it runs, the `TestValue` model, and the `ITestValueTypeReader`
port (`ports/test-value-type-reader.port.ts`). The deriver reads a target's types only through that port. TypeScript
implements it in `TypeScriptTestValueTypeReader`, over `TypePositionService` and `ComposedTypeService`, and keeps the
writing of each value in `TestValueService`. `writer-kit` takes `config`, `openapi` and `source-positions` as
`devDependencies`, used only by its specs (`test/fixture-model.ts`); its runtime edges are unchanged. The placement
table gains the `.test-value-type-reader.ts` row.

**Note (2026-11-13, M6b task 572).** `release` gains `ReleaseConfigService`, `ReleaseManifestService`, `ExtraFilesUpdaterService` and their shared `ReleaseJsonService`: `release-please-config.json`, `.release-please-manifest.json` and the `extra-files` rewrite, without release-please (ON-36). The config is read only in the shapes the pinned SDKs show (`Release/UnsupportedOption`, Error, for the rest); the manifest and config keep key order, indentation and trailing newline, which differ between the pinned SDKs, so a read then write is byte-identical. The specs rebuild six pinned SDKs' config and manifest from the observed fields and check their SHA-256 against `reference.json`. `release` now depends on `config` (downwards) for `JsonValue` and its guards, and the updaters follow release-please's `Generic`, `GenericJson` and `GenericYaml` sources, pinned in `test/reference/release-please-ea20bc26`. `Release/UnsupportedOption` carries the config file, line, column and key path; `Release/ExtraFileNotUpdated` (Warning) is raised when an `extra-files` entry has nothing to update.

**Note (2026-11-13, M6b task 580).** `release` gains `PypiRegistryPublisher` beside the npm adapter; it writes `.github/workflows/publish-pypi.yml` and `bin/publish-pypi`. `target-build.wiring.ts` binds it to the `python` target. The PyPI setting reaches it through `ITargetPackageModel.registries`, as npm's does. `sdk-model` resolves `IPythonTargetModel.useUv` through the new `pythonUv` edition switch, so the publisher never reads an edition. No dependency edge changed.

**Note (2026-11-21, M6b task 578).** `release` gains `ReleaseBreakDetectionService`, which recomputes F41's detected breaks in the SDK repository, offline, for the release PR: the surface at the last released tag against `next`, each side written out by `GitRepositoryService.archiveRevision`, read by the target's `ISurfaceReader` and judged by `BreakingClassifierService`, with the reason of the matching `diagnostics.ignored` rule (`DiagnosticSuppressionService`). `release` now depends on `surface` (downwards: `surface` depends on `diagnostics`, `repo` and `writer-kit`, never on `release`). The `Breaking/SurfaceChanged` diagnostic both `core`'s `DiffSurfaceService` and this service raise is built by one function, `buildSurfaceBreakDiagnostic`, moved into `surface`.

`tools/check-file-placement.mjs` enforces two import rules, not a general layering rule:
- a non-spec file under `packages/targets/*/src` may import only `@stainlex/sdk-model` and
  `@stainlex/writer-kit` of the stainlex packages, and nothing outside its own package by a relative
  path;
- an SDK runtime file may import no `@stainlex/*` package and nothing outside its own `runtime/` tree.

**SDK runtime files.** `packages/targets/<t>/runtime/` holds the hand-written client core for that
language (retries, pagination, errors, uploads, streaming), as [D12](../06-decisions/decision-log.md)
requires.

- They are written fresh to match lithic-node v0.143.0's public surface (exported names, signatures,
  error messages, file paths), never copied from it.
- The writer copies them into the SDK byte for byte, except two placeholder class names:
  `StainlexClient` becomes the client class, and `StainlexError` becomes `<Client>Error`. The runtime's
  own specs are left behind.
- They are SDK code, not generator code. They follow the published SDK shape, and are exempt from
  generator naming and size rules ([code conventions §0](conventions/code-conventions-v1.md)).
- They never import from `packages/*/src`.

---

## The composition root

There is no DI framework.

- Each package exports a `create…Module()` function from its `*.module.ts`. The function constructs that
  package's services and passes collaborators in through their constructors, typed by interface.
- `@stainlex/core` has the one composition root, `createStainlexCore(options)`. It joins every module and
  binds the ports to their adapters:
  - `ITargetWriter` → the registered writers;
  - `IMockServer` → Prism;
  - `IClock` and `IRandom` → system implementations.
- A command makes and loads only what it uses. `createStainlexCore` makes the config, spec, monitor and Postman modules
  on first use, and imports `generator.wiring.ts`, with every target writer, on the first call that builds. The monitor
  reads the SDK model through `model-inspector.wiring.ts`, which loads no writer. A process that stays up calls
  `loadForLongRun` before its first work, so an upgrade under it breaks no later import. That holds for modules only:
  the data files under `dist/tree/`, such as the monitor's script sandbox, are still read when they are needed. A
  process that does import late, such as `mcp`, says that stainlex was replaced and must be restarted.
- The status page is loaded the same way: `loadStatus()` imports its rules, and the CLI imports the subcommands of
  `status` only for a command line that names `status` or `mcp`. Writing without the admin loads neither the admin nor a
  database. `status serve` loads all it can need first; `bundle-cli.spec.ts` lists what it leaves to other commands.
- Tests call the same functions with fakes. This plays the role of Amethyst's Nest DI: one place decides
  what is wired to what.

**Target writers are found through a registry,** following Amethyst's `SecretProviderRegistryService`
pattern. `TargetWriterRegistryService` maps a target name to its `ITargetWriter`, and a target with no
writer resolves to the `Config/NotYetHonoured` path ([F20](../02-spec/f20-target-contract.md)). Adding a
target means registering one writer. Nothing else changes.

---

## Ports

| Port | Purpose | Adapters |
|---|---|---|
| `ITargetWriter` | Writes the SDK model out as one target's files, in memory, and declares its `checkCommands`: the lint and test commands the check runner runs on that output | One per target. `TypeScriptWriter` in M0 |
| `IMockServer` | Starts and stops the mock server used by generated tests | Prism ([D11](../06-decisions/decision-log.md)) |
| `IFormatter` | Formats one language's source in-process | Prettier for TypeScript ([D24](../06-decisions/decision-log-phase-1.md)) |
| `IClock`, `IRandom` | The only sources of time and randomness | System; fixed fakes in tests |
| `IFileSystem` | The file operations the output file writer needs, so a test can fail a write deterministically | Node (`node.file-system.ts`) |
| `IGitHost` | Branches, pull requests, comments | Phase 2: GitHub, then GitLab |
| `IRegistryPublisher` | Publishing workflows and pre-flight checks per registry | Phase 2 |
| `ISurfaceReader` | Reads a target's public surface for diffing | Phase 2 |
| `IAssistProvider` | Optional LLM assistance, off by default ([D13](../06-decisions/decision-log.md)) | None enabled |
| `ITestValueTypeReader` | Tells writer-kit's test-value deriver how one target writes its types at one position: a model's written name, its declared fields, and what a composition of scalars is (task 473) | `TypeScriptTestValueTypeReader`; Python in task 474 |

---

## Hashes and cache keys are different things

| Value | Algorithm | Over | Used for |
|---|---|---|---|
| `.stats.yml` `openapi_spec_hash`, `config_hash` | MD5 hex | the input files' raw bytes, before transforms | Recorded in each SDK for traceability ([D24](../06-decisions/decision-log-phase-1.md)) |
| Stage cache key | SHA-256 hex | canonical JSON of the stage's inputs plus generator version and editions | Skipping unchanged stages in `--watch`, the Studio and the language server |

---

## Failure modes at target load, designed out

| Failure mode | Design |
|---|---|
| A Cloudflare-scale spec, with thousands of operations, blows memory or time | `$ref`s are resolved once into an interned graph. The SDK model is built in one pass. Targets are written in parallel, bounded by CPU count |
| Rebuilding on every keystroke in the Studio or LSP | Content-addressed stage cache (see the previous section) |
| Non-determinism from ordering, locale, line endings or OS paths | Ordered arrays only; `IClock` and `IRandom`; POSIX paths until the file writer; LF enforced by the writer and by `.gitattributes` |
| Custom code lost on regeneration | Writers write to an output path or the `generated` branch only, never to the integrated branch (F37, phase 2) |
| A Fatal found late, after files were written | Config validation, ingest and transforms all run before the SDK model is built. A Fatal stops the run before any file is written ([F4](../02-spec/f04-diagnostics.md)) |
| A partial write when a target fails | Each target's files, already formatted in-process by Prettier, are written into a temporary sibling directory. Its lint and test steps run there, and it is swapped into its `output_path` only once they pass. There is no separate format step |

---

## Amendments after M0 (2026-10-29)

The M0 walking skeleton was built to this page. Where the build showed the page was wrong about what
exists, the text above was corrected in place. This section records the additions and why. Rulings
cited as R*n* are in `.superpowers/sdd/m0-foundations-plan-v1/progress.md`, and G*n* in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`.

- **`source-positions` is a package of its own** (R5). Config and OpenAPI both need a line and column
  for every YAML key, and both need duplicate keys reported. `YamlSourceService` parses once and answers
  positions by path segments: config turns them into a key path, OpenAPI into a JSON pointer. It depends
  on nothing but `yaml`.
- **`core` has no env schema yet.** Stainlex declares no environment variables of its own in M0.
  `EnvService` is a pass-through that builds a child process's environment, and the only reader of
  `process.env`.
- **The ports table gains `IFileSystem`**, whose Node adapter is `node.file-system.ts` (G14), and
  `ITargetWriter` declares `checkCommands` (G2). Each
  check command names a package bin, such as `typescript/bin/tsc`, which the check runner resolves from
  stainlex's own installation and runs with Node, never through a shell (G19).
- **Checks run before the swap** (G32). A failing build never replaces the previous good SDK. The test
  step's mock server listens on an OS-assigned free port (G36); the SDK's own scripts keep
  `127.0.0.1:4010`.
- **Checks get their toolchain from outside the SDK tree** (G42). The type-check and test configs are
  written to a temporary location outside the SDK, and point at stainlex's own `typescript`, `jest`,
  `ts-jest` and `@types/*` by absolute path. Nothing links `node_modules` into the SDK tree, because a
  recursive cleanup through a link could delete stainlex's toolchain, and the link would enter the
  hashed output. The packages that resolve the toolchain declare it as dependencies.
- **The output path is guarded before any swap** (G41, G48, G50). Two refusals, both exit `2`:
  - `outputPathOverlap`, raised by discovery, so by `lint` too: the `output_path` equals or contains a
    protected path, which is the workspace file's directory (`.stainless/`), the config, a spec, the
    current directory, the home directory or a filesystem root. An output path *inside* the current or
    home directory is allowed, because the swap would not delete them.
  - `outputPathNotOwned`, before the swap: the `output_path` holds `.git`, or any file or directory,
    empty ones included, that this build does not write, or it exists but cannot be listed.

  Adopting an existing SDK repository is [F37](../02-spec/f37-custom-code-preservation.md), in phase 2.
  The M0 contract this gives users is on [F42](../02-spec/f42-stainlex-cli.md).

## Amendment, 2026-11-06 (M2a step 0, D61, D71)

This amends **SDK runtime files** above; the text above stays as written.
- The runtime reference is **`@anthropic-ai/sdk` 0.85.0** (D61), not lithic-node v0.143.0. The evidence read from
  it is on [TypeScript output observed](../03-stainless-reference/typescript-output-observed.md#m2a-runtime-evidence-2026-11-06).
- The writer copies the runtime files byte for byte with **three** placeholder renames: `StainlexClient` becomes
  the client class, `StainlexError` becomes `<Client>Error`, and `BaseStainlexClient` becomes `Base<Client>`.
- **`client-base.ts` is the exception: it is templated.** It is a typed code template whose named value slots the
  writer fills from the SDK model (D71). The result is written at the top of the generated `src/client.ts`; it is
  never shipped as its own file, because that would be a public path the reference does not have (P2).
- Its correctness is checked twice: in the runtime tree, where it type-checks and lints with its stand-in
  values, and at write time, where the slot check fails on a missing, duplicated or unfilled slot or a leftover
  marker.
- The runtime ESLint block covers `client-base.ts`, like the other runtime files.

## Amendment, 2026-11-06 (M2a foundation task 6, G47-I6)

This amends **Ports** above; the text above stays as written.
- **New port `IProcessLauncher`** in `@stainlex/mock-server`: it starts a long-running process and returns an
  `ILaunchedProcess` (`onOutput`, `exited`, `hasExited`, `stop`), from an `ILaunchRequest` (`command`, `args`,
  `cwd`, `environment`). Core binds it to `ChildProcessService.launch()`, and `createMockServerModule` takes it
  as its one argument.
- **`ChildProcessService` is the only spawn path.** `run()` runs a command to completion, and `launch()` starts
  Prism. Both are tracked until they exit, so `stop` (`stopAll`) and `kill` (`killAllNow`) tree-kill Prism as
  they do a check command: `taskkill /T /F` on Windows, the process group on POSIX. `ILaunchedProcess.stop()` is
  the same tree kill. Its environment comes from `EnvService.resolveChildEnvironment`.
- **`IMockServer.killAll()` is removed.** `kill` calls `childProcessService.killAllNow()` alone.
- **A missing toolchain exits `1`.** `CheckCommandUnavailableException` is a `DomainException` with code
  `checkCommandUnavailable`, the same exit as `mockServerStart` (ruling F-1).
  A target with no registered writer is not covered: it is a wiring fault, `MissingTargetWriterException`, a
  plain `Error` that exits `3` (controller ruling on task 6 review finding 9).

| Port | Purpose | Adapters |
|---|---|---|
| `IProcessLauncher` | Starts and tree-kills the mock server's long-running process | `ChildProcessService` (`@stainlex/core`) |

## Amendment, 2026-11-07 (M2a harness task 19)

This amends **Packages** above; the text above stays as written. `conformance` is built (M2a harness plan,
tasks 10–18), and the edges table gains its rows, from each package's `dependencies`:

| Package | Depends on |
|---|---|
| `conformance` | `config`, `diagnostics`, `source-positions`, `writer-kit` |
| `core` | `conformance` too, among every package below it: the composition root binds conformance's `IDriverRunner` to `ChildProcessDriverRunner` and runs `runConformance` |

- `conformance → config` is for `JsonValue`, the type of a scenario's free-form values, and
  `conformance → writer-kit` for `IToolCommand`, the command a target's driver states.
- `targets/typescript` depends on `conformance` only as a `devDependency`, for its specs; its
  `TypeScriptConformanceDriver` implements writer-kit's `IConformanceDriver`, so the target import rule
  (only `sdk-model` and `writer-kit`) is unchanged.
- The conformance fixtures' SDKs are built through the ordinary pipeline into
  `packages/conformance/.fixtures/<name>/sdk`, and each run is driven from
  `test/e2e/m2a-conformance.e2e.spec.ts`.
## Amendment, 2026-11-07 (M2b step 0, task 60)

This amends **SDK runtime files** (the 2026-11-06 amendment above); the text above stays as written.
- After M2b, four runtime files are **templated** (typed code templates whose named slots the writer fills from the
  SDK model, D71) and are not copied byte for byte:
  - `client-base.ts` and `internal/utils/query.ts` (M2a);
  - `internal/uploads.ts` and `core/streaming.ts` (M2b).
- The M2b pair is templated because each holds a per-SDK value: `internal/uploads.ts` the multipart array format
  (M2-Q21), and `core/streaming.ts` the rendered `on_event` handlers (M2-Q23). Every other runtime file is still
  copied with the three placeholder renames.
- `internal/uploads.ts` and `core/streaming.ts` ship at their reference paths (the Anthropic SDK 0.85.0 has both,
  `AN-M2b 1` and `5`), so no public path is added (P2). Their slots are set by M2b tasks 68 and 72.
- The reads behind this are on [TypeScript output observed](../03-stainless-reference/typescript-output-observed.md#m2b-reads-2026-11-07).

## Amendment, 2026-11-28 (M6 close, task 598): the four M6 packages

This gathers what the dated notes above say about `@stainlex/surface`, `@stainlex/repo`, `@stainlex/release` and `apps/action`, as built at `688cb72d`. The notes stay as written. Edges are read from each `package.json`.

| Package | Role | Depends on (stainlex) |
|---|---|---|
| `surface` | Reads a target's public surface, diffs it, classifies breaks, runs the baseline compile check ([F41](../02-spec/f41-breaking-change-detection.md)) | `diagnostics`, `repo`, `writer-kit` |
| `repo` | Git reads and writes, the generated branch, the cherry-pick queue, the custom-code invariant, the AST merge, the forge hosts, config branches ([F37](../02-spec/f37-custom-code-preservation.md)) | `diagnostics`, `writer-kit` |
| `release` | Versions, release-please files, changelog, release PR, tag and forge release, registry publishers, doctor ([F38](../02-spec/f38-versioning-and-release.md), [F39](../02-spec/f39-publishing.md)) | `config`, `diagnostics`, `repo`, `sdk-model`, `source-positions`, `surface`, `writer-kit` |
| `apps/action` | The CI action's seven modes and the generated workflows ([F40](../02-spec/f40-preview-builds-and-ci.md)) | `config`, `core`, `diagnostics`, `release`, `repo`, `source-positions`, `surface`, `writer-kit` |

All edges run downwards: `repo` depends on neither `surface` nor `release`, and `surface` does not depend on `release`. `core` and `apps/cli` sit above all four, and `artefacts` depends on `surface`.

**Ports and adapters.** From the port files:
- `repo`: `IGitHost`, which extends `IReviewRequestHost` and `IReleaseHost` (`LocalGitHost` and `GithubGitHost` implement it; `GitlabReviewRequestHost` implements `IReviewRequestHost` only), `IIntegratedTreeCheck` (core implements it as `IntegratedTreeCheckService`), `IMergeGrammar` (TypeScript, Python and Go grammars).
- `surface`: `ISurfaceReader` (TypeScript, Python, Go) and `ICompatibilityRules`, one rule set per language.
- `release`: `IRegistryPublisher` (npm, PyPI, Go).
- Of the phase 2 rows in the Ports table above, `IGitHost`, `IRegistryPublisher` and `ISurfaceReader` now have adapters. `IAssistProvider` still has none.

**The action.** Seven modes (`ActionMode`): `build`, `push`, `preview`, `comment`, `merge`, `sync`, `release`. The plan named five; `push` and `comment` came from the fork-safety design (589). `apps/action` bundles with esbuild into `dist/` (`main.mjs`, one directory per mode with its `action.yml`, `workflows/`, `gitlab/`, `check-toolchain/`, the wasm grammars), generated by `tools/bundle-action.mjs` and `tools/generate-action-metadata.mjs`. The bundle is released by hand as the root tree of a commit on the `action-dist` branch (task 596).

**Note (2026-12-12, M16 task 1041).** `core` depends on `monitor-runners`: `monitor.wiring.ts` binds `RoutingMonitorStateStore` and `RoutingRunReportStore`, which send a `gs://` path to the Cloud Storage stores and every other path to the file stores ([M16 design §8](phase-3/m16-serverless-runners-design-v1.md)). The edge runs downwards: `monitor-runners` depends on `monitor`, `conformance` and `writer-kit`, never on `core`. The package barrel exports only the Cloud Storage adapters, the routing stores, the runner variable names and types, so core loads no S3 or D1 code.

**Wiring still missing.** Since 569-W, core's integration composition root constructs `ConfigBranchService`, and `build --integrate --config-branch <B>` reaches it, with post-merge vetting. No action mode passes a config branch yet, and nothing calls `mergeIntoParent`. `build --integrate` on the CLI wires the local review host; only the action opens a conflict review on a forge (586-F).

**Note (2026-12-17, F49 task 1401).** `@stainlex/postman` (`packages/postman`) is a new package between `sdk-model` and `core` ([F49 design §2](phase-3/f49-postman-design-v1.md)). Edges, read from its `package.json`: `diagnostics`, `monitor` (types only: `IHttpRequester`, `ITimer`, `IApiModelLoader`), `sdk-model` and `writer-kit`, plus `ajv-draft-04` at exactly `1.0.0`. All edges run downwards; only `core` will depend on it. Ports: `ICollectionConverter` (task 1403), and the monitor's `IHttpRequester` and `ITimer`, with `writer-kit`'s `IRandom`. The `openapi-to-postmanv2` converter is not a dependency (D161): its pinned manifest and lock in `packages/postman/converter/` ship in the CLI's asset tree. The task adds `createPostmanModule(parts)` with no services yet.

**Amendment (2026-12-17, F49 final review).** The `monitor` edge is not types only: `@stainlex/postman` also imports its runtime `isForeignDirectory`, `replaceDirectory` and `denoSetupMarkerName`. It has a `config` edge too (`JsonValue`), and `ajv` beside `ajv-draft-04`. `core` is not the only dependent: the root `package.json` (the `tools/seed-postman-converter.mjs` seed tool and CI's cache key) and `apps/cli` depend on it as well.

**Note (2026-12-29, F50 task 1720).** Three new packages hold the status page ([F50 design §3](phase-4/f50-status-page-design-v1.md)): `@stainlex/status` (rules, SQL statements, renderer, publisher, writing without the admin), `@stainlex/status-server` (the admin: screens, API, sign-in, mail queue, monitor reader) and `@stainlex/status-runners` (the adapters). Edges, read from each `package.json`: `status` → `diagnostics`, `monitor`, `writer-kit`; `status-server` → these and `status`; `status-runners` → these, `status-server` and `monitor-runners`; `core` → all three. All edges run downwards. The `writer-kit` edge is for `IClock` and `IRandom`. Ports: `IStatusDatabase`, `IPublishTarget` and `IStatusMailer` in `status`; `ISignInMethod`, `ITeamAlerter` and `IDnsLookup` in `status-server`. Neither package imports a `node:` module, and `status` never imports `status-server`: ESLint refuses both, and `status-neutral-bundle.spec.ts` bundles them as the Workers runner is bundled. `status.wiring.ts` loads `status-server` only when a command asks for the admin, so writing without it never depends on a server that loads. No port has an adapter yet.
