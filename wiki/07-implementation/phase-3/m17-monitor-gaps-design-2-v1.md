---
title: M17 monitor gaps design, part 2 (v1) — heartbeat, locations, conditions, failure modes, risks
version: 1
status: draft 2026-12-15, every choice pending the maintainer's decisions (design §0)
milestone: M17
---

# M17 monitor gaps design, part 2

The second page of the [M17 design](m17-monitor-gaps-design-v1.md): §6–§14. The decisions G-1 to G-26 are listed
there in §0; the source keys (PD-SEND, HC-API, RS-STEPS …) are its §1.3; the shapes are on the
[appendix](m17-monitor-gaps-design-appendix-v1.md). Nothing here is decided: each "Recommended (pending maintainer
decision)" waits on the G-row it names.

---

## 6. Gap 3 — the monitor watching itself

### 6.1 Problem

A runner that stops (an expired card, a deleted schedule, a suspended account, a broken deploy) sends nothing;
missed-run detection fires only when a run happens (M16 §12). The M16 guide recommends two runners and a daily
`every-run` check whose missing message is the alarm, which needs a person to notice an absence.

### 6.2 What the competitors do

Hosted monitors run on the vendor's fleet, so the vendor notices its own outage. For jobs the user runs, the market
standard is the dead-man's switch: the job pings a URL each time it finishes, and the service alerts when a ping does
not arrive within the period plus a grace time. healthchecks.io takes `GET`, `HEAD` or `POST` on `hc-ping.com/<uuid>`
with `/start`, `/fail` and `/<exit status>` variants (HC-API); Better Stack takes the same `/fail` and `/<exit code>`
suffixes (BS-HB); Cronitor takes `?state=run|complete|fail` (CR-API).

### 6.3 Design (G-16, G-17)

`config.yml` gains `heartbeat: { url: "{{env.NAME}}", failUrl: "{{env.NAME}}" }` (`failUrl` optional). The user
creates the check at the service they choose and sets its period to the runner's interval and its grace to about two
intervals; stainlex never names, ships or calls a service of its own. Each URL is the user's full URL; stainlex does
not append provider suffixes, so any of the three services, or a self-hosted healthchecks, works.

- **When:** after every finished run, after the state, history and report writes, by `run`, each `daemon` pass (also
  a pass with nothing due, so a quiet hour still pings), `serve`'s `POST /run`, and the Lambda and Workers entries.
- **Which URL:** `failUrl` when the monitor itself is impaired: a delivery failed, a `Monitor/*` Error was raised, or
  the state or history was unwritable. Otherwise `url`. A failing API check is **not** an impairment; it is what
  the alert channels are for. Without `failUrl`, an impaired run pings nothing, and the missing ping alerts.
- **Request:** `GET` (G-17), 10 s timeout, one retry on a network error or `5xx`, no body, no secret in the URL's
  logged form (the URL is a secret reference and is redacted like any other).
- **Record:** the report's `heartbeat` (`pinged`, `failed`, `notConfigured`) and the history record. A failed ping is
  `Monitor/HeartbeatFailed` (Warning) and one stderr line; it does not change the exit code, because the service
  will alert on the missing ping anyway.
- **Workers:** `fetch` from the run path; no refusal. **CI:** per workflow run, so the period is the cron's.

### 6.4 Options

| Option | Trade-off | Verdict |
|---|---|---|
| (a) ping after every finished run; `failUrl` when impaired | separates "monitor down" from "API down" | **Recommended (pending maintainer decision)** |
| (b) ping only when every check passed | an API outage silences the heartbeat, so two alerts fire for one cause | rejected in this table |
| (c) start and finish pings | duration tracking (HC-API); twice the requests; healthchecks allows 5 pings a minute | additive later |
| a hosted stainlex heartbeat | breaks P8 | not an option |

### 6.5 Open questions

- Should `monitor init --target` write a commented `heartbeat` block into `config.yml` when it creates one?
  Recommended: yes, commented, naming no provider.

## 7. Gap 4 — several locations

### 7.1 Problem

One deploy runs from one place. Runscope offers 19 cloud locations (BM-LOC); its users who relied on them lose
multi-region coverage. The importer reports `regions` and `remote_agents` as not converted (M15 fidelity page).

### 7.2 What the competitors do

Checkly runs either one location per run in round-robin or every location in parallel, and escalates when a
percentage of locations fail (CK-SCHED, CK-ALERT). Datadog alerts when assertions fail for X minutes from any n of N
locations (`minFailureDuration`, `minLocationFailed`, DD-HTTP). In each, one vendor coordinator sees every location.

### 7.3 Location identity (G-18)

The user deploys the same check directory to several runners (any mix of CI, daemon, Lambda, Workers, Cloud Run),
each started with its own `--location <id>` (`/^[a-z0-9][a-z0-9-]{0,31}$/`) or `STAINLEX_MONITOR_LOCATION`. Each keeps
its **own state** (state is replaced whole and M16's no-overlap is per runner, so a shared state object would be
overwritten). They share **one history store**, whose keys are partitioned by location (§4.4).

### 7.4 One shared store (G-21)

The redundancy M16 wanted (runners on different providers) means the locations may not share a provider. Recommended
(pending maintainer decision): the S3 adapter takes an endpoint (`STAINLEX_MONITOR_S3_ENDPOINT`, and `s3+https://`
store URLs on the CLI, name to confirm), so the Lambda runner, Cloud Run and the CLI can all write to one R2 bucket or
any S3-compatible store, and Workers write to the same bucket through its R2 binding. Alternative (b): each location
keeps its own store and `monitor dashboard --history` repeats; there is then no de-duplication.

### 7.5 Alerting without a coordinator (G-19, G-20)

`config.yml` `quorum: { minFailingLocations: n }` (default 1, which is today's behaviour: each location alerts on its own).
With `n > 1`, after its own run each location:

1. reads every location's summary (one read per location) and takes each check's newest result per location that is
   **fresh** (younger than twice the larger of the check's and the runner's interval, the missed-run rule of M13);
2. decides per check: **failing** when at least `n` fresh results failed; **passing** when fewer than `n` fresh results
   failed and at least one fresh result passed; otherwise **unknown** (too few fresh locations) and does nothing;
3. compares with the check's last **claim** (appendix §C.3): an `open` claim and passing means resolve; no open claim
   and failing means open;
4. creates the next claim object with a **create-only** write (S3 `If-None-Match: *`, S3-COND; Cloud Storage
   `ifGenerationMatch=0`, as the state store does; D1 a primary-key `INSERT`; R2 `onlyIf`, R2-PUT, create-only form
   UNCONFIRMED; the file store `wx`). The location whose create succeeds sends the change to every channel; the others
   record the delivery as `deduplicated` with the winner's location.

- **Fail open.** When the store cannot be read, or the claim write fails for any reason other than "exists", the
  location alerts on its own, as with `n = 1`, and raises `Monitor/QuorumUnavailable` (Warning). A coordination fault
  never suppresses an alert; at worst it duplicates one.
- **PagerDuty** uses the same `dedup_key` from every location (G-12), so even a fail-open duplicate merges into one
  incident. A resolve is sent only through a resolve claim, so one location recovering cannot close an incident that
  the quorum still sees failing.
- **`every-run` messages** are informational and carry the location; each location still sends its own. Open
  question below.
- **The dashboard** shows a column per location and the claimed open and resolve times.

### 7.6 Options (G-19)

| Option | Trade-off | Verdict |
|---|---|---|
| (a) quorum and create-only claims in the shared store, failing open | needs a store with create-only writes; at most one interval of extra delay for the slowest location | **Recommended (pending maintainer decision)** |
| (b) each location alerts alone, labelled; PagerDuty merges by key | no new moving parts; Slack and email get one message per location | the behaviour at `minFailingLocations: 1` |
| (c) one primary location alerts from the others' history | simple; the primary is the single point of failure two runners were meant to remove | rejected in this table |
| a stainlex coordinator | breaks P8 | not an option |

### 7.7 Open questions

- Should `every-run` messages be sent by one location only under a quorum? Recommended: no, each location sends its
  own, labelled.
- Round-robin scheduling (Checkly's default) is not designed: every location runs every check. Recommended: leave it.

## 8. Gap 5 — condition steps and importer markers

### 8.1 Problem

The check format has no conditional step. The importer maps a Runscope `condition` step to a `manual` item: the
import report lists it, but the written YAML has no trace of it (the step is left out, `RunscopeCheckAssemblerService`
`mapSteps`), so a reader of the check file cannot tell that a block of steps is missing.

### 8.2 How Runscope conditions work

A condition step compares a left value with a right value (literals or `{{variables}}`) and runs its embedded steps
only when the comparison holds; any step type except another condition can be embedded (RS-STEPS). The API shape is
`{"step_type":"condition","left_value":"{{user_id}}","comparison":"equal","right_value":"12345","steps":[…]}`
(RS-API). Scripts belong to request steps, not to conditions (RS-STEPS). Runscope's newer conditional loop (at most
100 iterations or 11 minutes, [raw 10](../../99-method/raw/10-monitor-research.md) §1.2) is a different step type.
The synthetic coverage fixture's condition step carries only `step_type` and `note`, so the importer's field names
are confirmed only by RS-API; a real export is spike 1240's input.

### 8.3 The step (G-22)

A sixth step kind, a block:

```yaml
- name: refund only when captured
  if: { left: "{{paymentStatus}}", is: equals, right: captured }
  steps:
    - request: { method: POST, path: "/payments/{{paymentId}}/refund" }
      assert: [{ source: status, is: equals, value: 201 }]
```

- `left` and `right` are templates; `is` takes the assertion operators and their rules (`empty`, `notEmpty`,
  `isNull`, `isNumber` take no `right`), compared by the existing `ComparisonService`, so a condition and an
  assertion with the same operator always agree.
- `steps` holds 1 to 100 steps of any kind except another `if` (Runscope's rule). The check's 100-step limit counts
  the block's steps.
- The loader flattens a block as it expands `use` (`LoadedCheckBuilderService`): each inner step carries the block's
  guard. The executor evaluates the guard once, when the first inner step is reached, with the variables at that
  moment, and re-evaluates it on each retry attempt. False: the inner steps are `skipped` with the reason, never
  failures. A template with no value fails the check at the block, as a request with a missing variable does.
- The report gets a step result for the block itself with `condition` evidence: the resolved left and right, the
  operator, the outcome (appendix §A.5). The Slack card, `monitor explain` and the HTML report show "condition false:
  steps 4–6 skipped".
- Runtime-neutral (no code is compiled), so it runs on Workers; `monitor generate` does not write conditions.

| Option | Trade-off | Verdict |
|---|---|---|
| (a) block step `if` + `steps` | faithful to Runscope's one evaluation per block; one more step kind | **Recommended (pending maintainer decision)** |
| (b) `if:` guard on any step | no nesting; the importer repeats the guard per step and re-evaluates it after each inner step's extraction, which can change the outcome mid-block | rejected in this table |
| (c) an expression string (`"{{a}} == 1"`) | compact; a new grammar, parser and error surface beside the operator vocabulary | rejected in this table |

### 8.4 Importer conversion

`RunscopeStepMapperService` maps `condition` to the block: `left_value` → `left`, `right_value` → `right`,
`comparison` through `runscopeComparisons` (a confirmed name is `exact`, an unconfirmed one `withChanges` with the
usual action), and each embedded step through `mapStep` with source paths `/steps/<i>/steps/<j>`. An embedded step
that cannot convert becomes a marker inside the block (§8.6). A missing or unknown comparison makes the whole block a
marker.

### 8.5 Audit: what else the importer leaves out of the YAML

From the mappers and the [fidelity page](m15-runscope-fidelity-v1.md): every `manual` item is reported, none is marked
in the YAML. The full list with the proposed handling is appendix §F; in short:

- **Now convertible after M17:** email notifications → an email channel; webhooks → a webhook channel (payload
  differs, `withChanges`); the PagerDuty integration → a PagerDuty channel with the routing key moved to
  `{{env.NAME}}`; `regions` and `remote_agents` → a marker pointing at the multi-location guide.
- **Marked, not converted:** condition steps that cannot convert, conditional loops, Ghost Inspector, the newer step
  types (MCP, WebSocket, cURL, incoming), other integrations, threshold triggers, `verify_ssl: false`, client
  certificates, `preserve_cookies`, `stop_on_failure` (behaviour UNCONFIRMED), uploaded script libraries, schedules
  beyond the first, unknown fields.
- **A bug found:** RS-API spells the Ghost Inspector type `ghost-inspector`; `RunscopeStepType` has `ghost` (from raw
  10), so a real Ghost step is reported as "not on the mapping page". Both spellings should map.
- **A silent behaviour change:** a step with `skipped: true` is written and **runs**; the report says so, the YAML
  does not. It gets a marker beside the written step.

### 8.6 Markers (G-23)

- **Step marker:** a placeholder step `unconverted: { from: "runscope", stepType, sourcePath, reason, action }` with
  the step's `name` and `note`, written where the step was. The loader accepts it; the runner never runs it, marks it
  `skipped` with the reason, and raises `Monitor/StepUnconverted` (Warning) once per check per run. The check's
  status is decided by its other steps.
- **Check marker:** a top-level `unconverted:` list of `{ from, field, sourcePath, reason, action }` for settings that
  did not convert. The loader raises one `Monitor/CheckUnconverted` (Info) per check per run.
- **Report:** a "Markers written" section lists each marker with its file and line; every `manual` item has exactly one
  marker, tested over the four fixtures. Deleting a marker is how a user says "handled".
- No original JSON is copied into a marker (G-23(d) is rejected in the recommendation): it can hold secrets the
  secret mover only checks on converted values.

| Option | Trade-off | Verdict |
|---|---|---|
| (a) placeholder step and check list, `skipped` + Warning | visible in the file, the report and every run; machine-findable | **Recommended (pending maintainer decision)** |
| (b) YAML comments | invisible to the schema, the run and tools; lost by YAML rewriters | rejected in this table |
| (c) as (a), but the check fails | loud; an imported check never passes until rebuilt | a switch if the maintainer prefers |
| (d) as (a) with the source JSON | rebuild aid; secret risk | rejected in this table |

## 9. Failure modes at target load

**Target load:** 100 checks on one-minute schedules, three locations, 1,440 runs a day per location, `keepDays` 30,
two channels per check (Slack and PagerDuty), a dashboard rewritten every run.

1. **History volume.** 12 KB a record × 1,440 × 30 × 3 ≈ 1.5 GB and 130,000 objects; one record write, one summary
   write a run. Retention deletes one day prefix a day per location (about 1,440 deletes; S3 batches 1,000).
2. **Summary size.** About 350 KB a location, rewritten each run (about 500 MB a day of writes per location). D1's
   row-size limit is UNCONFIRMED (§G); above it the D1 adapter splits the summary into one row per check.
3. **Dashboard rebuild.** Reads three summaries and the failure details it shows (newest 5 per check), writes about
   102 pages. At target load that is about 400 reads and 102 writes a run; `--dashboard` is therefore documented for
   one location only, or for a less frequent schedule.
4. **Quorum reads.** One summary read per location per run (3), plus one claim listing per check whose decision
   changed. A storm (every check fails at once) is 100 listings and 100 creates per location, once.
5. **PagerDuty rate.** Changes only (G-11): a 100-check outage is 100 triggers in one run, under the 120 a minute
   (PD-RATE); the retry spreads over the next runs.
6. **Slack rate.** One message per route per run (M13), unchanged; quorum removes per-location duplicates.
7. **SMTP latency.** A slow server delays the run's end; each send has a 30 s timeout inside the run's budget.
8. **Run duration.** History, dashboard, claims and heartbeat add I/O after the checks. They run after Slack, so an
   alert is never late because of them, and the M16 Workers wall-time and lease limits still bound the run.
9. **Store outage.** History, dashboard and quorum fail open with a Warning; the run's checks and alerts are unaffected.

## 10. Security

- Secrets: SMTP URLs, routing keys, webhook secrets and heartbeat URLs are `{{env.NAME}}` only; the sentinel scanner
  (M13 appendix §I) covers every new file, record, summary, dashboard page and payload a spec writes.
- History and dashboard hold redacted data only, the same redaction as the report. The dashboard is private by
  default (written where the user points it); the guide warns that publishing it publishes endpoints, failure text
  and excerpts, and `--no-excerpts` (name to confirm) leaves excerpts out.
- Webhooks are signed (G-13); the timestamp lets receivers refuse replays. SMTP uses `requireTLS`.
- Least privilege: the M16 templates gain list and delete on the history prefix only, and create-only rights where the
  provider can express them.

## 11. Migration and back-compatibility

- Files without `config.yml`, `alerts:`, `if` or markers behave exactly as today; `slack:` keeps working.
- Report: additive under `schemaVersion: 1` (G-24). State: additive `openIncidents` (G-25).
- Existing deploys gain history only when the user adds `--history` (or the runner variable) and re-runs
  `monitor init --target` into a new directory to see the new permissions.
- Re-importing a Runscope export writes markers; `import` still never writes over a file.

## 12. Testing

No network, no cloud, no SMTP server, no PagerDuty: channels and heartbeats hit `NodeScriptedServer`; SMTP is an
in-memory `IMailTransport` plus one spec against a loopback SMTP fake; stores use the M16 in-memory fakes, extended
with create-only semantics; quorum runs three locations against one fake store with a fake clock. The acceptance rows
are appendix §E.

## 13. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| `nodemailer` fails the supply-chain rules or its licence is incompatible | no email | the licence and release age are checked in task 1220 before use; fallback G-10(c) |
| R2's create-only form is not what `onlyIf` offers | no quorum on Workers-only setups | spike 1200; fallback: quorum refused on R2 with `Monitor/QuorumUnavailable`, fail open |
| D1's row-size limit is below the summary | summary writes fail | split per check (§9.2) |
| Runscope condition exports differ from RS-API | wrong conversion | spike 1240 on a real export; markers for any unknown field |
| A published dashboard leaks internal endpoints | exposure | private by default; the warning and `--no-excerpts` |

## 14. Decisions to record

Proposed entries, in the [phase 3 decision log](../../06-decisions/decision-log-phase-3.md), all "(proposed)":
**D142** run history in the user's store and a self-hosted static dashboard; **D143** an alert-channel port with
email, PagerDuty and signed webhooks; **D144** a heartbeat to a URL the user configures; **D145** several locations
without a coordinator; **D146** condition steps, and importer markers instead of silent drops.
