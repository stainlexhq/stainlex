---
id: F4
title: Diagnostics, dated update notes
status: notes
area: core
phase: 1
depends_on: [F4]
stainless_keys: []
---

# F4 diagnostics: dated update notes

These notes continue the [F4 page](f04-diagnostics.md), which is at its page budget. They hold its dated notes and
status notes, moved unchanged and in their original order.

**Note, 2026-11-07 (M2a × M2b integration fix-ups, ruling N6).** `Config/KeyNotApplicable` may also be raised as a **Warning**, at a client option's `send_as_body_param`, when some written method sends its body whole as binary or text: that body is not an object, so the option is never sent there (P1). The key still applies to every other method, so the run is not failed, which an Error would do. The code is D49's; the Warning severity is stainlex's own choice and awaits the user's confirmation ([F10](f10-client-and-environments.md) note of the same date).

**Note, 2026-11-11 (M6 task 550, the M6b diagnostics).** The `Repo/*` (F37), `Release/*` (F38), `Publish/*` (F39) and `Action/*` (F40) rows above are the codes M6b raises; each is Stainlex-only, with the wording and severities fixed in the [M6 design](../07-implementation/phase-2/m6-design-v1.md). `Migration/HostedServiceKey` now also covers the F40 action inputs.

**Note, 2026-11-10 (M3 task 231, D86: the machine-applicable patch).** The gap named in the M1a status
below is built, minimally. Stainlex-only (Beyond Stainless): Stainless documents no patch format (it
names only the language server's quick fixes, [raw 03 §1](../99-method/raw/03-platform-and-workflow.md)),
so the shape is stainlex's own and is never claimed as parity. Names are provisional, pending the
user's confirmation.
- **Shape.** Beside `fix` (unchanged, the human text), a diagnostic carries `patch`: `null`, or
  `{ operations }`, each operation `{ kind, keyPath, value }`. `kind` is `set` (write `value`, adding
  the key when absent) or `remove` (delete the key); `keyPath` uses the config location's key-path
  syntax; `value` is the empty mapping `{}` for a `set` and `null` for a `remove`, the only values any
  fix writes so far. A patch edits the file of the diagnostic's config location, so only a diagnostic
  with one carries a patch. Every operation is idempotent. In `--format json` the key is always printed
  and is additive within result schema v1 ([F42](f42-stainlex-cli.md) note of the same date).
- **Filled only where the edit is mechanical.** Two codes so far: `Config/DefaultApplied` (`set` the
  section to `{}`) and `Config/FatalNotSuppressible` (`remove` the `diagnostics.ignored` entry). Every
  other code prints `"patch": null`. Renames and moves (`Config/Deprecated`, `Migration/DeprecatedTarget`,
  a single-candidate `Did you mean X?`) and spec-file edits need an operation beyond `set` and `remove`,
  and are left for later.
- **Applying.** A plain run applies no patch. `stainlex lint --fix` ([F42](f42-stainlex-cli.md), M5c task 502)
  applies every patch to the config and lints again; the language server
  ([F44](f44-language-server.md), phase 3) and the tests apply one through the config package, which
  edits through the `yaml` document model so comments and key order survive. The printer still
  normalises some formatting away from the edit (a multi-line flow mapping is joined onto one line,
  a flow sequence gains inner spaces, some blank lines between sections go): 11 of the repository's 94
  config files are affected this way; the rest round-trip byte for byte.
- **Acceptance 6** (proposed). For each code that carries a patch, applying it to the config and
  linting again removes exactly that finding and leaves every other diagnostic and every other line of
  the config unchanged: `f4-acceptance-6` in `packages/core/src/fix-patch.acceptance.spec.ts`. With it,
  every F4 criterion passes and the row is ready to flip to `built` at the M3 close.

**Note, 2026-12-23 (M18 task 1333: the `move` operation).** A patch operation may also be `move`: `keyPath` is the key to move and `value` is the destination key path, a string; the key keeps its value and comments, the destination's missing parents are added, and a source already gone changes nothing (idempotent). The first code to carry it is `Model/SharedUsesUnshared`, whose patch moves each model a `$shared` model uses, and what those use, to `resources.$shared.models`; it carries no patch when a model to move is declared by `x-stainless-model` (no config entry). The `--format json` operation `value` schema gains the string form.

**Note, 2026-12-23 (M18 task 1313: the `expand` and `append` operations, ruling Q1 (a)).** Two more operations, both idempotent. `expand` turns the scalar at `keyPath` into a flow mapping that holds it under the key `value` names, so a member written in its short form takes its object form (`retrieve: get /pets/{id}` becomes `retrieve: { endpoint: "get /pets/{id}" }`; a model's key is `openapi_uri`); a mapping already there changes nothing, and a comment after the scalar stays after the mapping. `append` adds the string `value` to the sequence at `keyPath`, adding the key as a flow sequence when absent; a value already listed, or a key holding anything but a sequence (`skip: true`), changes nothing. The first code to carry them is `Unsupported/NotYetWritten`, whose patch for a method or model the config declares is `expand` then `append` of the target to its `skip` list, so two targets' patches on one member compose to `skip: [ python, go ]` in one `lint --fix`. The result schema stays at version 7, which no release has shipped.

**Note, 2026-11-10 (M3 task 231 fix round, ruling OM-5).** In `--format json`, `patch` is printed only
when the diagnostic has one, and the result schema moves to version `2` instead of staying additive
within v1 ([F42](f42-stainlex-cli.md) note of the same date). Removing a key repeated in its mapping
removes every copy. Acceptance 6 also covers removing the only `diagnostics.ignored` entry (it leaves
`ignored: {}`, which raises nothing), and compares every other diagnostic's message and fix too.

**M1a status** (2026-11-02, `in-progress`). Every acceptance criterion passes as a test named
`f4-acceptance-N`: config plan task 5 built the ignore rules (the three `location` forms, stale-ignore
Notes, refusing to ignore a Fatal), and task 1 the catalogue generated from this page. F4 stays
`in-progress` for one gap in a Must-do it owns (ruling M74): today a `fix` is only a suggested
edit; the machine-applicable patch is unbuilt (Must do, Beyond Stainless). `ReadmeExample/TypeCheckFailed` is
[F34](f34-readme-and-repo-scaffolding.md)'s, below.

**M0 status** (2026-10-29, `in-progress`). Rulings G*n* are in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`, R*n* in
`.superpowers/sdd/m0-foundations-plan-v1/progress.md`.
- **Built:** `IDiagnostic`, the collector and its ordering, the JSON form, `--fail-on`, and a catalogue
  of the codes M0 raises. Ignore rules landed in M1a (above). `fail_on` is CLI-only and never a config key ([D39](../06-decisions/decision-log-phase-1.md)).
- **Added to the M0 catalogue:** `OAS/DuplicateKey` (R24) and Stainless's `OAS/NotValid` (R25), both
  Error (`OAS/NotValid` is a Warning for a missing `info.version` alone,
  [D28](../06-decisions/decision-log-phase-1.md)), owned by [F1](f01-openapi-ingestion.md). `Security/SchemeNotFound` (Error,
  [F11](f11-authentication.md)) is raised from M0 for a `client_settings.opts.*.auth.security_scheme`
  naming no scheme in the spec (G44).
- **Deviation (closed in M2c task 133b, 2026-11-08).** M0 did not type-check the README example, so
  it never raised `ReadmeExample/TypeCheckFailed`; the build now type-checks each README block and
  raises it per failing block ([F34](f34-readme-and-repo-scaffolding.md)). Since M1a (G47-I3) the SDK model resolves the example, so `lint`
  and `build` both report one that does not fit: `ReadmeExample/EndpointNotConfigured` (Error),
  `ReadmeExample/UnknownProperty` and `ReadmeExample/MissingParam` (Notes). The M0 exception
  `invalidReadmeExample` is gone.

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 6 pass (`f4-acceptance-1` to `-6`; `-6` is `fix-patch.acceptance.spec.ts`, task 231 and its fix round, ruling OM-4 and OM-5). The minimal machine-applicable patch is the whole of what D86 asked of F4. Renames, moves, any-JSON values, spec-file edits and a `--fix` flag are not phase 1 (OM-4: phase 2, F42 and F44).

**Note, 2026-11-11 (M6 task 543, acknowledging a break; stainlex-own, UNCONFIRMED against Stainless).** A diagnostic's location gains a third part, `surface`, `{ target, symbol }` or `null` like its siblings. `Breaking/SurfaceChanged` and its siblings fill it. The JSON result schema moves to version 3, because the closed v2 diagnostic schema refuses the new key. A break is acknowledged with no new config key: a `diagnostics.ignored.Breaking/SurfaceChanged` entry whose `location` reads `<target>:<symbol>`, for example `typescript:Client.messages.create`, with a `reason` that the rule keeps (`ISuppressionRule.reason`) so the acknowledged break can be reported with it ([F41](f41-breaking-change-detection.md) acceptance 5). The form is told from a spec pointer (it starts with `/`) and a config key path (a quoted token puts a dot or quote before any colon). The symbol must be the owner path the surface reader reports and the surface diff names, compared exactly, with no ancestor matching. An entry keyed on an alias path of the same symbol therefore matches nothing and is reported as `Config/UnusedIgnore`, as is an entry left unmatched once the baseline moves.

**Note, 2026-12-05 (M7 task 636, parity round 1).** A README `pagination` example slot set on an SDK with no paginated
method is a `Config/KeyNotApplicable` **Warning**, not an Error, and the README shows no pagination section: OneBusAway's
committed config sets the slot (`OneBusAway-sdk-config/stainless.yml:247-250`) while every method is
`paginated: false`, and its README at `b90fe1f` has no pagination section, so Stainless builds that config. A `streaming`
slot on an SDK with no streaming method stays an Error (no pin shows it; UNCONFIRMED).

**Note, 2026-12-06 (M5b task 471, the Go codes).** The two stainlex-only Go codes the M5b plan named are catalogued above
and raised: `Go/ModulePathConflict` (task 443, `module-path.service.ts`) and `Go/ConflictingSurfaceOptions` (task 444,
`surface-selection.service.ts`). The Go target also raises `Go/NameNotAllowed` (a Stainless Note), `Test/ValueOmitted`,
`Test/NotWritten` (task 466) and `Unsupported/ReadmeBlockOmitted` (task 467); the names `Test/NotWritten` and
`Unsupported/ReadmeBlockOmitted` are still to be confirmed. The other eight Stainless `Go/*` codes are not raised
([F23 status](f23-go-status.md), the 2026-12-06 corrections).

**Note, 2026-12-23 (M18 task 1365: `lint --fix` says what it changed, design 3 §11.5).** `lint --fix` reports each
patch it applied, one line per patch and every operation kind (`set`, `remove`, `move`, `expand`, `append`): the
patch's operations in words, then the diagnostic's code, for example ``added `readme: {}` (Config/DefaultApplied)``.
A patch that changed nothing is not listed. `--format json` lists them under `applied` (`{ code, description }`),
empty for every other run; the result schema stays version 7 (additive, as `skipped`). See
[F42](f42-stainlex-cli.md).

2026-12-12: five serverless-runner codes added (M16, task 1003).

2026-12-25 (M10, task 793): `CLI/CommandNameCollision`, `CLI/GoModuleUnresolved` and `CLI/DerivedName` added, raised by the CLI target's writer; names provisional (M8 task 731). `CLI/GoVersionTooLow` (R45), `CLI/GoSdkVersionMismatch` (review I2) and `CLI/BinaryNameNotAllowed` (review M1) added the same day.

2026-12-12 (import hardening, the maintainer's ruling on Runscope subtests): `Monitor/UsedCheckUnknown` and `Monitor/UsedCheckCycle` added, raised by the check-file loader for the new `use` step; names provisional.

2026-12-12 (M16 task 1011, review fix round 1): `Monitor/BundleRuntimeMissing` added; `Monitor/LiteralSecret` widened to Warning, Error for `monitor bundle`; the raise sites of `Monitor/BundleScriptUnsupported`, `Monitor/BundleTooLarge` and `Monitor/ImportTargetExists` widened.

2026-12-13 (release 0.1, task 1112): four `monitor setup` codes added, `Monitor/DenoPlatformUnsupported`, `Monitor/DenoDownloadMismatch`, `Monitor/DenoLibraryMismatch` and `Monitor/DenoSetupFailed`, specified on F48; names to confirm (1153).

2026-12-17 and 2026-12-18 (F49, tasks 1404–1418): the `Postman/*` codes added, specified on [F49](f49-postman-collection.md) and raised by `postman setup`, `generate` and `push` (design §2.5, §3; design 2 §4–§6); every name was confirmed by the maintainer on 2026-12-17 and 2026-12-18 and applied in code (see the [names page](../07-implementation/phase-3/f49-postman-names-to-confirm-v1.md)).

2026-12-18 (M17, task 1201): thirteen monitor-gap codes added, specified on F48 (M17 design appendix §E), the rows from `Monitor/HistoryUnwritable` to `Monitor/ConditionUnresolved`; names confirmed by the maintainer on 2026-12-15 (see the [names page](../07-implementation/phase-3/m17-monitor-gaps-names-to-confirm-v1.md)). The appendix's Info for `Monitor/CheckUnconverted` is the catalogue's Note.

2026-12-25 (M19, task 1516): `Migration/LeftoverStainlessFile` added (Error), first raised by the Stainless import's resume check; task 1501 raises it from discovery.

2026-12-25 (M19, task 1501): `Migration/NotMigrated` added (Fatal, Warning for an explicit pointer to a Stainless-named file); discovery now raises `Migration/LeftoverStainlessFile` too.

2026-12-25 (M19, task 1501, follow-up): `Config/WorkspaceFileShadowed` retired. Discovery reads only `.stainlex/workspace.json`, and `Migration/LeftoverStainlessFile` names a `.stainless/workspace.json` beside it (and `Migration/NotMigrated` one alone), so the same file never has two findings.

2026-12-25 (M19, task 1507): the eleven `Import/*` codes added, raised by the importers of `stainlex init` and `stainlex migrate` (M19 design appendix §6.2); `Import/ForeignAnnotationsUnread` is raised by `build`'s extension scan. Names to confirm on the M19 design appendix 2 §15 (`Import/*` or `Migration/Import*`).

2026-12-25 (M11, task 844): each row's "Raised when" is also its code's meaning in the generated catalogue, which `stainlex explain <code>` prints with the code's severities and owner; it prints no fix, because a fix belongs to one diagnostic and not to its code. A blank cell fails `tools/generate-diagnostic-catalogue.mjs`. In the `Migration/HostedServiceKey` meaning, the action's API key input reads "the hosted API key", because the hosted-name guard bans its identifier in product source (phase 3 plan §10 row 26).

2026-12-25 (M11 lane C, finding C-1): `Toolchain/EnvironmentUnavailable` (Error) also reports a Go check of `build --offline` that needs a module or toolchain the module cache lacks; before, the check downloaded it. `--offline` now reaches every process a build or diff starts.

**Dated 2026-12-11 (F48).** The Monitor/* family: the 16 rows at the end of the table above, from the M13 design appendix §E; **dated 2026-12-11 (task 951)** `Monitor/RunscopeRequestFailed` and `Monitor/RunscopeTokenMissing` follow them, raised by the Runscope bucket pull; **dated 2026-12-11 (task 970)** `Monitor/GenerateMethodSkipped` follows, raised by `monitor generate` (the name is provisional, on the names page, task 990). **Dated 2026-12-11 (task 941)** `Monitor/ReportFileUnwritable` follows, raised by `monitor run` when the `--report-file` cannot be written (name provisional, task 990). **Dated 2026-12-11 (final review)** `Monitor/EnvironmentUnknown` follows, raised by `monitor run` pre-flight when a named environment resolves nowhere, instead of falling back to the spec's first server (name provisional, task 990).

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): every diagnostic names what to do and keeps detail behind `--debug` (task 1311), repeated Notes are grouped in every report (1315), `build --skip-unsupported` skips and warns (1313) and a blocked target always exits 1 (1314), the Python and Go check environments report `Toolchain/*` codes (1350, 1354), breaking messages name the change (1361), and a `targets.<t>` key is judged by its owning target at any depth (1337, 1376). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

2026-12-29 (F50, task 1721): thirty `Status/*` codes added, owner [F50](f50-status-page.md), from the status page's design appendix 2 §H; the rest are added by the tasks that raise them.

2026-12-29 (F50, tasks 1707 and 1709): `Monitor/UpgradeStepNeeded` added (Note), raised for a D1 history that has no table for daily files and for one that has no status feed; name to confirm.
