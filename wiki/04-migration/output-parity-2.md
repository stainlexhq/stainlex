---
title: Output parity, 2 — acceptance as measured in M7
sources:
  - output-parity.md
  - ../06-decisions/decision-log-phase-2.md
---

# Output parity, 2 — acceptance as measured in M7

This is the continuation of [output parity](output-parity.md), whose page budget is full. It holds the dated appends
to that page's §8 (Acceptance). The criteria are unchanged. Differences are written `[check 1, check 2, check 3]`,
a count of failures per check. Everything here is as of e05a2e37 (2026-12-06), from
`test/parity/*-parity-expectations.ts`, except the last note, which has the numbers of 2027-01-01.

---

## Note (2026-12-06, M7 task 646): the criteria against the fixtures

**Criterion 1, v1 reference SDKs (metric M4): not met, and not claimed.** No v1 language has three fixtures at
checks 1 to 3 with zero failures. What is closed, and what is not:

| Language | Fixture (tier) | Verdict at e05a2e37 | Status |
|---|---|---|---|
| TypeScript | hypeman-ts (A) | `[0, 80, 1]`. Check 1 passes. Check 3's one difference is the baseline's tests sending no request (H6) | Wire part owned by phase 3 ([D108](../06-decisions/decision-log-phase-2.md)); check 2's 80 rows in-progress, task 639 (M7 parity fix rounds) |
| TypeScript | anthropic-ts (B) | `[41, 1963, 0]`, a round in flight | in-progress, task 639 (M7 parity fix rounds) |
| TypeScript | isaacus-ts, grid | build refused by keys a later phase owns | Phase 3 ([D107](../06-decisions/decision-log-phase-2.md)); refusals kept (P1) |
| Python | lumaai-python (A) | `[0, 10, 0]`. Checks 1 and 3 pass; check 2's 10 rows are a measured runtime-version difference | **Closed for F22 acceptance 3** ([D109](../06-decisions/decision-log-phase-2.md)); phase 3 re-check |
| Python | anthropic-py (B), onebusaway-python (C) | `[48, 1102, 0]` and `[4, 36, 0]` | Differences remain; not closed |
| Python | isaacus-py, honcho | build refused by later-phase keys | Phase 3 (D107) |
| Go | hypeman-go (A) | `[0, 11, 1]` (`go-parity-expectations.ts`). Check 1 passes. Check 3's one row is the empty baseline recording | Check 3 phase 3 (D108); the 11 check 2 rows in-progress, Go round 4d (task 639, M7 parity fix rounds) |
| Go | anthropic-go (B) | build refuses, 91 `Unsupported/NotYetWritten` | Not closed |
| Go | onebusaway-go (C) | `[0, 7, 0]`, check 3 not run (tier C). The 7 rows are the v1 runtime's `interface{}` against `any` | Measured version difference; phase 3 re-check |

**Note (2026-12-06, follow-up 481-T, Python).** onebusaway-python moves from `[4, 36, 0]` to `[0, 0, 0]`: checks 1 and 2
pass, and check 3 is not run (tier C). Every one of its 40 rows was the plural `IDs` of `route_ids_for_agency` and
`stop_ids_for_agency`, which Python now writes as O does ([F22 surface notes](../02-spec/f22-python-surface-2.md)).
anthropic-py and lumaai-python do not move.

So F22 acceptance 3 closes on lumaai-python under D109. F23 acceptance 3 is not closed: hypeman-go's 11 check 2 rows are
in-progress (Go round 4d, task 639) and its wire equality is re-owned to phase 3 under D108. F21 acceptance 4's wire part is re-owned the
same way. The tier A rule's one exception, D109, is recorded in the section 7 note on the main page.

**Criterion 2, a deliberate rename is caught: evidenced for a model and for a method, with one wording gap.**
`f41-acceptance-1` (`test/e2e/m6-f41-breaking.e2e.spec.ts:160`) shows a renamed *model* caught by the surface diff and
by the baseline compile check. `output-parity-criterion-2` in the same file renames a *method* through
`x-stainless-method`: the acme fixture's `accounts.retrieve` is unbound from the config and `getAccount` is bound to
`accounts.fetch` by the extension. `stainlex diff --breaking` fails, reports the two `renamed` / `breaking` changes
(`Acme.Accounts#retrieve` to `#fetch`, `Acme.accounts.retrieve` to `.fetch`) and `modelDiff` lists the added
`accounts.fetch` and removed `accounts.retrieve`. The gap: that is F41's `Breaking/SurfaceChanged`
([F41](../02-spec/f41-breaking-change-detection.md)), two diagnostics, neither naming `x-stainless-method`; the section's
literal "exactly one `Parity/PublicSurfaceChanged`, naming the extension" is not what the diff prints, and no
spec asserts it. Only the wording gap stays open for the M7 close.

**Criterion 3, a header change is caught: measured.** Check 3 is the wire recording ([§5](output-parity.md)), and
`WireComparisonService` compares the baseline's and the new SDK's requests header by header; `X-Stainless-Lang` is
not among §5's normalisations. `test/e2e/m7-wire-header.e2e.spec.ts` shows that removing `X-Stainless-Lang` from the new
SDK is exactly one wire difference, for TypeScript (the token `js`, read from the shipped runtime's
`getPlatformHeaders`), Python (`python`) and Go (`go`), and that an added header and a changed value are one
difference each. The recordings are scripted, so the test shows the comparison catches it; it does not rebuild a
writer without the header. Python's and Go's tokens come from the cited baselines (see the spec's header comment).

**Note (2026-12-06, H5): the 1021 config-input rows.** The pass condition is met on the rules a real config can
trigger. By user decision of 2026-12-06 (closing triage B-9a), the seven Anthropic-only rules are re-owned to phase 3,
because only Anthropic's private config can trigger them. The last fix row, hypeman-ts's `InstanceLogsResponse`
(`api-md-name-without-component`), is cleared because TypeScript now streams a `text/event-stream` response with no
`streaming` block, as hypeman-ts does (H-M7 5 and 18 in
[TypeScript output observed 2](../03-stainless-reference/typescript-output-observed-2.md)). hypeman-ts moves from
`[0, 79, 1]` to `[0, 73, 1]`; its check 2 remains open, so criterion 1 is still not met.

**Where each count came from.** `m7-parity.spec.ts` runs the fixture matrix, and the three
`*-parity-expectations.ts` files pin each verdict, so a count that moves fails the spec until the file is updated.

## Note (2027-01-01, F46): the fixtures as measured today

From GitHub's Parity job at `6fa38e6b9`. It replaces the verdict column of the table above; the criteria are unchanged.

| Language | Fixture (tier) | Verdict | Open |
|---|---|---|---|
| TypeScript | hypeman-ts (A) | `[0, 61, 1]`. Its skipped mock tests, switched on apart: 81 requests, 8 differ | 61 rows (D124). The 8 were `Accept` on a `DELETE` that returns nothing, mended since ([F21](../02-spec/f21-typescript.md)), to be measured again |
| TypeScript | isaacus-ts (A) | builds | Not measured yet; the next run prints it |
| TypeScript | grid (A) | refused: 1 `Config/NotYetHonoured`, 1 `Pagination/MissingProperty`, 45 `Unsupported/NotYetWritten` | D107 |
| TypeScript | anthropic-ts (B) | `[39, 1960, 0]` | D111 |
| Python | lumaai-python (A) | `[0, 10, 0]` | Accepted by D109 |
| Python | honcho (A) | checks 1 and 3 at 0, check 2 fails | Check 2's count was not printed (91 before the surface reader was mended); the next run prints it |
| Python | isaacus-py (A) | builds | Not measured yet; the next run prints it |
| Python | onebusaway-python (C) | `[0, 0, 0]`, check 3 not run | None |
| Python | anthropic-py (B) | `[48, 1102, 0]` | Differences remain |
| Go | hypeman-go (A) | `[0, 0, 1]`. Its skipped mock tests, switched on apart: no request differs | The one row is the empty recording of the tests as shipped (D108) |
| Go | onebusaway-go (C) | `[0, 0, 0]`, check 3 not run | None; its 7 rows were `interface{}` read as another type than `any` |
| Go | anthropic-go (B) | refused, 71 `Unsupported/NotYetWritten` | D112 |

**Criterion 1 (metric M4) is still not met.** How many SDKs Go needs, and whether check 1 alone counts, are open questions for the
owner ([F46](../02-spec/f46-stainless-migration.md), the note of this date).

**Measured again the same day, at `c97e1ec96`**, and it replaces these rows of the table: hypeman-ts `[0, 61, 1]` with 81 requests and
none different; honcho `[0, 17, 0]`; isaacus-py `[0, 2, 1]`; isaacus-ts `[2, 23, not run]`, whose 2 were the harness's own. After the mends
of that day, at `34c5a7f32`, hypeman-ts is `[0, 50, 1]` and isaacus-ts `[3, 23, 1]`, whose 3 are mended since (`[0, 23, 1]` is expected)
([F46](../02-spec/f46-stainless-migration.md), the last note).

## Note (2027-01-02, F46): the verdicts at `e38c25ead`, after the owner's rulings

GitHub's Parity job is green on this commit ([run 53286743684](https://github.com/stainlexhq/stainlex/actions/runs/53286743684): 223 passed, 1 skipped),
so every count below is measured, also isaacus-ts's `[0, 23, 1]`, which was only expected until now.

| Language | Fixture (tier) | Verdict | How it is judged |
|---|---|---|---|
| TypeScript | hypeman-ts (A) | `[0, 50, 1]`; switched on, its tests send 81 requests and none differs | Passes check 1, which decides (D276) |
| TypeScript | isaacus-ts (A) | `[0, 23, 1]` | Passes check 1 |
| TypeScript | grid (A) | refused, 47 findings | Open |
| Python | lumaai-python (A) | `[0, 10, 0]` | Passes check 1; the rows by D109 |
| Python | honcho (A) | `[0, 17, 0]` | Passes check 1; 16 of the rows by D277, the 17th is an added export |
| Python | isaacus-py (A) | `[0, 2, 1]` | Passes check 1; the rows by D277 |
| Go | hypeman-go (A) | `[0, 0, 1]`; switched on, none of its requests differs | Passes check 1 |
| All | anthropic-ts, -py (B) | `[39, 1960, 0]`, `[48, 1102, 0]` | Measured, no condition (D278) |
| Go | anthropic-go (B) | refused, 71 findings | Measured, no condition (D278) |
| Python, Go | onebusaway-python, -go (C) | `[0, 0, 0]`, check 3 not run | Measured; paired by date |

**Criterion 1 (metric M4):** met for Python (3 of 3), not met for TypeScript (2 of 3) and Go (1 of 5). The list for Go and the reasons are on
[the metric's page](../00-orientation/success-metric.md).

**Expected since 2027-01-02, not measured:** hypeman-ts `[0, 49, 1]`, isaacus-ts `[0, 22, 1]` and anthropic-ts `[39, 1959, 0]`. The surface reader reads
`typeof toFile` as the function it names, so that row, which was a difference of the reader and not of the SDK, is gone from each.
