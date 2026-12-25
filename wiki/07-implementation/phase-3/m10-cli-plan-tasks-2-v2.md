---
title: M10 CLI target plan (v2), tasks 2 — tasks 812–835 (cascade, checks, conformance, release, proof)
version: 2
status: draft 2026-12-24; written for rulings D200–D209, pending the maintainer's review
milestone: M10
---

# M10 CLI target plan (v2), tasks 2

This page continues the [M10 CLI plan v2](m10-cli-plan-v2.md). It holds the task index, the constraints and the
lanes, and the briefs cite the [design](m10-cli-design-v2.md) and its [appendix](m10-cli-design-appendix-v2.md).
Stainlex is the open-source SDK generator with the full functionality of Stainless and native `stainless.yml`
migration.

| Task | Title | Size | Lane | Depends on |
|---|---|---|---|---|
| 812 | Unsupported methods and the Go skip cascade | S | H | 793, 806, M8 733 |
| 813 | Man page and completion determinism | S | L | 804, 801, 816 |
| 814 | Streaming methods (U-3) | M | H | 806 |
| 815 | Offline checks through a check-only `go.work` | M | L | 816, M8 733 |
| 816 | `CliWriter.write` assembly and goldens | M | L | 798, 799, 800, 802, 803, 805, 808, 809, 810, 811 |
| 817 | `CliConformanceDriver` (TypeScript) | M | J | 816, M8 722 |
| 818 | The Go conformance driver program | L | J | 817 |
| 819 | N/A exceptions by reason | M | J | 818 |
| 820 | `GoreleaserRegistryPublisher`: `.goreleaser.yml` | M | K | 795 |
| 821 | Workflows and the release doctor | M | K | 820 |
| 822 | Action `release` mode for GoReleaser assets | S | K | 821 |
| 823 | Support matrix rows | S | L | 793, 812, 814 |
| 824 | Hosted-name guard and determinism on CLI fixtures | S | L | 816, 821 |
| 825 | Fixtures: petstore-v3, Spotify, Honcho build, vet, test (v1, v2) | L | L | 815 |
| 826 | CLI conformance end to end | M | L | 819, 825 |
| 827 | F30 acceptance 1–5 | M | L | 825 |
| 828 | Structural parity against the pins | M | L | 825, 821 |
| 829 | M19 importer rows for CLI keys | S | L | M19 importer tasks (1500–1539) |
| 830 | Wiki: F30 dated notes, cli.md open items, `docs/targets/cli.md` | S | I | 816 |
| 831 | Flip to shipped | S | L | 823–830, 833–835 |
| 832 | Proof page and self-review | S | L | 831 |
| 833 | Cross-repo SDK bump: the CLI release PR with `go_sdk_version` and `go.sum` lines | M | K | 822, M8 733 |
| 834 | GoReleaser hooks run under `-mod=readonly` against a local SDK tag | M | K | 833 |
| 835 | F37 keeps a vendor hunk in the fixed `cmdutil.go` | S | L | 816 |

---

### Task 812: unsupported methods and the skip cascade (S)
- **Note (2026-12-25, M10 lane A, binding):** when the Go target is refused or blocked, core also blocks the CLI target, with a
  diagnostic that names the Go refusal. A CLI is never written for an SDK that was not.
- **Files.** `src/services/cli-shape-finder.service.ts` (omit rows); `src/services/cli-command-tree.service.ts`
  (read `excludedTargets`).
- **Behaviour.** Design §3.9 and appendix §C.3:
  - the three `CLI/Unsupported*` Warnings omit the method from the CLI only;
  - a method excluded for `go` (by `skip` or `--skip-unsupported`) is excluded for `cli` with no extra Warning.
- **Tests.**
  - `it('leaves out the CLI command of a method the Go SDK skipped')`, an e2e with `--skip-unsupported` on a spec
    the Go target partly refuses;
  - `it('keeps the method in the Go SDK when only the CLI omits it')`.
- **Commit:** `feat(target-cli): omit unsupported methods and follow go skips`. **Depends on:** 793, 806, M8 733.

### Task 813: man page and completion determinism (S)
- **Files.** `packages/targets/cli/src/services/cli-determinism.process.spec.ts`.
- **Behaviour.** Build the petstore-v3 CLI twice in separate directories. Run `@completion bash|zsh|fish|pwsh` and
  `@manpages --text` in each, then compare the bytes. If `cli-docs` emits a date, pin it through the release tag
  date (design §3.8).
- **Tests.** `it('writes byte-identical man pages and completions twice')`.
- **Commit:** `test(target-cli): prove completions and man pages are deterministic`. **Depends on:** 804, 801, 816.

### Task 814: streaming methods (M)
- **Files.** `src/services/cli-handler-renderer.service.ts` (`streaming` kind);
  `runtime/pkg/cmd/cmdutil.go` (`ShowJSONStream`, one `jsonl` line per event).
- **Behaviour.** Call `<Method>Streaming` on both surfaces (`goStreamingMethodSuffix`) and print each event as it
  arrives, honouring `--transform`. Marked UNCONFIRMED (U-3) in JSDoc and the matrix.
- **Tests.** `it('prints each SSE event as one line as it arrives')` (process spec against a scripted SSE server).
- **Commit:** `feat(target-cli): stream server-sent events line by line`. **Depends on:** 806.

### Task 815: offline checks (M)
- **Files.** `src/services/cli.writer.ts` (`checkCommands`, `buildCheckConfigFiles`);
  `src/services/cli-check-workspace.service.ts`.
- **Behaviour.** Design §4.4:
  - write `go.work` in `configDirectory`, `use`-ing `sdkPath` and `resolveDependencyOutputPath('go')`;
  - set `GOWORK`, `GOFLAGS=-mod=mod`, the seeded `GOMODCACHE` and `GOPROXY=off`;
  - run Go's `build`, `vet` and `test`, where `test` gets the F35 mock server from the check runner.
- **Tests.** `it('checks the cli against the sibling go sdk without editing go.mod')`; `it('runs offline')`.
- **Commit:** `feat(target-cli): check the cli offline against its sibling sdk`. **Depends on:** 816, M8 733.

### Task 816: writer assembly (M)
- **Note (2026-12-25, M10 lane H):** this task also deletes 728's `CliSkeletonService` and moves the conformance driver to the real
  CLI, which cannot build before the runtime of 798, 799 and 801 is in.
- **Files.** `src/services/cli.writer.ts`; `src/services/cli.writer.spec.ts`;
  `src/services/__snapshots__/`.
- **Behaviour.** Design §4.2. Sorted, LF output. `inspect` returns the shape finder's result.
- **Tests.** Goldens for petstore-v3 on v1 and v2; `it('writes the pin file set minus hosted files')`;
  `it('is byte-identical across two runs')`.
- **Commit:** `feat(target-cli): assemble the cli writer`. **Depends on:** 798, 799, 800, 802, 803, 805, 808, 809,
  810, 811.

### Task 817: conformance driver, TypeScript side (M)
- **Files.** `src/services/cli.conformance-driver.ts`; `src/services/cli-command-map.service.ts`
  (`cli-command-map.json`: `target` to argv and flag names); `src/cli-conformance.module.ts`.
- **Interfaces.**
  - `target = 'cli'` and `sdkDirectoryName = 'cli'`;
  - `dependencyTargets = ['go']` (S7);
  - `buildVariants` `v1` and `v2`;
  - `runVariants = ['default']`;
  - `runCommand` is `builtBinary`.
- **Tests.** `it('maps cards.list to cards list')`; `it('builds go with the same-named variant')`.
- **Commit:** `feat(target-cli): add the cli conformance driver`. **Depends on:** 816, M8 722.

### Task 818: the Go driver program (L)
- **Files.** `packages/targets/cli/conformance/{main.go,support.go}`.
- **Behaviour.** Appendix §F:
  - read `input.json`;
  - for each call, exec the built binary with argv from the command map, the env, `--base-url` and the body as YAML
    on stdin;
  - `--format json` for `await` and `jsonl` for `iterateAll`;
  - map a non-zero exit to `IDriverError` (status parsed from the A.1 stderr line, connection errors by message);
  - write `report.json`.
- **Tests.** The process spec runs the harness rows `harness`, `serialisation` and `pagination` on petstore.
- **Commit:** `feat(target-cli): add the go conformance driver program`. **Depends on:** 817.

### Task 819: N/A exceptions (M)
- **Files.** `src/constants/cli-target-exceptions.constant.ts`.
- **Behaviour.** One `notApplicable` entry per inexpressible scenario, by call mode, option or method type
  (appendix §F), each with a one-sentence reason. There is no blanket skip.
- **Tests.** `it('gives every N/A scenario a reason')`; `it('marks no expressible scenario N/A')`, which checks the
  list against the §F table.
- **Commit:** `feat(target-cli): reason every inexpressible scenario`. **Depends on:** 818.

### Task 820: GoReleaser publisher (M)
- **Files.**
  - `packages/release/src/services/goreleaser.registry-publisher.ts` and its spec;
  - `packages/release/src/constants/goreleaser-config.constant.ts`;
  - registration for target `cli` in `createRegistryPublishers()`;
  - `ICliTargetModel.publish: IRegistryPublishingModel` in `packages/sdk-model/src/interfaces/i-cli-target-model.ts`
    (seam reconciliation row 6), filled by the model builder.
- **Behaviour.** Appendix A.28 and A.29, D207:
  - before-hooks for completions and man pages;
  - `macos`, `linux` and `windows` builds with `mod_timestamp` and `ldflags`;
  - three archives carrying `completions/*` and `man/*/*`;
  - `snapshot`;
  - `nfpms` (apk, deb, rpm, termux.deb, archlinux; maintainer and licence per U-5 and U-6);
  - `homebrew_casks` only with `publish.homebrew`;
  - `notarize` only with `publish.macos`, `enabled: '{{ isEnvSet "MACOS_SIGN_P12" }}'`.
- **Tests.** Goldens with and without homebrew and macos; `it('writes no cask without publish.homebrew')`.
- **Commit:** `feat(release): publish the cli with goreleaser`. **Depends on:** 795.

### Task 821: workflows and release doctor (M)
- **Files.**
  - `goreleaser.registry-publisher.ts` (`listFiles`, `listDoctorChecks`);
  - `packages/release/src/constants/goreleaser-workflows.constant.ts`.
- **Behaviour.** Appendix A.30–A.32:
  - `publish-release.yml` runs on `v*` tags, passing `HOMEBREW_TAP_GITHUB_TOKEN` and the five `MACOS_*` secrets only
    when configured, with `environment: publish.release_environment`;
  - `ci.yml` runs bootstrap, lint, build (snapshot goreleaser) and test, with no hosted steps;
  - `release-doctor.yml` runs `bin/check-release-environment`.
  These are S's three workflows. There is no `release-please.yml`: stainlex's F38 opens the release PR and pushes
  the tag (D207).
  The doctor names each missing secret.
- **Tests.** Goldens; `it('names each missing macOS secret')`; `bin/check-release-environment` run with fake env.
- **Commit:** `feat(release): write the cli release workflows and doctor`. **Depends on:** 820.

### Task 822: action release mode (S)
- **Files.** `apps/action` release mode (the publisher branch for `cli`).
- **Behaviour.** GoReleaser uploads its own archives, so the action never re-uploads them through
  `IReleaseHost.uploadAsset`. The tag triggers `publish-release.yml`.
- **Tests.** A `LocalGitHost` spec: `it('uploads no asset twice for a cli release')`.
- **Commit:** `feat(action): release the cli through goreleaser`. **Depends on:** 821.

### Task 823: support matrix (S)
- **Files.** `docs/targets/support-matrix.md` (regenerated); `tools/generate-support-matrix.spec.ts`.
- **Behaviour.** The CLI's column comes from `cliRefusalRegistry`: the U-1 to U-3 rows are UNCONFIRMED and the
  warn-and-omit rows are labelled as such.
- **Tests.** `node tools/generate-support-matrix.mjs --check`.
- **Commit:** `docs(targets): add the cli to the support matrix`. **Depends on:** 793, 812, 814.

### Task 824: guard and determinism (S)
- **Files.** `tools/check-no-hosted-stainless.mjs` (no change expected); the harness entries that run it and
  `tools/compare-determinism.mjs` on CLI fixtures.
- **Tests.** `check-no-hosted-stainless --sdk-output` on petstore, Spotify and Honcho CLI output; the determinism
  compare is green.
- **Commit:** `test(target-cli): guard hosted names and determinism on cli output`. **Depends on:** 816, 821.

### Task 825: fixture builds (L)
- **Files.** `test/e2e/m10-cli-fixtures.e2e.spec.ts`.
- **Behaviour.** For petstore-v3, Spotify and Honcho, on v1 and on v2 (`enable_v2: true`), stage `go:` and
  `cli: {}`, then run `stainlex build`. Its checks run `go build`, `go vet` and `go test` (the generated tests,
  against F35). Expect exit 0, no `Unsupported/NotYetWritten` and no failed target. A spec that needs
  `--skip-unsupported` for Go uses it, and asserts the cascade.
- **Tests.** Six cases, offline from the seeded cache.
- **Commit:** `test(e2e): build, vet and test the cli for three real specs`. **Depends on:** 815.

### Task 826: conformance end to end (M)
- **Files.** `test/e2e/m10-cli-conformance.e2e.spec.ts`.
- **Behaviour.** `pnpm conformance --target cli` is green on both variants. Every non-pass is a reasoned N/A.
- **Tests.** The report has zero divergences.
- **Commit:** `test(e2e): run cli conformance`. **Depends on:** 819, 825.

### Task 827: F30 acceptance (M)
- **Files.** `test/e2e/m10-f30-acceptance.e2e.spec.ts`.
- **Behaviour.** Appendix §G, rows F30-1 to F30-5, against the scripted server, on v1 and v2. Acceptance 1 uses
  three scripted pages.
- **Tests.** Five named cases, `f30-acceptance-1` to `-5`, plus `it('prints method, URL and status for an API error')`
  (moved from 805, P-5).
- **Commit:** `test(e2e): prove f30 acceptance 1 to 5`. **Depends on:** 825.

### Task 828: structural parity (M)
- **Files.** `test/parity/m10-cli-structure.parity.spec.ts`.
- **Behaviour.** Compare the stainlex CLI for the C-like fixture with the C, L and S pins:
  - the file set (minus hosted files);
  - the global flag names and order (A.4);
  - the goreleaser top-level and block keys (A.28, A.29);
  - the workflow names, against S's set (`ci`, `publish-release`, `release-doctor`) minus hosted files;
  - the script names.
  It reads the pins from the `.cache` and skips with a message when they are not fetched, as the existing parity
  specs do.
- **Tests.** `it('matches the pins layout, flags and release keys')`.
- **Commit:** `test(parity): compare the cli structure with the stainless pins`. **Depends on:** 825, 821.

### Task 829: importer rows (S)
- **Files.** M19's Speakeasy and Fern importer mapping tables (design §7, appendix §E).
- **Behaviour.**
  - `cliName` → `targets.cli.binary_name`;
  - `envVarPrefix` → `client_settings.default_env_prefix`;
  - `packageName` → `targets.cli.options.go_module_path_override`;
  - the rest → a Note;
  - Fern's CLI binary name → `binary_name`, with a Note that the CLI becomes Go.
- **Tests.** Importer specs with each row.
- **Commit:** `feat(migrate): map competitor cli settings into stainlex.yml`. **Depends on:** M19 importer tasks
  (1500–1539).

### Task 830: wiki and docs (S)
- **Files.** `wiki/02-spec/f30-cli-target.md` (dated notes), `wiki/03-stainless-reference/targets/cli.md` (an
  "Open items" note) and `docs/targets/cli.md` (the user page).
- **Behaviour.**
  - F30 notes: colon groups (D203), Linux packages in scope (D207), acceptance 1 on the scripted server, `$client`
    and SSE UNCONFIRMED.
  - cli.md: resolve `--output` (A.15) and `macos: true` without secrets (A.29).
  - The user page covers zero config, flags, formats and release secrets.
- **Tests.** `python tools/verify-wiki.py` (run once by the controller).
- **Commit:** `docs(f30): record the cli target as built`. **Depends on:** 816.

### Task 831: flip to shipped (S)
- **Files.** `src/constants/cli-target.constant.ts` (`releaseState` shipped); `wiki/02-spec/index.md` row (by the
  controller).
- **Tests.** The support matrix `--check`; the harness.
- **Commit:** `feat(target-cli): ship the cli target`. **Depends on:** 823–830.

### Task 832: proof page and self-review (S)
- **Files.** `wiki/07-implementation/phase-3/m10-cli-proof-v1.md`.
- **Behaviour.** First run `pnpm reference:fetch` for C, L and S, then run 828 and **fail if it skipped** (P-4),
  recording the pin commits on the page. Write one row per appendix §G criterion, with the spec and commit that prove
  it. List open U-rows. Do a self-review against the Review focus list.
- **Tests.** Every Review-focus test is named and fails when its fix is reverted (spot-check three).
- **Commit:** `docs(m10): record the cli proof`. **Depends on:** 831.

### Task 833: cross-repo SDK bump (M)
- **Note (2026-12-25, R42, binding):** the CLI's released version is an input of `CliModuleIdentityService` (795). This task
  supplies it to `build` and to the release alike, so that one CLI version always gives one module path (`/vN` from major
  2). A test builds and then releases the same v2 CLI, and asserts that `go.mod` is unchanged.
- **Files.** M10 owns the cross-repo order (S8, seam reconciliation row 23), in `packages/release` and `apps/action`;
  `packages/release/src/services/cli-dependency-bump.service.ts`.
- **Behaviour.** Design §4.4 and D207 R-1. After the Go SDK repo is tagged, open or refresh the CLI repo's release
  PR:
  - a `fix(deps)` commit raises `go_sdk_version` to the tag, which is a patch bump of the CLI's own version line;
  - the action resolves the SDK's two `go.sum` lines once (`go mod download -json`) and fills
    `ITargetWriterContext.dependencyReleases` `IDependencyRelease.goSumLines` (M8 733 fills `version` and leaves
    `goSumLines` empty in `build`);
  - the writer writes them.
  It is never one PR across repos.
- **Tests.** Over two `LocalGitHost` repos: `it('opens a cli release PR after the sdk tag')`; `it('bumps the cli
  patch version only')`; `it('writes the sdk go.sum lines')`.
- **Commit:** `feat(release): bump the cli after each go sdk release`. **Depends on:** 822, M8 733.

### Task 834: release hooks under readonly modules (M)
- **Files.** `packages/release/src/services/goreleaser-hooks.process.spec.ts`.
- **Behaviour.** Build the CLI of the 833 release PR. Serve the sibling SDK tag from a local `GOPROXY=file://`
  directory, with `GOFLAGS=-mod=readonly` and no network. Run the `.goreleaser.yml` before-hooks (`go run
  ./cmd/<bin>/main.go @completion …`, `@manpages`) exactly as written. This catches a missing `go.sum` line (P-2).
- **Tests.** `it('runs every goreleaser before-hook with a whole go.sum')`.
- **Commit:** `test(release): run the cli release hooks offline`. **Depends on:** 833.

### Task 835: vendor hunk survives in a fixed runtime file (S)
- **Files.** `test/e2e/m10-cli-custom-code.e2e.spec.ts`.
- **Behaviour.** D206 R-2. Commit a hunk that appends a request option inside `getDefaultRequestOptions` of the
  generated `cmdutil.go`, the way S does (`cmdutil.go:77-82`). Regenerate after a spec change and assert the hunk
  survives F37's merge. A conflicting hunk is reported, never dropped.
- **Tests.** `it('keeps a vendor auth hunk in cmdutil.go across regeneration')`.
- **Commit:** `test(e2e): keep vendor edits in the cli runtime`. **Depends on:** 816.
