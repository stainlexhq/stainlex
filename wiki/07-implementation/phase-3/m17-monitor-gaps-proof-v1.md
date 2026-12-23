---
title: The M17 monitor gaps proof (v1)
version: 1
status: draft 2026-12-22
milestone: M17
---

# The M17 monitor gaps proof (v1)

This page ties each acceptance test of [appendix §E](m17-monitor-gaps-design-appendix-v1.md) to its spec, the commit
that added it and a run made on 2026-12-22 from the lane root of `feat/m17-monitor-gaps` at `390a1e549` with
`npx vitest run --maxWorkers=2 <files>`. The run was one invocation over the ten files below: 10 files, 132 tests,
all passed. The full gate (task 1262) is in [section 5](#5-the-m17-gate-task-1262). The names as built are on
[names to confirm v2](m17-monitor-gaps-names-to-confirm-v2.md), confirmed by the maintainer on 2026-12-22. The user
guides written for M17 (task 1260) are [alert channels](../../../docs/cli/guides/monitor-alert-channels.md),
[history and dashboard](../../../docs/cli/guides/monitor-history-and-dashboard.md),
[conditions](../../../docs/cli/guides/monitor-conditions.md), [locations](../../../docs/cli/guides/monitor-locations.md) and the agents page
[monitor history, alerts and conditions](../../../docs/agents/monitor-history-alerts-conditions.md).

## 1. Acceptance tests

Pass counts are per spec file (all tests in the file passed on 2026-12-22).

| Test | Spec file | Added in | Run 2026-12-22 |
|---|---|---|---|
| `m17-history-acceptance-1` (file store, CLI `--history`) | `apps/cli/src/services/cli-program.monitor-history.spec.ts` | `bb733efcb` | 9 of 9 pass |
| `m17-history-acceptance-1` (S3 via Lambda handler) | `packages/monitor-runners/src/services/aws-lambda.handler-factory.spec.ts` | `bb733efcb` | 13 of 13 pass |
| `m17-history-acceptance-1` (R2 bound, Workers handler) | `packages/monitor-runners/src/services/cloudflare-workers.handler-factory.spec.ts` | `bb733efcb` | 16 of 16 pass |
| `m17-history-acceptance-1` (record, summary update, retention, routing store) | `packages/monitor-runners/src/services/routing.run-history-store.spec.ts` | `448df935d` | 11 of 11 pass |
| `m17-history-acceptance-2` (two locations, no key collides) | same file | `448df935d` | same run |
| `m17-dashboard-acceptance-1` | `packages/monitor/src/services/monitor-dashboard.service.spec.ts` | `12ed2e4fa` | 16 of 16 pass |
| `m17-alerts-acceptance-1` (Slack, email, PagerDuty, signed webhook) | `packages/monitor/src/services/m17-alerts.acceptance.spec.ts` | `44c01ab56` | 4 of 4 pass |
| `m17-alerts-acceptance-2` (PagerDuty 500 then 202) | same file | `44c01ab56` | same run |
| `m17-alerts-acceptance-3` (unset secret raises one `AlertSecretMissing`; beyond appendix §E) | same file | `3f92d33fc` | same run |
| `m17-alerts-acceptance-4` (nothing to report is not failing; beyond appendix §E) | same file | `3f92d33fc` | same run |
| `m17-heartbeat-acceptance-1` | `packages/monitor/src/services/m17-heartbeat.acceptance.spec.ts` | `b1d22449c` | 7 of 7 pass |
| `m17-locations-acceptance-1` (quorum 2 of 3) | `packages/monitor/src/services/m17-locations.acceptance.spec.ts` | `1eff5a566` | 5 of 5 pass |
| `m17-locations-acceptance-2` (claims unavailable) | same file | `1eff5a566` | same run |
| `m17-condition-acceptance-1` (true and false blocks, retry) | `packages/monitor/src/services/check-run.condition.spec.ts` | `a1b453be5` | 29 of 29 pass |
| `m17-condition-acceptance-1` (Workers bundle runs a block) | `packages/monitor-runners/src/services/cloudflare-workers.handler-factory.spec.ts` | `a1b453be5` | same run as above |
| `m17-import-acceptance-1` | `packages/monitor/src/services/runscope-import-expected.spec.ts` | `d0b457e09` | 22 of 22 pass |

Not proven here: the determinism compare, the deno sandbox suites (`pnpm seed:deno` is needed; the Lambda deno spec
was not run), the 1440-run daemon spec (timed out under load on its baseline too, task 1230), and the e2e
`runs the guide's first check` (needs a built `apps/cli/dist`). Task 1262 ran these: see section 5. The two `Monitor/*` rows
`AlertSecretMissing` and `AlertDeliveryFailed` are raised (feat fix 2, `ca1e363` to `3f92d33`).

## 2. Open decisions

Decisions G-1 to G-27 were all ruled on 2026-12-15 (design §0); none is open. Open items are the rulings awaiting the
maintainer's confirmation of names, listed on names v2 §3, and:

1. Push: the fake `sk_live_` test key in history was released by the maintainer through GitHub's push-protection bypass (2026-12-22, reason "used in tests"); the branch is pushed and raised to `develop` (2026-12-23). The final gate (task 1262) is that PR's CI run.
2. Task 1240 (a real Runscope export) was not run; see section 3.
3. `--out` against `--output` for `monitor dashboard`: answered 2026-12-22, `--out` is kept.

## 3. UNCONFIRMED provider facts

| Item | Where it shows | Source |
|---|---|---|
| R2 Workers `onlyIf` create-only form (G3). R2 records and first summaries are written unconditionally; quorum claims on R2 use the S3 form or fall back to `QuorumUnavailable` | `r2.run-history-store.ts` | appendix §G G3 |
| D1 row-value `IN`, `ROW_NUMBER()` and the scalar subquery in the delete statements | `d1-statements.constant.ts` | task 1212 |
| D1 `batch` transactionality and the maximum statements per batch; not relied on (summary commit is a conditional header update, R25) | `i-d1-database.ts` | task 1212 |
| Whether bound-parameter text counts toward D1's statement-size limit (G4 silent); `ON CONFLICT` upsert on D1 (G8) | `d1.run-history-store.ts` | task 1212 |
| Whether D1 counts the best-effort deletes as writes. About 13 writes and 11 deletes per run at 100 checks | design cost notes | task 1212 |
| `forcePathStyle: true` whenever `STAINLEX_MONITOR_S3_ENDPOINT` is set; correct for MinIO and R2, UNCONFIRMED per provider | `s3-client-config.function.ts` | task 1250, R40 |
| The names `STAINLEX_MONITOR_S3_ACCESS_KEY_ID` and `_SECRET_ACCESS_KEY` (Lambda reserves `AWS_*`) | `runner-environment.constant.ts` | task 1250, R41 |
| OIDC credential lines in the GitHub and GitLab templates (`id-token: write`, `aws-actions/configure-aws-credentials@v4`, `id_tokens`, `AWS_ROLE_ARN`, `AWS_WEB_IDENTITY_TOKEN_FILE`). Commented, none turns anything on | workflow templates | task 1216 |
| Runscope condition field names `left_value`, `comparison`, `right_value`, `steps` (RS-API only; spike 1240 not run, no real export). `equal_number` in a condition is graded `withChanges` (R26) | `runscope-*` constants | tasks 1240, 1242 |
| Runscope `emails.recipients` key and entry shape, `notify_on` values, PagerDuty integration fields, `integration_type: pagerduty` and `shape:environment.webhooks` (G7) | `runscope-environment-names.constant.ts` | tasks 1242, 1244 |
| Runscope comparison names beyond the confirmed set (G8); other integration types, HipChat, New Relic and Jira still existing | same | appendix §G |
| PagerDuty `event_action` spellings (G1) and `severity` values (G6); Slack error-body status mapping (G2); Better Stack heartbeat `HEAD` (G5, `GET` confirmed); D1 row and statement size (G4) | channel constants | appendix §G, task 1200 |
| Whether Slack sends `Retry-After` on a 429 | `slack-delivery.constant.ts` | M13 |
| `nodemailer` 10.6.6 licence (MIT-0) and age; 10.6.7 fails `minimumReleaseAge` (G10 resolved, R8) | task 1220a report | G10 |

## 4. Known gaps that ship

One line each, with the ruling.

1. An imported check made only of unconverted markers counts as skipped, so it alerts "was skipped" until converted (R36).
2. D1 run rows are keyed by run id alone; a create-only insert, negligible collision (R39).
3. D1 summary writes about 102 rows a run at 100 checks, so a 1-minute interval exceeds the free tier (design cost note; chunked layout R25).
4. R2 records written unconditionally; a repeated run id can overwrite and double-fold the summary (G3, task 1211).
5. A refused PagerDuty resolve (400) is final and reported once; a refused trigger retries while failing (R18).
6. Quorum fails open to `alone` plus `QuorumUnavailable`; a quorum phase is bounded at 10 s (R49). A store call past
   the bound is not cancelled, so it keeps a one-shot CLI alive for as long as that request lasts (checked in task
   1262): the file store is local, a Cloud Storage request ends at 30 s (`gcpRequestTimeoutMs`), and an S3 request has
   no timeout (the AWS SDK's `requestTimeout` defaults to 0). A hung S3 endpoint therefore holds the process, but the
   run's own history write to the same store, which the run awaits, would hang as well, so it is not a quorum defect.
   An S3 request timeout is the maintainer's decision (section 5).
7. A page is lost while its owner location cannot deliver (R49; stated in the
   [locations guide](../../../docs/cli/guides/monitor-locations.md#a-limitation-the-page-has-one-owner)).
8. Under a quorum, held checks send no missed-run messages and the dashboard reads claims without a quorum and merges stores by seq (task 1251).
9. The history record's `heartbeat` stays `null` because the ping runs after the history write (R45).
10. A half-set S3 key pair fails the Lambda cold start naming the variable, and is a history warning elsewhere (R43, R44).
11. `--history` on the dashboard CLI cannot read Workers R2 or D1 bindings (task 1260; stated in the
    [history and dashboard guide](../../../docs/cli/guides/monitor-history-and-dashboard.md#write-the-dashboard)).
12. The standalone `monitor dashboard` exits 1 on an unwritten page; `--dashboard` on a run fails open (R29).
13. Dashboard uptime counts by UTC day; pre-change summaries show no check facts until the next run (R29, task 1215).
14. Stored summary deliveries are not validated for attempts or status code; description, schedule and alerts are redacted in history only, not in the JSON run report (task 1215, parked).
15. A daemon pass whose check load throws sends no heartbeat ping (task 1230, parked).
16. A named Slack channel's per-run failure messages stay at the winner location under a quorum (R49).
17. No Lambda-specific cold-start spec for the S3 key pair (task 1250, parked). `LazyAwsSdkS3ObjectClient` has its
    spec, `lazy.aws-sdk.s3-object-client.spec.ts` (task 1250).
18. Closed in task 1262: the sentinel scan now covers the stderr of `run`, `serve` and `daemon` on a failed delivery,
    the run history and state files, and the deploy files `monitor init` writes for every target (section 5).
19. `smtp://:pw@h` drops auth silently (task 1220a, parked); a failed STARTTLS stays retryable inside bounded retries (R38).
20. The retry constants keep their `slack*` names though the fan-out reuses them (task 1204).
