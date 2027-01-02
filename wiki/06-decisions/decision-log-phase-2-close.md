---
title: Decision log — phase 2, close
count: 22
date: 2026-12-08
---

# Decision log — phase 2, close

These are the decisions about **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration, taken to close phase 2: the user's rulings on the
`python tools/check-phase-gate.py --closing 2` triage. They continue the numbering of
[decision log — phase 2](decision-log-phase-2.md), which ends at D113 and is at its page budget.

The triage labels (B-1 to B-9) are the M7 close ledger's. Each entry names its label, so the ledger and the
pages can be read against each other.

- **D114** re-owns the second half of F20 acceptance 4 to phase 3 (B-1, 2026-12-06).
- **D115** accepts task 499's local run as F21's Node 20 and Deno matrix run, with the Deno reconnect row in phase 3
  (B-2, 2026-12-06).
- **D116** moves F22's and F23's writer gaps with no evidence to phase 3 and flips both pages to `built` (B-3,
  2026-12-06).
- **D117** accepts success criterion 7, the lumaai release and the Python preview pack as F37, F38 and F40's Python and
  Go evidence (B-4, 2026-12-06).
- **D118** closes F46 acceptance 4 on hypeman-ts, lumaai and hypeman-go (B-5, 2026-12-06), and **D119** settles the
  Python and Go regenerations on a pinned-shape patch 07 (B-6, 2026-12-06).
- **D120** accepts onebusaway-go's 7 check 2 rows as a measured runtime-generation difference (B-7, 2026-12-06).
- **D121** records success metric M4 as not met at phase 2 (B-8, 2026-12-06).
- **D122** judges the 1021 config-input rows only on the rules a real config can trigger (B-9, 2026-12-06).
- **D123** keeps the config-branch build's no-push rule and moves the fresh-runner merge to phase 3 (2026-12-08).
- **D124** re-owns hypeman-ts's 73 check 2 rows to phase 3 (2026-12-08).
- **D125** keeps the G2 already-failing rule for a parent that fails only on environment errors; the fix is phase 3 (2026-12-08).
- **D126** accepts the local parity run as the parity check when CI cannot fetch the archived Anthropic spec (2026-12-08).
- **D127** is the phase 2 sign-off, **signed by the user** on 2026-12-09 (drafted 2026-12-08).
- **D128** relicenses stainlex under AGPL-3.0-or-later, with a generated-output exception (2026-12-08).
- **D275 to D279** (the owner, 2027-01-02) settle what the move from Stainless has to prove: how many Go SDKs success metric M4 asks for (D275),
  which check it counts (D276), the added optional arguments of a newer runtime (D277), Anthropic's SDKs (D278) and the four rare breaks (D279).

---

### D114 — F20 acceptance 4, second half: phase 3

The user's decision (2026-12-06), on M7 close triage B-1.
- The second half of [F20](../02-spec/f20-target-contract.md) acceptance 4, "only the stainlex-defined Go edition
  introduces the 60 s default", is re-owned to **phase 3**.
- It is the half that M5 design decision 5 left open
  ([M5 design](../07-implementation/phase-2/m5-design-v1.md)): no stainlex edition naming scheme exists, and minting
  one is an F3 design.
- The first half is met (M5b task 470): no Go edition writes a default timeout.

### D115 — F21 acceptance 1: task 499's run is the matrix run

The user's decision (2026-12-06), on M7 close triage B-2.
- The local run of M5c task 499 (2026-11-10, Windows) is accepted as the matrix run for the Node 20 and Deno part of
  [F21](../02-spec/f21-typescript.md) acceptance 1 ([F21 status](../02-spec/f21-typescript-status.md)).
- **Node 20, 118 of 120.** The 2 failing rows, `f14-websocket-browser-exchange` and `-reconnect`, are the floor:
  Node 20 has no global `WebSocket` (it arrives in Node 22), and Node 20 is the D96 floor.
- **Deno, 119 of 120.** The one failing row, `f14-websocket-browser-reconnect`, goes to **phase 3**. Its cause is not
  found (UNCONFIRMED).
- **Not covered by the ruling: Bun.** Task 499 did not run Bun (not installed). Bun's record is still CI run 4,
  120 of 120 on Bun 1.4.4 under the old Node 18 floor. No Bun run on the Node 20 floor is recorded.

### D116 — F22 and F23: gaps with no evidence go to phase 3; both are `built`

The user's decision (2026-12-06), on M7 close triage B-3.
- A writer gap that no pinned Stainless SDK shows is re-owned to **phase 3** on [F22](../02-spec/f22-python.md) and
  [F23](../02-spec/f23-go.md), with its refusal or diagnostic kept ([P1](../01-principles/principles.md)).
- **F22 moves to `built`.** **F23 moves to `built`** once task 520-G shipped the Go writer, which it has
  ([F23 notes](../02-spec/f23-go-notes.md), update of 2026-12-06; 457-E and Go round 4d are merged too, `1ac6430b` and `4f41c32c`).
- Two owners the regenerations surfaced:
  - **`deprecated: true` on an operation.** Python writes nothing for it, and Go writes no method deprecation (it raises
    `Unsupported/BehaviourNotWritten`, a Warning). No pinned Python or Go SDK shows a deprecated operation's marker.
    Owner: **phase 3**.
  - **A scalar header parameter.** Python and Go refuse it (`Unsupported/NotYetWritten`). No pin shows one, so the
    refusal stays. Owner: **phase 3**.

### D117 — F37, F38 and F40 on Python and Go: the evidence accepted

The user's decision (2026-12-06), on M7 close triage B-4.
- For [F37](../02-spec/f37-custom-code-preservation.md), [F38](../02-spec/f38-versioning-and-release.md) and
  [F40](../02-spec/f40-preview-builds-and-ci.md) on Python and Go, three things are accepted as the evidence:
  - success criterion 7 (`m6-success-criterion-7.e2e.spec.ts`, and `m7-releases-flow.e2e.spec.ts` on the adopted
    fixtures, its Go leg on the full path);
  - the lumaai-python release continuation from 1.18.2 (task luma-release);
  - the Python preview pack (`m6-action-preview-python-pack.e2e.spec.ts`).
- The per-acceptance Python and Go matrix (acceptance 1 to 5 of each page, run per target) goes to **phase 3**.

### D118 — F46 acceptance 4 closes on three fixtures

The user's decision (2026-12-06), on M7 close triage B-5.
- [F46](../02-spec/f46-stainless-migration.md) acceptance 4 (the next release PR continues from the manifest version)
  closes on **hypeman-ts** (task 642), **lumaai-python** from 1.18.2, and **hypeman-go** from 0.21.0 (task go-regens).
- **onebusaway-python is not applicable**: its pinned tree holds no release-please files, so there is no manifest to
  continue from.

### D119 — The regenerations: a pinned-shape patch 07, and hypeman-go for Go

The user's decision (2026-12-06), on M7 close triage B-6.
- Python's regenerations take a patch 07 variant with a shape a pin shows: an optional boolean query parameter
  (`spec-patches/python/07-add-optional-query-flag.yml`) in place of the shared scalar header. The header refusal
  stays, owned by phase 3 (D116).
- Go's regenerations run on **hypeman-go**, with the same variant.
- **Result** (tasks patch07 and go-regens round 2): hypeman-ts, lumaai-python and hypeman-go each build **10 of 10**
  with **0 custom lines lost**. Patch 09's conflict opens one pull request on all three, merged keeping the custom side
  and landed by the next build ([F46](../02-spec/f46-stainless-migration.md),
  [parity report v2](../07-implementation/phase-2/parity-report-v2.md) section 4).

### D120 — onebusaway-go's 7 rows: a measured runtime-generation difference

The user's decision (2026-12-06), on M7 close triage B-7.
- onebusaway-go 1.16.0 (tier C) is `[0, 7, 0]`. Its 7 check 2 rows are accepted as a **measured
  runtime-generation difference**.
- They are one cause: every pinned v1 runtime spells the empty interface `interface{}` in the client's request
  methods and `option.WithJSONSet`, and every v2 runtime spells it `any`. The split follows the runtime generation,
  not the release date ([parity report v2](../07-implementation/phase-2/parity-report-v2.md) section 3;
  citations in `go-parity-expectations.ts`).
- **Owner:** a phase 3 re-check.

### D121 — Success metric M4 is not met at phase 2

The user's decision (2026-12-06), on M7 close triage B-8.
- [Success metric](../00-orientation/success-metric.md) M4 (0 public-API test failures for at least three reference
  SDKs per v1 language) is recorded **not met at phase 2**, and re-owned to **phase 3**.
- **The counts** (tier A fixtures, from the `*-parity-expectations.ts` files at `566c6af6`; qualifying means zero
  failures on all three checks, [parity report v2](../07-implementation/phase-2/parity-report-v2.md) section 4):

  | Language | Tier A present | Qualifying | Why short |
  |---|---|---|---|
  | TypeScript | 3: hypeman-ts, isaacus, grid | 0 | isaacus and grid are refused by later-phase keys (D107); hypeman-ts is `[0, 73, 1]`, its check 3 row phase 3 (D108) |
  | Python | 3: lumaai, isaacus, honcho | 0 | isaacus and honcho are D107; lumaai `[0, 10, 0]` closes F22 acceptance 3 by D109's ruling, not by zero |
  | Go | 1: hypeman-go | 0 | no other Go SDK reaches both hashes (ON-12); hypeman-go is `[0, 0, 1]`, its check 3 row phase 3 (D108) |

- **The anthropic baselines do not count toward M4.** anthropic-sdk-typescript and anthropic-sdk-go are tier B
  (derived config), which counts on check 1 only. They are phase 3 by D111 and D112.

### D122 — The 1021 config-input rows: judged on the real-config rules

The user's decision (2026-12-06), on M7 close triage B-9.
- The pass condition of the 1021 config-input rows (each rule at 0) is judged only on the rules a real config can
  trigger. Task 640 ran the 13 rules on hypeman-ts's real config
  ([M3 parity report](../07-implementation/phase-1/m3-parity-report-v1.md) section 10).
- The **7 rules** that name something only Anthropic's private config has go to **phase 3**
  (`notApplicableConfigInputRules` in `test/parity/config-input-rules.ts`).
- With the H5 fix (2026-12-06) the last fix row is cleared and `config-input-fix-rows.ts` is empty, so the condition is
  met on the other 6 ([output parity, 2](../04-migration/output-parity-2.md)).

### D123 — The config-branch build pushes nothing: the fresh-runner merge goes to phase 3

The user's decision (2026-12-08).
- The action's `build` mode on a config branch pushes nothing (the 569-W refusal). So a later `merge` run on a fresh
  runner is refused, because the branches it needs exist only on the runner that built them.
- The **no-push rule stays**. The fresh-runner merge goes to **phase 3**, on
  [F37](../02-spec/f37-custom-code-preservation.md) and [F40](../02-spec/f40-preview-builds-and-ci.md). Until then the
  branches are pushed by hand.
- *(2027-01-01, ruling of the controller for the work that finishes F40.)* The no-push rule stays the default. The action's
  `push_config_branch` input, off when unset, lets a user ask for the push, so `merge` works on a fresh runner:
  [F40](../02-spec/f40-preview-builds-and-ci.md), note of 2027-01-01.

### D124 — hypeman-ts's 73 check 2 rows go to phase 3

The user's decision (2026-12-08).
- hypeman-ts (tier A) is `[0, 73, 1]`. Its 73 check 2 (public surface) rows had no owner: [D121](#d121--success-metric-m4-is-not-met-at-phase-2)
  names them only as a reason M4 is not met.
- They stay **open**, unclassified, and are re-owned to a **phase 3** re-check. Its check 3 row is phase 3 by D108.

### D125 — A parent failing only on environment errors stays "already failing": phase 3

The user's decision (2026-12-08).
- After the go-vet-next fix (`87354f02`), hypeman-go's `next` prints no code error under `go vet ./...`; it fails only on
  offline-environment errors (the constructed N0 has no `go.sum` and does not require the custom `lib/`'s modules).
  hypeman-ts's `next` behaves the same way under its checker.
- The **G2 rule stays**: such a parent counts as already failing, so the picks land unvetted as
  `Repo/MergeVetAlreadyFailing` (`merge-chain.vetting.spec.ts`). Regenerations are unaffected (10 of 10, 0 custom
  lines lost; [F37 notes](../02-spec/f37-custom-code-notes.md), 2026-12-08).
- **Owner: phase 3**, to choose between giving N0 the pinned `go.sum` and `lib/`'s requires (vetting against the seeded
  module cache) and changing the G2 rule for environment-only parents.

### D126 — Parity passes on the local run; CI's spec fetch goes to phase 3

The user's decision (2026-12-08).
- CI run 48092809076 (`c60e7b67`) failed its Parity job before any test ran. Its parity cache had expired, and
  `pnpm parity:fetch` could not download the pinned Anthropic spec (`test/parity/anthropic-0.85.0/reference.json`,
  `specUrl`). The spec has gone from its origin. archive.org's capture index lists one capture, `20261016214042`, as a
  200, yet its replay answers "The Wayback Machine has not archived that URL" for that exact capture (checked once,
  with the user's approval, 2026-12-08).
- **The parity check counts as passed on the local run**: `pnpm test:parity` at `566c6af6`, 22 files, 206 passed and
  1 skipped, reading the copy cached locally with the pinned SHA-256.
- **Owner: phase 3**, to re-pin the spec to a source CI can fetch (or a re-captured archive copy) so the CI Parity job
  runs again. The CI run's other jobs stand on their own results.

### D127 — Phase 2 closed (signed by the user, 2026-12-09)

**Signed by the user on 2026-12-09** ("phase 2 signoff is done"). Drafted 2026-12-08. Phase 2 is closed as drafted below.
The questions this entry put to the user (whether it also closes M4 and M6, D104, Bun's owner, and the open overnight
rulings) received no separate answer, so each stays as listed here: owned by phase 3 or open for the user.

**What it would decide.** Phase 2 (M4 to M7, [phase 2 plan](../07-implementation/phase-2-plan-v1.md)) is closed, with
every item below either met, ruled, or owned by phase 3. `python tools/check-phase-gate.py --closing 2` passes
(2026-12-08).

**The proofs it rests on.**
- **M4: no proof page.** Task 330 (the M4 proof) was never written: it waited on the paid CI run
  ([ON-47](overnight-decisions-2026-11-11.md), [ON-68](overnight-decisions-2026-11-13.md)), which the user stopped on
  2026-12-08. When M5 started, M4's local gates were green except one test that needed the user's online seed (ON-47). The user decides whether this entry also closes M4,
  and so whether D104, reserved for the M4 sign-off, stays free.
- **M5:** [M5a](../07-implementation/phase-2/m5a-proof-v1.md), [M5b](../07-implementation/phase-2/m5b-proof-v1.md),
  [M5c](../07-implementation/phase-2/m5c-proof-v1.md) and the [M5 close](../07-implementation/phase-2/m5-proof-v1.md).
- **M6:** [M6a](../07-implementation/phase-2/m6a-proof-v1.md) only. **No M6 close proof** (task 599) was written; M6b's
  evidence is on the F37 to F40 pages and in D117.
- **M7:** the [M7 proof](../07-implementation/phase-2/m7-design-notes-v1.md) (task 657), with
  [parity report v2](../07-implementation/phase-2/parity-report-v2.md).

**Local gates, not CI.** The user decided on 2026-12-08 to stop CI and rely on local gates. The local full gate at
`566c6af6` passed (typecheck, lint, `verify-wiki`, build; unit 7456 passed and 3 skipped; parity 206 passed and 1
skipped); `87354f02` and task 652 were checked on their affected specs. CI run 48092809076 passed lint, formatting,
typecheck and the runtime matrix; its Parity job failed before any test ran (D126); the user cancelled it before
build-and-unit and e2e finished.

**Unmet, or not run, at phase 2.**
- Success metric M4 is not met ([D121](#d121--success-metric-m4-is-not-met-at-phase-2)): no language has a qualifying
  tier A fixture at zero (0 of 3 needed in each); Go also has only one tier A fixture (ON-12).
- F21 acceptance 4 and F23 acceptance 3: the wire-equality parts are phase 3 (D108). F21 acceptance 4 is open; F23
  acceptance 3 closes on checks 1 and 2.
- hypeman-ts's 73 check 2 rows ([D124](#d124--hypeman-tss-73-check-2-rows-go-to-phase-3)).
- The G2 environment-only parent ([D125](#d125--a-parent-failing-only-on-environment-errors-stays-already-failing-phase-3)).
- CI's parity spec fetch ([D126](#d126--parity-passes-on-the-local-run-cis-spec-fetch-goes-to-phase-3)).
- The two-OS byte identity run: **not run** (CI stopped by the user). Windows only: 36 fixtures identical over two
  runs, SHA-256 `35b34f2550db3a9790c353dd46397ceb5b7253239ce6819724d09731672d6984`. So success metric M6 is shown on
  one OS. Owner: the next CI run.
- The one green ubuntu CI run of the M7b close: not met, for the same reason.
- Success metric M5 is met on one fixture per language (D119), not on three.
- Every other phase 3 entry the gate reads, listed by F-page in the M7 proof's "Re-owned to phase 3" (D107, D111,
  D112, D114 to D117, D120, D122, D123 among them).

**For the user to confirm or overturn.**
- **The overnight rulings**, none confirmed yet: ON-1 to ON-32 and ON-34
  ([part 1](overnight-decisions-2026-11-10.md)), ON-35 to ON-58 ([part 2](overnight-decisions-2026-11-11.md)), ON-59 to
  ON-67 and ON-70 ([part 3](overnight-decisions-2026-11-13.md)); the [digest](overnight-rulings-digest-v1.md) covers
  ON-1 to ON-66. ON-33 has no section. ON-68 and ON-69 record the user's own approvals and need no ruling. Each moves
  into a decision log only once the user confirms it.
- **Bun's owner**: proposed phase 3 on the M7 design notes' runtime matrix; D115 does not cover Bun.
- **The names**: the 11 convention renames the user chose (2026-12-06) are applied in a separate merge (2026-12-08). The
  other proposed names stay on the [phase 2 names page](../07-implementation/phase-2/phase-2-names-to-confirm-v1.md).
- **Not run, awaiting the next CI run**: the two-OS comparison and a full ubuntu run.

### D128 — Stainlex is licensed under AGPL-3.0-or-later, with a generated-output exception

The user's decision (2026-12-08).
- Stainlex moves from Apache-2.0 (the root `package.json`'s declaration; the repository had no `LICENSE` file) to the
  **GNU Affero General Public License, version 3 or later**. `LICENSE` holds the text as published at
  https://www.gnu.org/licenses/agpl-3.0.txt (retrieved 2026-12-08), and `package.json` declares `AGPL-3.0-or-later`.
- **Generated output is excepted** ([`LICENSE-EXCEPTION`](../../LICENSE-EXCEPTION), an additional permission
  under AGPL section 7). Every file stainlex writes into an SDK, including the runtime files copied from
  `packages/targets/*/runtime/`, is licensed under the licence the customer's config names, or Apache-2.0 if it
  names none. The user chose this so that an adopted Stainless SDK, which ships under Apache-2.0 or MIT, keeps its
  licence and its users take on no AGPL duty ([P5](../01-principles/principles.md), F46).
- Unchanged: the licence a generated SDK carries is still read from its config, and `LicenseFileService` still writes
  it.

### D273 — A changed timeout or retry default is shown where people decide, and is no break

Ruled by the controller on 2027-01-01, for [F41](../02-spec/f41-breaking-change-detection.md), whose text counted "default behaviour changed"
among the breaks.

- **It gets no verdict.** The code of the users still compiles, and a major version for a longer timeout would help nobody
  ([M6 design](../07-implementation/phase-2/m6-design-v1.md) §3.1 says the same). It never fails `diff --breaking` and never raises a version
  by itself.
- **It is seen where people decide:** a line `changed default client.timeoutMs: 60000 to 30000` in `stainlex diff`, in the preview comment and in
  the release PR. The release PR reads it from the messages of the generated commits, and sums up several into one.
- **"Any forge" is the script.** The generated workflow is GitHub's. The script it calls, `scripts/detect-breaking-changes`, needs git, a commit
  and the SDK's own tools, and runs in any CI.

**Options.** Judge each changed default a break; say nothing; show it without a verdict. **Cost if wrong.** Low: a user is surprised by a
shorter timeout that the release PR named and nobody put into the release notes.

### D274 — A conflict that was solved on a config branch is taken over, and is not asked again

Ruled by the controller on 2027-01-01, for [F37](../02-spec/f37-custom-code-preservation.md) acceptance 4. It ends the deferral of
[ON-59](overnight-decisions-2026-11-13.md) for this line.

- **Only the identical conflict.** The build that merges the config branch takes the human's solution when the conflict is the same byte for byte, and
  the parent has neither touched these files nor deleted a line the human wrote. Otherwise a conflict PR opens, as before.
- **Nothing is stored.** No `rerere`, no record: the solution is read from the branch that is merged.

**Options.** `rerere`; a record of solutions; asking again each time. The first two could bring back code that the parent had deleted (ON-63, ON-64).
**Cost if wrong.** Medium: a line lands that nobody looked at again. The type check and the custom-code invariant run on it, as on every pick.

### D275 — Success metric M4 for Go: every public SDK whose spec and config can both be verified

Ruled by the owner on 2027-01-02, for [the success metric](../00-orientation/success-metric.md). It replaces "at least three" for Go and amends
the Go row of [D121](#d121--success-metric-m4-is-not-met-at-phase-2). TypeScript and Python keep three.

- **Which SDKs count.** A public Go SDK with a release whose `.stats.yml` names the MD5 of a public `stainless.yml` and of a public OpenAPI file
  (tier A). Each is named on the metric's page, and M4 for Go is met when check 1 is at zero on every one of them.
- **The fresh search the owner asked for changed the picture.** The question was put when one such SDK was known, hypeman-go (ON-12). The search of
  2027-01-02 found **four more**: imagekit-go, stagehand-go, ogx-client-go and OneBusAway's go-sdk
  ([reference SDKs v5](../03-stainless-reference/reference-sdks-v5.md)). So M4 for Go is at **1 of 5 and not met**, and "three" could be reached too.

**Options.** Keep three; every verifiable one; drop Go from the metric. **Cost if wrong.** Low: the metric's text changes back. Until the four are
measured, nobody may say that Go meets M4.

### D276 — Success metric M4 counts the old SDK's own tests (check 1)

Ruled by the owner on 2027-01-02. It settles the two readings of M4: the metric's own sentence (check 1) and D121's count (zero on all three checks).

- **Check 1 decides:** the old SDK's own public-API tests compile and pass against stainlex's output, with zero failures.
- **Checks 2 and 3 are published beside it** and don't decide: the differences of the public surface and of the requests sent. They stay pinned in
  `test/parity/*-parity-expectations.ts`, so one that moves still fails the Parity job.
- [F21](../02-spec/f21-typescript.md) acceptance 4 and [F46](../02-spec/f46-stainless-migration.md) acceptance 3 are judged the same way.

**Options.** Check 1; all three at zero; checks 1 and 3. **Cost if wrong.** Medium: a difference that no old test touches can reach a user. That
is why every row is read, classed and published, and why the rare ones are in the migration guide (D279).

### D277 — Added optional arguments of a newer runtime are accepted

Ruled by the owner on 2027-01-02. It extends [D109](decision-log-phase-2.md), which accepted them for lumaai-python alone.

- **Honcho:** 16 of its 17 rows of check 2 are of this kind: 8 of the client's own methods (`content`, `files`), 2 of the stream classes
  (`options`), 6 of `model_dump` and `model_dump_json`. The 17th, the added export `types.MessageSearchOptions`, is no argument: it is published and
  decides nothing (D276).
- **isaacus-python:** its 2 rows are the same `options` of the stream classes.
- **Only what is added and optional.** An argument that is removed, renamed, made required or given another type is never accepted by this ruling.

**Options.** Accept the kind; write the older runtime for SDKs of that age; keep the rows open. No config key names the older runtime. **Cost if
wrong.** Low: a user's own stream class can fail (D279).

### D278 — Anthropic's SDKs are no condition of F46

Ruled by the owner on 2027-01-02. [D111 and D112](decision-log-phase-2.md) stay as the record of why.

- The config of anthropic-sdk-typescript, -python and -go is private (tier B, a config that we derived), and hand edits inside generated files fail
  check 1 whatever stainlex writes. Zero cannot be reached there.
- They go on being measured by the Parity job and published in [output parity, 2](../04-migration/output-parity-2.md).

**Options.** Take them out; keep them as a condition that nothing can meet. **Cost if wrong.** Low: nothing is measured less.

### D279 — Four rare ways in which a move can break code are accepted, and named in the migration guide

Ruled by the owner on 2027-01-02, for the differences that hypeman, isaacus and honcho show against their last Stainless release.

1. **TypeScript:** an error of the SDK built by hand, or a class of the user's own with a `requestID` of another type, because errors now carry one.
2. **TypeScript:** the SDK's own `APIPromise` built by hand for any type `T`, because its value now carries `_request_id`.
3. **TypeScript:** a type whose name ends in `Param`, used with a field that the API marks as read-only.
4. **Python:** a stream class of the user's own whose `__init__` takes only the old arguments, because the SDK now passes `options`.

The first three show when the user builds, and the last one while the program runs. Ordinary calls, answers and errors go on working. The guide says
what to do for each: [Migrate from Stainless](../../docs/cli/quickstarts/migrate-from-stainless.md), "What can break your users' code".

**Options.** Accept and name them; go back to the older forms. Going back would change these forms for every SDK that follows the newest version of
Stainless's generator. **Cost if wrong.** Medium: a user's build fails on a minor version, with the remedy in the guide.
