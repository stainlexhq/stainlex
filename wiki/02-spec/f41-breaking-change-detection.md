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

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature tells an SDK owner, before release, **whether a regeneration would break code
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
  enum value removed. This names the change even where a test happens not to
  cover it. A changed timeout or retry default is named too, in `stainlex diff`, the preview comment and the release PR,
  and is no break ([D273](../06-decisions/decision-log-phase-2-close.md)). Additive changes (new optional parameter, new method, new enum value under open enums) are not
  breaking.
- **Where results go.**
  - The preview PR comment ([F40](f40-preview-builds-and-ci.md)).
  - The release PR: a detected break marks the release breaking, so from `1.0.0` it bumps major
    ([F38](f38-versioning-and-release.md)).
  - The Studio's build view ([F43](f43-studio.md)) and `stainlex diff` ([F42](f42-stainlex-cli.md)).
  - A generated `detect-breaking-changes` workflow for GitHub. The script it calls runs in any CI
    ([D273](../06-decisions/decision-log-phase-2-close.md)).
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

**Note, 2026-12-23 (M18 task 1360, H-22 (a), D153): breaking changes are judged by position in every target.** This
supersedes the ON-29 note's three leans and narrows the ON-34 note, wherever a position is known.
- **The sidecar.** Each writer records, in `.stainlex/surface-positions.json` beside its output (a JSON object from a
  surface path to `request`, `response` or `both`), the side of the wire each data declaration it writes sits on: a
  declared model at its wire use (a model with a request twin, such as TypeScript's `PetStatusParam` or Python's
  `OwnerParam`, is `response` and the twin `request`), a method's params type `request`, its response types
  `response`, Go's enum constants and nested types with the form that declares them (named from the SDK model through
  the Go writer's own naming calls; fix round 1), and TypeScript's
  resource-namespace aliases (`Acme.Pets.Pet`). The reader gives every symbol its own entry, else its owner's, else
  its enclosing declaration's. A symbol with none (a runtime class, a method, any symbol of an SDK with no sidecar,
  such as a Stainless-generated baseline) is judged as `both`; a callable's parameters are judged as `request` and its
  return type as `response` (ruling Q1 (a)). The file travels with the output because the release flow reads git
  trees (`ReleaseBreakDetectionService`).
- **The policy** (`packages/surface`, `position-policy.ts`), shared by TypeScript, Python and Go, whose rules keep only
  language facts (a TypeScript union's members, a Python `Literal`'s values, a Go enum constant's type): a request
  value that accepts more (a union member or enum value added, made optional, made nullable) is additive and one that
  accepts less (removed, made required, made non-nullable, a new required property) breaking; a response value that
  promises less is breaking and one that promises more additive; `both` takes the stricter. An enum the spec declares
  is closed, Go's open string type included (ruling Q3 (a)). A type text with no alternatives (an untyped Python
  parameter) changed is breaking.
- **Checked against oasdiff** (read 2026-12-23): <https://github.com/oasdiff/oasdiff/blob/main/docs/NULLABILITY.md>
  (a response schema that becomes nullable is an error; a request schema that becomes nullable is info,
  `request-property-became-nullable`; a request schema that stops being nullable is an error,
  `request-property-became-not-nullable`), <https://github.com/oasdiff/oasdiff/blob/main/docs/EXTENSIBLE-ENUM.md> (a
  value added to an open enum in a response, or removed from one in a request, is info),
  <https://github.com/oasdiff/oasdiff/blob/main/docs/WHAT-IS-BREAKING.md> (adding a required request property is
  breaking), and the levels of <https://github.com/oasdiff/oasdiff/blob/main/docs/BREAKING-CHANGES.md> (error,
  warning, info). Paraphrased; oasdiff's per-check list (`oasdiff checks changelog`) was not run. **One divergence:**
  oasdiff rates a value added to a closed enum in a response (`response-property-enum-value-added`) a warning, a
  break it cannot confirm; stainlex calls it breaking by the maintainer's ruling Q3, because a generated SDK's closed
  enum type (a TypeScript union, a Python `Literal`, a Go type whose `IsKnown` lists its values) does reject it.
- **Verdicts that change** (release notes say so, design 3 §13): a value added to a request-side enum or union in
  TypeScript (`PetStatusParam`, SC 10g) is additive, no longer breaking; a response field made required (SC 10i,
  `Pet#owner`, in TypeScript and Python) is additive; a new required property of a response-only type is additive;
  a request field made optional is additive; Python's added `Literal` value on a response or both-sided type (SC 10g,
  `types.PetStatus`, used on both sides) is breaking, no longer additive, and so is one where no position is recorded;
  a widened parameter type is additive and a widened return type breaking in TypeScript; a Go enum value added to a
  response or both-sided enum (`PetStatusReserved`) is breaking, no longer additive. A Go struct field with no
  recorded position keeps ON-34's reading: a params struct is a request, any other struct a response.
- **Verdict changes the rule table implies** (also for the release notes): a widened request union that is not a
  `Literal` (a Python parameter or request field gaining a member) is additive, no longer breaking; a narrowed return
  type (TypeScript or Python) is additive; a value removed from a response `Literal` or union, and a response field
  made non-nullable, are additive; a request field made nullable is additive; a Go required field added to a struct
  recorded `both` is breaking, where ON-34 called a non-params struct's additive. A type that moved between sides
  (recorded `request` in the base and `response` in the head, or the reverse) is judged as `both`, the stricter.
- **Parity.** `test/e2e/m18-breaking-parity.e2e.spec.ts` replays the product evaluation's spec-change cases (SC
  10a-10i3, its baseline copied to `test/fixtures/breaking-parity` with the go target added) and requires one verdict,
  breaking or not, per change in every target that shows it; a target where a change does not show is listed with
  its reason (ruling Q4 (a)): 10d, 10e2 and 10i in Go (a required query parameter, the `retrieve`-to-`get` rename and
  a response field made required change no Go name or type), 10i2 in Python and Go (the field already admits `None`;
  a Go string has no nil), and 10i3 in Go, which does not write that head yet (F23), so the case runs without it.
  10b2's new endpoint returns an object rather than the evaluation's array of strings, which Go does not write yet.
  Stainlex-own, UNCONFIRMED against Stainless, whose own check compiles the old public-API tests.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): `diff --breaking` type-checks Python with the pinned pyright and checks its prerequisites first (tasks 1352, 1354), `diff --offline` works without the network (1356), one position-aware policy judges every target (1360) and the messages name the change (1361). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

**Note, 2026-12-28 (a new resource is additive).** Adding a resource gives the client class, and adding a sub-resource gives
its parent's class, a property with no recorded position. TypeScript and Python judged it as `both`, so as a new required
request property: `breaking`. It is now `additive`, because the SDK creates the client and its resources and no caller
supplies them. TypeScript: any new member of a class, since data types there are interfaces and type aliases. Python: a new
property with methods below it (`Library#reviews` with `Library.reviews.list`), since a `TypedDict` a caller builds is a
class too. Go was right already (ON-34). Removing a resource or a sub-resource stays `breaking` in all three. The
`resource-` cases of `m18-breaking-parity` hold this.

**Note, 2027-01-01: every line examined.** Each line this page owns has a test, in the
[proof of F39 and F41](../07-implementation/phase-2/f39-f41-proof-v1.md), which also lists what is not decided.
- **Acceptance 1 to 5 run on Python and Go** (`test/e2e/m6-f41-breaking-python-go.e2e.spec.ts`), and a proxy there shows that
  `diff --breaking` asks nothing of the network. The compile check of a broken Python SDK had never run end to end before.
- **Faults mended.** A Go SDK got no `detect-breaking-changes` workflow, though the task 545 note says it does. A Python SDK on Rye got one
  that could only fail, because it looked for pyright with uv: it uses Rye now. A Go type under a new name was reported as removed and added;
  a type that names itself in its own members now pairs as a rename in every language.
- **A changed timeout or retry default** is no break, and is shown where people decide
  ([D273](../06-decisions/decision-log-phase-2-close.md)): `changed default client.timeoutMs: 60000 to 30000`, in `stainlex diff`, in the
  preview comment and, new, in the release PR, which reads it from the messages of the generated commits.
- **Corrections to the text above.** Python's check is pyright alone: mypy leaves the tests out. The generated workflow is
  GitHub's; its script runs in any CI, and the guide [in any CI](../../docs/cli/guides/breaking-changes-in-ci.md) has a job for GitLab, which
  was not run on GitLab. The `cli` target is not compared.

---

**Note, 2027-01-01 (F46 plan, T2 and T5): two differences of writing that are none of the API.**
- **Go:** the reader writes the empty interface as `any` wherever it writes a type. `interface{}` is the same type by its older
  name, so the change is no longer reported (D120's 7 rows). Any other interface, and a value such as the text `"interface{}"`,
  stays as written. `knock-go-1.5.0.surface.sha256` changed for its 105 `interface{}` and nothing else (the old canonical JSON with
  that one replacement is the new one, byte for byte); hypeman-go's hash did not move.
- **Python:** the reader follows a resource that the client declares as an annotated attribute (`orders: orders.OrdersResource`),
  as it follows a property. Before, each of that SDK's methods counted as added. Only a class with `SyncAPIResource` or
  `AsyncAPIResource` among its bases is followed, so a model's field is none. Both pinned hashes hold.

Specs: `go.surface-reader.spec.ts`, `python.surface-reader.spec.ts`.

**Depends on:** [F20](f20-target-contract.md), [F35](f35-tests-and-mock-server.md)
**Applies:** [P2, P6, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
