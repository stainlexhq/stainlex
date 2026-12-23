---
id: F41
title: Breaking-change detection
status: in-progress
area: workflow
phase: 2
depends_on: [F20, F35]
stainless_keys: [codeflow.detect_breaking_changes]
open_in_later_phase:
  - criterion: Where results go, the Studio build view
    owner: F43
    reason: the Studio (F43) consumes `stainlex diff --breaking`; it is not built
  - criterion: The compile check for Java, Kotlin, Ruby, PHP and C#
    owner: F24, F25, F26, F27, F28
    reason: each needs its target writer; the key raises Config/NotYetHonoured for them until then
---

# F41 — Breaking-change detection

**Area: workflow · Phase 2 · Stainless parity: full · Free in stainlex (P10); Stainless reserved it for Enterprise**

Stainlex is an open-source SDK generator that rebuilds Stainless and reads an unchanged `stainless.yml`
natively. This feature tells an SDK owner, before release, **whether a regeneration would break code
their users have already written**. It keeps Stainless's definition of "breaking" — the previous SDK's
public-API tests no longer compile against the new SDK — and adds a precise surface diff that names each
change ([P2](../01-principles/principles.md)).

**Must do**
- **Enable.** `codeflow.detect_breaking_changes: true` turns detection on for every SDK target
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- **The compile check (Stainless's mechanism).** Take the generated public-API tests from the baseline:
  the `breaking-change-baseline` tag if present, else the release branch. Place them against the new
  output and run the target's type-check step. Any failure is a probable breaking change, reported with
  the failing test and symbol ([breaking-change detection](https://www.stainless.com/docs/enterprise/breaking-change-detection/),
  [anthropic-sdk-python](https://github.com/anthropics/anthropic-sdk-python) `scripts/detect-breaking-changes`).
  The type-check step per target:

| Target | Check |
|---|---|
| TypeScript | `tsc --noEmit` |
| Python | pyright and mypy |
| Go | `go vet` and `go build` of the test package |
| Java / Kotlin | compile the test source set |
| Ruby | Sorbet over the RBI signatures, and the RBS checker |
| PHP | PHPStan |
| C# | build the test project |

- **The surface diff (Beyond Stainless).** Compare the old and new SDK model public surface and classify each
  change: removed or renamed method, type, field or error class; parameter made required; type narrowed;
  enum value removed; default behaviour changed. This names the change even where a test happens not to
  cover it. Additive changes (new optional parameter, new method, new enum value under open enums) are not
  breaking.
- **Where results go.**
  - The preview PR comment ([F40](f40-preview-builds-and-ci.md)).
  - The release PR: a detected break marks the release breaking, so from `1.0.0` it bumps major
    ([F38](f38-versioning-and-release.md)).
  - The Studio's build view ([F43](f43-studio.md)) and `stainlex diff` ([F42](f42-stainlex-cli.md)).
  - A generated `detect-breaking-changes` CI workflow that works on any forge.
- **Acknowledgement.** An owner can accept a detected break with a reason, recorded in the release PR,
  so a deliberate break is declared rather than silent.
- **Migration use.** The same compile check against the last Stainless build is the output-parity proof
  of [F46](f46-stainless-migration.md) and [output parity](../04-migration/output-parity.md). Parity is
  judged on the public surface ([D15](../06-decisions/decision-log.md)).

**Stainless behaviour honoured**
- The definition, the baseline and the compile mechanism, as above. Stainless ran it only in CI, only on
  GitHub, with Studio support "planned", and only on Enterprise. Stainlex runs it locally, in any CI and
  in the Studio, free ([P10](../01-principles/principles.md)).
- References: [repo and release](../03-stainless-reference/repo-and-release.md),
  [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md),
  [key mapping — config](../04-migration/key-mapping-config.md).

**Out of scope**
- Detecting breaks in custom code; only generated public surface is compared.
- Wire-level API breaks in the spec itself (for example a changed response status); those are diagnostics
  ([F4](f04-diagnostics.md)) where they affect the SDK.

**Evidence**
- https://www.stainless.com/docs/enterprise/breaking-change-detection/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-python (`ci.yml`, `scripts/detect-breaking-changes`), retrieved 2026-10-28.
- Notes: [raw 06 §16](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §5](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. Renaming a model in the config is reported as breaking by both the compile check and the surface diff,
   naming the old and new type.
2. Adding an optional parameter is reported as not breaking.
3. On an SDK at `1.3.0`, a detected break turns the next release PR into `release: 2.0.0` and lists the
   break in its body.
4. Detection runs offline with `stainlex diff --breaking` and gives the same result as in CI.
5. An acknowledged break no longer fails the check and appears in the release notes with its reason.

## Dated notes

**2026-11-11, the surface diff leans toward breaking (controller ruling ON-29).** The neutral surface
model records no input or output direction: it cannot tell a request type from a response type. The
TypeScript compatibility rules (task 536) therefore err toward `breaking`, because a missed break costs
users and a false positive costs one acknowledgement. The three leans are:

- **A new required property is `breaking`.** A request type breaks callers when it gains one; a response
  type may gain one harmlessly.
- **A widened type is `breaking`.** A request type may gain a union member harmlessly; a response type
  may not.
- **A required property made optional is `breaking`.** A reader may now see `undefined`.

Each lean is stainlex-own and UNCONFIRMED against Stainless, whose own check compiles the old
public-API tests and sees only what those tests use. A new optional property, a new method and a new
optional parameter stay additive; a renamed parameter stays neutral.

**Note, 2026-11-11 (M6 task 537, ruling ON-31).** The Python surface reader writes type text with `ast.unparse`, whose
output can differ between Python minors. Its golden hashes (`test/fixtures/surface/python/*.surface.sha256`) are
therefore generated and checked with one interpreter: the uv-managed CPython 3.13.5, resolved by
`uv python find 3.13.5 --offline` and installable in CI by setup-uv on every OS. The golden test fails, naming that
command, when it is absent. One run reads a base and a head with a single interpreter, so a diff never mixes versions.
The 3.9 and 3.14 pair is the M5a runtime matrix for generated SDKs, not the reader's interpreter.

**Note, 2026-11-11 (M6 task 539).** The Go surface reader writes type text with `go/printer`, whose output can differ
between Go releases. Its golden hashes (`test/fixtures/surface/go/*.surface.sha256`) are therefore generated and
checked with Go 1.27.3 (`goGoldenToolchainVersion`, next to the reader). The golden test fails, naming the installed
and the pinned version, when `go` on the path differs. The reader is a standard-library-only program run with
`go run` and `GOPROXY=off`, so it downloads no module; one run reads a base and a head with a single toolchain. It
reads syntax only (`go/ast`), so an interface is sealed when it has an unexported method of its own or of an embedded
interface of its package, which is what the "sealed interface" additive rule needs.

**Note, 2026-11-11 (M6 task 539, fix round 1).** Field optionality follows the two Stainless Go generations
(f23-go): a `param.Opt[T]` field is optional; a v1 `param.Field[T]` field is optional unless its `json` tag says
`required`; any other field is optional when its `json`, `query`, `header` or `path` tag says `omitempty` or
`omitzero`. The files read are those `go build` selects for linux/amd64 with cgo off, on every host: other GOOS/GOARCH
file-name suffixes and unsatisfied `//go:build` lines (`ignore` included) are left out, a custom tag counts as unset,
so an API declared only on another platform is not in the surface. Two declarations of one name that remain raise
`Breaking/SurfaceUnreadable` naming the second file.

**Note, 2026-11-11 (M6 task 540, ruling ON-34).** The Go compatibility rules apply ON-29 only where a struct's shape
shows it is input: a new required field is `breaking` on a params struct (one whose fields in the head include a
`param.Field[`, a `param.Opt[` or a field the reader marked optional through `omitzero`/`omitempty`) and `additive` on
any other struct, since a response struct carries plain `json` tags and would otherwise flag every release. This
supersedes the task brief's "a new struct field is additive" for required fields on params structs. Residual cost: a
params struct with no wrapper or optional field at all is judged as a response struct. Stainlex-own and UNCONFIRMED
against Stainless. A new optional field stays additive on every struct.
**Note, 2026-11-11 (M6 task 545).** `codeflow.detect_breaking_changes: true` writes `.github/workflows/detect-breaking-changes.yml`
and `scripts/detect-breaking-changes` into each TypeScript, Python and Go SDK, from the shape observed in three Stainless
SDKs ([breaking-change-observed-v1](../03-stainless-reference/breaking-change-observed-v1.md) sections 2, 3 and 8): one
job on pull requests into `main` or `next`, fetch depth of the commit count plus one, the base SHA as the argument, the
base's own copy of the script, and a script that restores the base's public-API tests and compiles them without running
them. The actions carry the tags observed (`checkout@v6`, `setup-node@v3` with Node 20, `setup-uv@v5` with uv 0.10.2,
`setup-go@v5` with `go-version-file`); those files carry no SHA, so none is pinned. Stainlex-own, UNCONFIRMED: the fork
guard, the argument guard, the pyright-only Python check, `go vet` in the Go check, the package manager's own setup for
TypeScript, and no Python public-symbol script (`stainlex diff`, task 544, takes that job). A target with no compile check
yet (Java, Kotlin, Ruby, PHP, C#) writes neither file.

**Note, 2026-11-11 (M6 task 545, fix round 1).** This corrects and extends the task 545 note above.
- A target with no compile check yet (Java, Kotlin, Ruby, PHP, C#), with the key on, writes neither file and raises
  `Config/NotYetHonoured` (Warning, naming the key and the target) once per such target. The silent skip the note above
  describes was wrong: P1 forbids ignoring a key.
- Recorded divergence: Stainless's Python workflow also runs a `griffe` public-symbol script before the test check
  ([breaking-change-observed-v1](../03-stainless-reference/breaking-change-observed-v1.md) section 4). Stainlex omits
  it and compares surfaces through `stainlex diff`; task 544 wires `stainlex diff --breaking` into the generated
  workflow.
- UNCONFIRMED, stainlex-own: the TypeScript script restores the whole `tests` directory, where Stainless's lists
  eleven test files by hand. The `actions/checkout@v6` tag is UNCONFIRMED for TypeScript, as the evidence marks it;
  every action is pinned by a mutable tag, and SHA pinning is a later stainlex choice.

**Note, 2026-11-12 (M6 task 547, controller ruling I3).** The Python and Go F41 end-to-end cases run the baseline compile check
on real SDKs, which needs pyright (Python) and the dependency module cache of the Go SDK. `STAINLEX_E2E_TOOLCHAINS=1` makes a
missing one fail the suite, naming the fix (a pyright install for the golden CPython, or `go mod download` / the M5b Go seed).
Without it the two cases skip, and the skip title names the blocker and its owner (pyright pending the user's toolchain install,
M5a; the Go module cache, the M5b seed). Stainlex-own test policy, not a Stainless behaviour.

**Note, 2026-11-12 (M6a close, task 548): status and open items.** M6a built the surface diff, the baseline compile check,
acknowledgement and `stainlex diff --breaking` ([F42](f42-stainlex-cli.md)) for TypeScript, Python and Go, with the
generated workflow and the acceptance specs of tasks 546 and 547. Acceptance 1, 2, 4 and 5 hold on those three
targets (acceptance 5 up to the release-note input: an acknowledged break is listed with its reason in `diff --breaking`
and feeds the `BREAKING CHANGE` footer). The page is `in-progress`, not `built`, because acceptance 3 (the release PR bump,
M6b through [F38](f38-versioning-and-release.md)), the preview PR comment and Studio view of "where results go" (F40, F43)
and the compile check for the five targets with no writer are open; they are the `open_in_later_phase` entries above.
Per ON-38, `stainlex diff --breaking` runs in the config repo's CI through the F40 action, while the generated SDK-repo
workflow keeps only the baseline compile check.

**Note, 2026-11-12 (M6a close, task 548): the surface is read from emitted code.** This supersedes the "SDK model public
surface" wording in the *Beyond Stainless* bullet above. The `@stainlex/surface` package reads each target's public
surface from the code stainlex emits, not from the SDK model: TypeScript through the compiler API, Python through a
stdlib `ast` script on the pinned CPython 3.13.5 (ON-31), Go through a `go/ast` program on Go 1.27.3. What users compile
against is the emitted code, so the diff sees renames and signature changes the model cannot. The SDK model is still
diffed separately (task 542) to name the config-level cause. Alias handling and the per-language compatibility rules are
in the ON-29 and ON-34 notes above.


**Note, 2026-11-21 (M6b task 578): acceptance 3 and 5 in the SDK repository.** F41's findings stay in the
config repository's build, so the release PR recomputes them offline: `ReleaseBreakDetectionService`
(`@stainlex/release`) writes the SDK repository's tree at the last released tag and at `next` out of git,
reads both surfaces with the target's reader, keeps the `breaking` changes, and gives each the reason of
the `diagnostics.ignored` entry at `<target>:<symbol>` that acknowledges it (or none). The release PR lists
them and, from `1.0.0`, bumps major for them ([F38](f38-versioning-and-release.md) note of 2026-11-21).
`test/e2e/m6-f38-release.e2e.spec.ts` proves acceptance 3 (a break at `1.3.0` gives `release: 2.0.0`
listing it, on the scripted GitHub API) and 5 (an acknowledged break passes `diff --breaking`, and its
reason reaches the `BREAKING CHANGE` footer, the PR body and `CHANGELOG.md`) on TypeScript. Stainlex-own,
UNCONFIRMED: only the surface diff runs in release mode, not the baseline compile check, which needs the
target's toolchain. Acceptance 3 stays open in the front matter, dated 2026-11-21: the e2e drives the services directly, and
the release-mode wiring lands in task 591, which must also raise a Warning naming a target with no surface
reader and saying detection did not run, never passing no breaks as if it had.

**Note, 2026-11-22 (M6 task 591 fix round 4).** The action's release mode detects the release PR's breaks with task 578's `ReleaseBreakDetectionService`, through the target's surface reader (TypeScript, Python or Go; `node` reads as `typescript`), from the manifest version's tag against `next` ([F38](f38-versioning-and-release.md), note of 2026-11-16). When detection cannot run, it raises `Breaking/DetectionNotRun` (Warning) naming the target, never a silent empty list: the target has no surface reader, or the repository has no tag for the manifest's version.

**Note, 2026-11-16 (M6-H): the baseline's release branch.** With no `breaking-change-baseline` tag, `diff --sdk-repo` baselines a
target against its release branch as [F38](f38-versioning-and-release.md) orders it: `targets.<target>.publish.release.branch`
from the head side's config, then `production_repo`'s `#branch`, then `main` (`resolveReleaseBranch`). It was `main` for every
target before.

**Note, 2026-11-28 (M6 task 598): two open entries close.** Task 591 (merged `ba9755e0`, fix round 3 wiring the real `ReleaseBreakFinderService`) makes the action's `release` mode detect the release PR's breaks, so acceptance 3 holds in the product path as well as in the e2e. Task 587 (merged `483050fd`) puts F41's result in the preview comment, byte-equal to `stainlex diff --breaking` (`f41-acceptance-4`), so the PR-comment half of "where results go" is built too. The front matter drops the 591 entry and narrows the other to the Studio view. The compile check for Java, Kotlin, Ruby, PHP and C# stays open. Python and Go breaks are read by their surface readers (539, 547) in release mode, but only a TypeScript SDK reaches a release until task 520.

**Note, 2026-12-23 (M18 tasks 1352, 1354, 1356).** `diff --breaking` type-checks Python with the pinned pyright from the
cached check environment `build` uses ([F22](f22-python.md), [F35](f35-tests-and-mock-server.md)), with `--pythonpath` set to
its venv, never a `pyright` on `PATH`; the environment is the head SDK's, held until the check ends. `diff --offline` has
`build --offline`'s semantics: only a cached environment, and a cold cache is a `Toolchain/EnvironmentUnavailable` Error. A
missing uv, npm or failed install stops the check with the reason alone (no "written but not checked" Warning). Before any
baseline check the environment imports `pytest`, `respx` and `pytest_asyncio`; a missing one is one
`Toolchain/TestDependencyMissing` Error and the check is not run, instead of one `Breaking/BaselineTestFailed` per test.
`Breaking/BaselineTestFailed` is now one Error per test file (the file, then each failing symbol), for every target, so a
TypeScript or Go break that fails several tests in one file reports fewer diagnostics than before. Stainlex-own, UNCONFIRMED.

---

**Depends on:** [F20](f20-target-contract.md), [F35](f35-tests-and-mock-server.md)
**Applies:** [P2, P6, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
