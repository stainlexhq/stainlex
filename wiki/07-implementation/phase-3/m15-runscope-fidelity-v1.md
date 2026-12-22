---
title: Runscope import fidelity: synthetic fixtures (v1)
version: 1
status: draft 2026-12-11
milestone: M15
---

# Runscope import fidelity: synthetic fixtures (v1)

This page records the fidelity of `stainlex monitor import runscope` on the four synthetic fixtures under
`test/fixtures/runscope/`: the checkout, auth-chain, scripted and coverage buckets. Each fixture has a committed
import report under `expected/`. The rule is F48 acceptance 1: at least 90% of steps are converted unchanged in
each representative bucket (checkout, auth-chain, scripted), and the coverage bucket has no bar but must name every
exception in its report (design U-4(a)). Grading follows design decision U-5(a). The real Runscope exports are
task 989 and are still pending the user, so nothing on this page comes from a real account.

The reports call the unchanged column "Converted" and head the manual column "Manual" (steps whose worst item is
manual); their "Needs attention" section lists every item with an action whatever its grade (design U-5(a)), so the
two counts differ by design. This page uses the task names. The step counts are the fidelity table's own numbers,
copied as written.

## Fidelity per fixture

| Bucket | Test | Steps | Unchanged | With changes | Manual | Unchanged % |
|---|---|---|---|---|---|---|
| checkout | cart-lifecycle | 8 | 8 | 0 | 0 | 100.0% |
| checkout | catalogue | 8 | 8 | 0 | 0 | 100.0% |
| checkout | order-history | 6 | 6 | 0 | 0 | 100.0% |
| checkout | payment-flow | 8 | 8 | 0 | 0 | 100.0% |
| auth-chain | basic-auth-admin | 3 | 3 | 0 | 0 | 100.0% |
| auth-chain | header-secrets | 4 | 4 | 0 | 0 | 100.0% |
| auth-chain | token-then-resource | 4 | 4 | 0 | 0 | 100.0% |
| scripted | collection-checks | 2 | 2 | 0 | 0 | 100.0% |
| scripted | dates-and-hashes | 2 | 2 | 0 | 0 | 100.0% |
| scripted | signed-request | 2 | 2 | 0 | 0 | 100.0% |
| coverage | assertions-and-extractions | 3 | 2 | 0 | 1 | 66.7% |
| coverage | auth-body-flags | 10 | 5 | 1 | 4 | 50.0% |
| coverage | every-step-type | 9 | 1 | 1 | 7 | 11.1% |

- **checkout total:** 30 steps, 30 unchanged, 0 with changes, 0 manual, 100.0% unchanged. Representative bar met.
- **auth-chain total:** 11 steps, 11 unchanged, 0 with changes, 0 manual, 100.0% unchanged. Representative bar met.
- **scripted total:** 6 steps, 6 unchanged, 0 with changes, 0 manual, 100.0% unchanged. Representative bar met.
- **coverage total:** 22 steps, 8 unchanged, 2 with changes, 12 manual, 36.4% unchanged. No bar; every item is named
  below.

The table counts steps. The report sections list one bullet per item, and an item can be an environment setting, a
schedule or a field inside a step, so the bullet counts below are not step counts.

## Manual and changed kinds

### Coverage bucket: Needs attention section, 98 bullets

One bullet per distinct reason. Names of integrations, steps and fields are left out of the quotes; the count is the
number of bullets with that reason.

- Historical integration not converted, "is a historical integration and is not converted": 2.
- Integration not converted, "Whether ... still exists is UNCONFIRMED; it is not converted": 3.
- Integration is a later phase, "is a later phase": 5.
- Integration not converted, "is not converted. Set the alert up outside stainlex": 2.
- Slack integration becomes the check's Slack route, "becomes the check's Slack route": 1.
- `stop_on_failure`, "stop_on_failure is false; its Runscope behaviour is UNCONFIRMED" (8) or "is true" (1): 9.
- Secret-shaped value moved to an environment variable, "A secret-shaped value moved to {{env.NAME}}": 13.
- Email notifications not sent, "are not sent: email is a later phase": 4.
- Email trigger mapped to the Slack route with its name UNCONFIRMED ("all", "failures", "recovered"): 3.
- Email threshold trigger not converted, "failure thresholds are a later phase": 1.
- Basic auth becomes an Authorization header, "Basic auth becomes an Authorization header": 2.
- Client certificate not supported, "not supported in phase 1": 2.
- Script copied verbatim, "The script is copied verbatim": 3.
- `preserve_cookies` true, "stainlex carries no cookies across steps": 1.
- Regions not converted, "The regions us1, eu1 are not converted": 1.
- Remote agents not converted, "remote agent(s) are not converted": 1.
- `retry_on_failure` becomes `retries: 1`, "Runscope's retry count and delay are UNCONFIRMED": 1.
- `verify_ssl` false, "stainlex has no option to skip TLS verification": 1.
- Webhooks not converted, "webhook(s) are not converted": 1.
- Uploaded script libraries not fetched, "The environment has uploaded script libraries": 1.
- Schedule not written, "a check takes one schedule": 4.
- Schedule interval name UNCONFIRMED, "is every: 1m" and "is every: 1h": 2.
- Interval rounded up, "30 s rounds up to every: 1m": 1.
- Weekly interval becomes a cron, "becomes cron "0 0 * * 0" (UTC)", anchor UNCONFIRMED: 1.
- Assertion or extraction name or source UNCONFIRMED, "is UNCONFIRMED", matched by its documented name: 19.
- XML body source, "has no stainlex equivalent": 1.
- OAuth 1.0 not supported, "OAuth 1.0 is not supported": 1.
- OAuth 2.0 reported in phase 1, "OAuth 2.0 is reported in phase 1": 1.
- Step type with no equivalent in phase 1 (condition, subtest, ghost), "has no equivalent in phase 1": 3.
- Step type newer than phase 1 (mcp, websocket, curl, incoming), "is a newer type, and not supported in phase 1": 4.
- Form or args entry kept, its shape UNCONFIRMED, "is kept; its shape is UNCONFIRMED": 2.
- Step field meaning UNCONFIRMED (fragment, skipped), "The meaning of ... is UNCONFIRMED": 2.

### Coverage bucket: Converted with changes, 12 bullets

- Variables written to `environments.yml`, with a secret-shaped value moved to `{{env.NAME}}`: 9.
- Shared environment merged under this one, "this one's values win": 1.
- `every-step-type` step 1: the pause is written as 5s; the limit is "1 to 180 s" in the guide and "1 to 120 s" in
  the API reference: 1.
- `auth-body-flags` step 6: the part is written as a text part; file upload content is UNCONFIRMED: 1.

### Other buckets

Every reason above that also appears in these buckets has the same wording. Counts only:

- checkout, Needs attention (10): secret-shaped value moved to env 5; `stop_on_failure` 2; `retry_on_failure` 1;
  assertion comparison name UNCONFIRMED 2. Converted with changes (3): variables written 2; shared environment
  merged 1. Values kept as plain text: none.
- auth-chain, Needs attention (10): secret-shaped value moved to env 6; `stop_on_failure` 2; basic auth becomes an
  Authorization header 2. Converted with changes (3): variables written 2; shared environment merged 1. Values kept
  as plain text (2): `baseUrl` in the Production and Shared environments, shown for review.
- scripted, Needs attention (4): secret-shaped value moved to env 3; `stop_on_failure` 1. Converted with changes (1):
  variables written 1. Values kept as plain text: none.

## Note, 2026-12-18: condition steps (M17 task 1242)

The tables above are the M15 figures and are not recomputed. Since M17 the importer converts a `condition` step into a
condition block (`if` and `steps`) instead of reporting it `manual`, and maps `ghost-inspector` (the RS-API spelling)
beside `ghost`; a Ghost Inspector step is still `manual`. The coverage bucket's `every-step-type` test now holds a
condition with `left_value`, `comparison`, `right_value` and two embedded steps, so its report counts the condition as
converted (3 of 9 steps unchanged, 6 manual, 33.3%) and lists the embedded steps' items at `/steps/2/steps/<j>`.

- **Confirmed today:** the comparison names in `runscopeComparisons` that an export confirms. A condition using one is
  `exact`.
- **UNCONFIRMED:** the condition's own keys `left_value`, `comparison`, `right_value` and `steps` (RS-API only; the
  real export of spike 1240 was not run, so no export shows them), and every comparison name `runscopeComparisons`
  marks UNCONFIRMED. A condition using one converts `withChanges` with the action "Confirm the name against a real
  Runscope export." (`assertion.comparison:<name>`).
- **Not converted:** a condition with no or an unknown comparison, no `left_value`, no `right_value` for an operator
  that takes one, or no convertible step stays `manual`, as does an embedded step that cannot convert, a condition
  inside a condition and the scripts of an embedded step. Markers for them are task 1243.

## Evidence

- Test: `test/e2e/f48-acceptance.e2e.spec.ts`. It pins the step totals of the representative buckets (30, 11 and 6)
  and checks the 90% bar per bucket. It also checks that every row adds up and that the coverage bucket has 22 steps.
- Fixtures: `test/fixtures/runscope/` (checkout-bucket, auth-chain-bucket, scripted-bucket and coverage-bucket). The
  committed import reports are the `expected/runscope-import-report.md` file in each bucket.
- Both run offline, on the synthetic fixtures only. No customer data is used, and the real exports are task 989.
