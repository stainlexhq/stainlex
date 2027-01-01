---
id: F48
title: stainlex monitor
status: in-progress
area: platform
phase: 3
depends_on: [F1, F4, F6, F10, F11, F12, F20, F35, F42]
stainless_keys: []
---

# F48 — stainlex monitor

**Area: platform · Phase 3 (D132, built first) · Stainless parity: none (Stainless had no monitoring; replaces Runscope / BlazeMeter API Monitoring)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is an **API monitor**: scheduled, multi-step checks that report to Slack. It has no UI.
It is a CLI, `stainlex monitor`, built for AI agents to manage. It is the stainlex answer to Runscope, now "API
Monitoring" inside BlazeMeter ([raw 10 §1.1](../99-method/raw/10-monitor-research.md)).

**The pitch.** Your Runscope tests, as files in Git, running free in your own CI, posting to Slack, and checking
that your API still matches its OpenAPI spec. One command imports a whole bucket.

**Phase 1 has one job: convince Runscope users to switch.** It carries only what a switcher needs. Added by
[D132](../06-decisions/decision-log-phase-3.md) (proposed). The decisions behind it are D132 to D137 in the same log.
F48 is separate from [F35](f35-tests-and-mock-server.md), which keeps "acceptance tests against real APIs" out of
scope ([raw 10 §3](../99-method/raw/10-monitor-research.md)).

**Must do**

- **Check files.** A check is a file `monitors/*.monitor.yml`. A bundled JSON schema validates it. Key names in the
  example are illustrative; M13 fixes them.

```yaml
name: checkout-api
schedule: { every: 1m }          # or { cron: "*/5 * * * *" }
notify: failures                 # every-run | failures
environment: production
retries: 1
steps:
  - call: cards.retrieve         # SDK-model operation name
    with: { cardId: "{{cardId}}" }
    timeoutMs: 5000
    assert:
      - { source: status, is: equals, value: 200 }
      - { source: responseTime, is: lessThan, value: 800 }
      - { matchesSchema: true }  # the spec's response schema
    extract:
      - { from: json, path: "$.owner.id", as: ownerId }
  - pause: 2s
  - request: { method: GET, url: "{{baseUrl}}/owners/{{ownerId}}",
               headers: { Authorization: "Bearer {{env.API_TOKEN}}" } }
    assert:
      - { source: json, path: "$.id", is: equals, value: "{{ownerId}}" }
```

- **Steps.** Each step is one of three kinds, and a fourth was added on 2026-12-12 (below):
  - `request`: a raw request with method, url or path, headers, query and body (JSON, form and multipart);
  - `call`: an SDK-model operation such as `cards.retrieve`. The monitor builds the request from `IMethodModel`
    (path, query, security), so it shares names with the generated SDK ([F6](f06-resources-and-methods.md));
  - `pause`: wait a set time. Runscope's pause limit is 1–180 s in its guide and 1–120 s in its API reference
    ([raw 10 §1.2](../99-method/raw/10-monitor-research.md)); stainlex takes one limit, set in M13;
  - `use` (added 2026-12-12, the maintainer's ruling): `use: <check>` runs another check's steps inline, as a Runscope
    subtest runs another test. They run in the caller's environment and variables (Runscope's
    `use_parent_environment: true`), and what they extract is visible to the steps after. A `use` step takes only
    `variables` (set once the used steps have run, each a template), `name` and `note`. An unknown check raises `Monitor/UsedCheckUnknown` and a cycle `Monitor/UsedCheckCycle`, each
    through [F4](f04-diagnostics.md).
  A `request` may also carry `basicAuth: { username, password }` (2026-12-12): templates the `Authorization: Basic`
  header is built from at run time, so an imported Runscope Basic auth that reads `{{variables}}` keeps reading them.
- **Environments and variables.**
  - Base URLs come from the spec's servers or the config's environments ([F10](f10-client-and-environments.md)).
  - Variables are `{{var}}`. Secrets are `{{env.NAME}}`, read from the process environment.
  - Credentials come from the same env vars the SDK reads ([F11](f11-authentication.md)).
  - **A secret value is never written to a file.** Not by the importer, not by `generate`, not by the state file.
    The importer scans every imported literal (script source, request bodies, query, header and URL values,
    environment values) for secret-shaped values: known key names, and token, JWT, high-entropy and `Bearer` shapes.
    Each match becomes `{{env.NAME}}` and is listed in the import report under "secrets moved to env" (controller
    ruling, 2026-12-10).
- **Extraction.** A step can copy a value into a variable from a JSONPath, a header, the status or (2026-12-12) the whole text body. Later steps use
  it as `{{var}}`. Runscope calls this variable extraction ([raw 10 §1.2](../99-method/raw/10-monitor-research.md)).
- **Assertions.**
  - Sources: status, header, JSON (JSONPath), text, response time and response size. Runscope also has an XML
    source ([raw 10 §1.2](../99-method/raw/10-monitor-research.md)); whether phase 1 supports it is set in M13 and
    the importer reports it if not.
  - Comparison operators are Runscope's set: empty, not empty, equals, not equals, contains, not contains, has key,
    has value, is null, is a number, less than, less than or equal, greater than, greater than or equal, and equals
    (number). The export's enum names are only partly confirmed, so the importer maps what is confirmed and reports
    the rest ([runscope-mapping](../04-migration/runscope-mapping.md)).
  - `matchesSchema` checks the response against the spec's response schema. It catches spec drift, which no
    maintained open-source tool now serves ([raw 10 §2](../99-method/raw/10-monitor-research.md)).
  - Matching reuses `ValueMatcherService` where it fits ([raw 10 §3](../99-method/raw/10-monitor-research.md)).
- **Timeouts and retries.** Each step has a timeout. A check has `retries` on failure. A retried pass is reported
  as passed with a retry count ([F12](f12-retries-timeouts-idempotency.md) sets the SDK's defaults; the monitor
  has its own).
- **Schedules.** Each check has a cron or an interval. Runscope's intervals run from 30 s to daily, plus cron in
  UTC; the exact preset list is UNCONFIRMED ([raw 10 §1.2](../99-method/raw/10-monitor-research.md)).
- **Commands.** Each honours the global `--format pretty|json`. `run` also takes `junit`, and `daemon` prints one `jsonl` line per run.

| Command | What it does |
|---|---|
| `stainlex monitor run [names…]` | Runs checks once and exits non-zero on failure. Keeps the state file |
| `stainlex monitor daemon` | An in-process scheduler for 1-minute schedules. No overlapping runs; graceful shutdown. Ships as a Docker image ([F39](f39-publishing.md) pattern) |
| `stainlex monitor init --ci github\|gitlab` | Writes a CI workflow: odd-minute cron, `workflow_dispatch`, `concurrency`, state in `actions/cache` |
| `stainlex monitor import runscope` | Converts an export file, or pulls a bucket with the user's token (read-only). `--dry-run` writes nothing |
| `stainlex monitor generate` | Builds deterministic smoke checks from the spec. No LLM inside ([D13](../06-decisions/decision-log.md)) |
| `stainlex monitor explain <run>` | Gives an agent-readable explanation of a failed run |

- **Slack.** One incoming-webhook message per run.
  - **Compact:** one line per run, for example `✅ checkout-api · 12/12 passed · p95 840 ms`.
  - **On failure, expanded:** the step, the assertion, expected against actual, and a short response excerpt.
  - **Recovered:** sent when a failing check passes again.
  - **Missed runs:** sent when the gap since the last run exceeds twice the interval.
  - **`notify: every-run | failures`** is set per check.
  - Incoming webhooks cannot edit or thread ([raw 10 §2](../99-method/raw/10-monitor-research.md)). A bot token
    with threads and digests is a later phase. The webhook URL is a secret and is read from `{{env.NAME}}`.
  - What Runscope's own Slack message contains is UNCONFIRMED ([raw 10 §1.3](../99-method/raw/10-monitor-research.md)),
    so stainlex does not claim to match it.
- **State file.** `--state <path>` holds the last result per check (for "recovered") and the last run time (for
  "missed runs"). In GitHub Actions it persists through `actions/cache`; the daemon keeps it in a volume (D137). It
  holds no secret and no response body.
- **Scripts.** Runscope scripts run in a **Deno sandbox** behind a Runscope-compatible shim: `request`, `response`,
  `variables.get/set`, `assert` through Chai, and `log`, with the vendored libraries. Runscope's own engine is
  "V8-compatible 3.28" with Underscore, Chai, Moment and CryptoJS
  ([raw 10 §1.2](../99-method/raw/10-monitor-research.md)). The sandbox has no write access and no subprocess.
  Phase 3's MCP code tool reuses it (D136).
- **P8 compliance.** Checks run in the customer's CI or on their server. Calling their API and their Slack is
  their own traffic, not a phone-home ([P8](../01-principles/principles.md)). There is no hosted runner, no account
  and no telemetry. `stainlex mcp` serves the monitor commands only with `--toolsets monitor` or `all`
  ([F47](f47-stainlex-mcp.md), built 2026-12-26). It never serves `run`, `daemon` or `serve`, and the rest obey its access levels.
- **Agent guide.** `docs/agents/monitor.md` (listed in [the agent guides](../../docs/agents/index.md)) tells an agent how to create, run, debug and schedule a monitor. Every
  command is non-interactive. Failures carry stable `Monitor/*` diagnostic codes, added through
  [F4](f04-diagnostics.md).
- **Migration guide.** "Migrate from Runscope in 10 minutes", in the wiki and the README.

**Hosted Runscope pieces and their stainlex replacements**

| Runscope piece | stainlex replacement | Source |
|---|---|---|
| Hosted test editor (UI) | Files in `monitors/*.monitor.yml`, reviewed in Git | [raw 10 §1.6](../99-method/raw/10-monitor-research.md) |
| Hosted scheduler and 19 cloud locations | A generated CI workflow, or `monitor daemon`. One location: wherever it runs | [raw 10 §1.2](../99-method/raw/10-monitor-research.md) |
| Radar Agents (on-premises) | The daemon in the customer's own network | [raw 10 §1.2](../99-method/raw/10-monitor-research.md) |
| Sandboxed JavaScript engine and libraries | Deno sandbox and shim | [raw 10 §1.2](../99-method/raw/10-monitor-research.md) |
| Shared and test environments | Environments and `{{env.NAME}}` secrets | [raw 10 §1.2](../99-method/raw/10-monitor-research.md) |
| Run history and result URLs | The state file, `--format json` or `junit`; history is a later phase. Result URLs are UNCONFIRMED in Runscope | [raw 10 §1.2](../99-method/raw/10-monitor-research.md) |
| Slack, PagerDuty, Teams, webhooks, email | Slack incoming webhook; the rest are a later phase | [raw 10 §1.3](../99-method/raw/10-monitor-research.md) |
| Trigger URLs for CI (paid) | `monitor run` in any CI, free | [raw 10 §1.4](../99-method/raw/10-monitor-research.md) |
| Export JSON and REST API | `monitor import runscope` ([mapping](../04-migration/runscope-mapping.md)) | [raw 10 §1.4](../99-method/raw/10-monitor-research.md) |
| Price: $79 to $599 per month | Free, with no request quota and no seats | [raw 10 §1.5](../99-method/raw/10-monitor-research.md) |

**Out of scope for phase 1** (later phases, named in the plan)
- Slack bot token with threads and daily digests.
- PagerDuty, Teams, webhook and email notifications.
- Postman collection import.
- Multi-region runs through a CI runner matrix.
- History and uptime reports (`monitor report`).
- MCP tools inside `stainlex mcp`.
- An opt-in hosted runner, which needs the pending P8 SaaS amendment (phase 3 of the monitor).

**Evidence:** [raw 10](../99-method/raw/10-monitor-research.md): Runscope today (§1), the market (§2) and how the
feature fits stainlex (§3). Mapping: [Runscope mapping](../04-migration/runscope-mapping.md).

**Acceptance**
1. Each synthetic Runscope fixture imports with at least 90% of steps converted unchanged, and every exception is
   named in `runscope-import-report.md`. The user's real exports are re-run before the M15 close.
2. Following the migration guide, an export reaches its first Slack message in under 10 minutes.
3. The daemon holds a 1-minute schedule for 24 hours with no missed run. The GitHub workflow runs every 5 minutes,
   and a gap is reported as "missed runs".
4. Slack gets one message per run. A failure names the step, the assertion, expected against actual, and a response
   excerpt. A recovery is reported.
5. `matchesSchema` fails a run when a response field has drifted from the spec.
6. An AI agent given only `docs/agents/monitor.md` creates, runs, debugs and schedules a monitor through the CLI.
7. No secret value appears in any file the importer or `generate` produces.

*Note 2026-12-10, proposed, pending the user's ruling (design U-4):* acceptance 1 is measured on two kinds of fixture.
The coverage fixture must report every item, whatever its conversion; only the representative fixtures (checkout,
auth-chain, scripted) are held to 90% unchanged. Line 1 above is not yet reworded.

*Note 2026-12-11, observed (spike 904):* Deno 2.9.8 (x86_64-pc-windows-msvc, SHA-256 matches stack v6) run on Windows 11,
offline after one online `deno cache` of the four pinned `npm:` packages into a repo-local `DENO_DIR`. WSL was skipped
(only `docker-desktop` is installed). Design §10's flags hold, with no fallback needed:
1. **`--cached-only` loads `npm:` specifiers from the seeded `DENO_DIR`.** `deno run --no-prompt --cached-only --no-config
   --no-lock seed.ts` (imports `npm:chai@4.3.8`, `npm:moment@2.29.4`, `npm:underscore@1.13.6`, `npm:crypto-js@3.1.2`)
   exits 0. Against an empty `DENO_DIR` it fails with `npm package not found in cache: "chai", --cached-only is specified`.
2. **Modules load with no `--allow-read`.** The same command has no `--allow-*` flag at all and exits 0. The
   fallback (read access to `DENO_DIR`) is not needed. With no flags, a script's own read, write, env and subprocess
   calls each throw `NotCapable`.
3. **`--allow-net=<host>` refuses a second host.** `--allow-net=127.0.0.1:18041`: a `fetch` to port 18041 succeeds and
   one to 18042 throws `NotCapable: Requires net access to "127.0.0.1:18042"`. With no net flag both throw. An allow
   entry with no port was not tested.
4. **`--v8-flags=--max-old-space-size=128` bounds memory.** An allocate-until-failure loop dies with
   `Fatal JavaScript out of memory: Reached heap limit` (exit 3) after about 96-128 MB; with no flag it reaches about
   4 GB before the same failure. The bound is a process abort (exit 3), so 957 reports it as a script failure.
5. **Startup per script**, 10 runs each, wall time including process spawn: a `console.log` script 96-133 ms
   (median about 112 ms); the four-library import script 200-251 ms (median about 212 ms).
Commands and full output: the task 904 report in the SDD ledger.

*Note 2026-12-11, built (task 914):* `monitor run` takes `--format pretty|json|junit`, not `text` (design §17). `junit` is a new
`OutputFormat` member that the CLI's `preAction` hook refuses on every command except `monitor run`; `jsonl` is accepted
on `monitor daemon` as well as `lint --watch` and `preview --watch`.

*Note 2026-12-12, approved by the maintainer the same day:* M16 adds serverless runners, so the same check files can
run every minute in the user's own account on a provider other than production's: AWS Lambda with EventBridge
Scheduler, Cloudflare Workers with Cron Triggers (Workers Paid; scripts refused, validators pre-compiled), and Google
Cloud Run with Cloud Scheduler, through `monitor bundle`, `monitor init --target` and `monitor serve`. The user
deploys; stainlex never deploys, hosts or phones home (D139, approved). Design:
[M16 serverless runners design](../07-implementation/phase-3/m16-serverless-runners-design-v1.md); tasks 1000–1062:
[M16 plan](../07-implementation/phase-3/m16-serverless-runners-plan-v1.md).

*Note 2026-12-12, observed (spike 1002, G14 and G15):* (a) Ajv's standalone code (`ajv/dist/standalone`, Ajv 8.20, with
`code: { source: true, esm: true }` on top of the run's options) emitted every schema probed: the check-file,
environments-file, state and run-report schemas (local options add `allowUnionTypes`, as the Runscope compile does), the
three response schemas of `packages/conformance/fixtures/basic` and the five of `test/fixtures/monitor/cards` (each
through the OpenAPI translator, both 3.0, so the draft-07 `Ajv`), and a hand-made 3.1 schema through `Ajv2020`
(`prefixItems`, `unevaluatedProperties`, `uniqueItems`). No schema failed to emit, so no `matchesSchema` skip is needed
for these. The output holds no `new Function` or `eval`. Its only imports are two Ajv runtime helpers, written as CommonJS
`require` calls even with `esm: true` (that option changes the exports only): `ajv/dist/runtime/ucs2length` (where a
schema has `minLength`/`maxLength`; the check-file schema does) and `ajv/dist/runtime/equal` (`const`, `enum` of
objects, `uniqueItems`). Patterns become `new RegExp(...)` constants, which Workers allow; an unknown `format` is
ignored, as it is at run time with `strict: false`. Task 1009's helper must therefore rewrite those two `require` calls
into static `import ... from 'ajv/dist/runtime/...'` (or a bundler resolves them), since `require` is not defined in an
ES module. (b) The built SDK model holds no `Map` or `Set` anywhere (graph walked from `ISdkModel`; the build contexts
that use them are not part of the result), so `apiModelMapFields` is the empty list, and `JSON.parse(JSON.stringify(model))`
is deeply equal to the model for both fixtures, with no encoding. `ISpecDocument` has no `Map` or `Set` either, but two
fields are not JSON data: `sourceFiles[].rawBytes` is a `Buffer` and `positions` is an object of functions
(`positionOf`, `configOriginOf`). `path`, `bundledDocument`, `document` and `openapiVersion` round-trip exactly, and
`call` steps and `matchesSchema` read only `bundledDocument` and `openapiVersion`; a snapshot therefore keeps those and
drops `sourceFiles` and `positions`. S-8's fallback (refuse `call` steps for Workers) is not needed.

*Note 2026-12-12, observed (task 1001, M16 G5):* the pinned Deno runs a script that uses all four vendored libraries with
its binary and `DENO_DIR` read-only and only `/tmp` writable. Setup: a local linux/amd64 container (never a cloud) from the
`deno` stage of `docker/monitor/Dockerfile` (Deno 2.9.8, downloaded from the `tools/seeds/deno.json` release URL and
checked against its sha256, which the build enforces), plus `packages/monitor/sandbox/runscope-shim.ts` and the seeded
`.cache/deno-dir`, both made read-only (`chmod -R a-w`), run as the non-root `node` user:

```
docker run --rm -i --network none --read-only --tmpfs /tmp --user node -e DENO_DIR=/opt/deno-dir IMAGE   deno run --no-prompt --cached-only --no-config --no-lock --v8-flags=--max-old-space-size=128 /shim/runscope-shim.ts < in.json
```

The script calls `moment`, `_`, `CryptoJS` and `chai` and sets variables from each. Observed: exit `0`, stderr empty,
stdout `{"variables":{"m":"2026","u":"2,4","h":"0cc175b9c0f1b6a831c399e269772661","chai":"function"},"assertions":[],"logLines":[],"error":null}`.
All four libraries load. Deno attempted no write: the run left only the test's own stderr file in `/tmp`, and a `touch`
in `/opt/deno-dir` and in `/` each fails with `Read-only file system`, so a write would have shown on stderr as an error.
Sizes unzipped: the Deno binary 96,055,992 bytes (**92 MB**, 91.6 MiB); `DENO_DIR` 108,415,976 bytes (**107 MB**,
103.4 MiB; 1,221 files, including the SQLite analysis caches and their WAL files).

**G5 answer:** yes, read-only works, so 1011 and 1021 need no copy of `DENO_DIR` to `/tmp`: they ship the binary and
the cache read-only and point `DENO_DIR` at the cache. No fallback was taken. Had Deno needed to write, 1021 would copy
`DENO_DIR` to `/tmp` once per cold start and the bundle summary would count its 107 MB against `/tmp`'s 512 MB minimum.
Not tested here: Lambda's own runtime, its memory limit and its file ownership (the spike is the Linux layout only).

*Note 2026-12-12, M16 built; sign-off pending (task 1062):* the serverless runners (AWS Lambda, Cloudflare Workers,
GCP Cloud Run) are built and merged into `m13-monitor`, with main merged in. The staged gate is green on Windows: install,
harness, lint, typecheck, build, toolchains, the unit, unit-process and e2e projects, determinism (36 fixtures identical
to the 33ae744a baseline), `verify-wiki`, `generate-exports` and `check-phase-gate.py --self-test`. One unit check (M17)
and 11 e2e tests failed on the first run; M17 was fixed by sharing one `specPointerService` instance, and the e2e
failures were stale offline seeds, which passed after a seed refresh (6 files, 91 tests). The open items are on the
[proof page](../07-implementation/phase-3/m16-serverless-runners-proof-v1.md). The maintainer's sign-off is pending.

*Note 2026-12-12, import hardening:* a real Runscope export (33 tests, exported 2019-12-05, from
[github.com/alapanme/Runscope-Test-Export](https://github.com/alapanme/Runscope-Test-Export); no licence, so used as
evidence only and never copied) failed `monitor import runscope` on four shapes: a string `version`, `null` values,
plain-string scripts and `null` optional strings; 31 further public exports from 17 sources add plain-string header
values and `null` variable names. The reader now accepts them, and the comparison, source, Basic auth and subtest names
they show are confirmed, citing them and the BlazeMeter test-detail spec
(<https://help.blazemeter.com/apidocs/api-monitoring/tests_test_detail.htm>, retrieved 2026-12-12). The confirmed list
is the dated note on the [Runscope mapping](../04-migration/runscope-mapping.md) page.

*Note 2026-12-13, Deno setup downloads, observed (task 1110, release 0.1 R2):* spike on the pinned Deno 2.9.8
(Windows binary from the seed; the Linux asset only had its headers read). Network used as D-14 allows: one `curl -sIL`
of the pinned linux-x64 asset and `deno cache` through a local logging proxy; nothing published, no login.

- **Frozen flag.** `deno cache --no-config --lock=deno.lock --frozen <module>` (`--frozen=true`, `--frozen-lockfile`
  also work). It exits 1 with "The lockfile is out of date" when the lock lacks any
  package the module needs (an empty lock, a missing lock file) and with "Failed reading lockfile ... npm package
  'loupe' was not found" when an entry's dependency is absent. An altered integrity fails with "Tarball checksum did not
  match" (exit 1) with or without `--frozen`; `--frozen` is what refuses additions. A pristine lock passes (exit 0)
  into an empty `DENO_DIR`.
- **Lock shape** (version `"5"`, npm-only libraries: no `remote` or `redirects`). `specifiers` maps each `npm:` import
  to its version; `npm` holds every package in the closure, keyed `name@version`, with `integrity` and a
  `dependencies` list of bare names:

  ```json
  { "version": "5", "specifiers": { "npm:chai@4.3.8": "4.3.8" },
    "npm": { "chai@4.3.8": { "integrity": "sha512-vX4Y...", "dependencies": ["assertion-error", "loupe"] } } }
  ```

  The four libraries' integrity values equal the seed pins; the closure is 11 packages (the four plus
  assertion-error 1.1.0, check-error 1.0.3, deep-eql 4.1.4, get-func-name 2.0.2, loupe 2.3.7, pathval 1.1.1,
  type-detect 4.1.0).
- **Registry variable.** `NPM_CONFIG_REGISTRY=http://127.0.0.1:<port>/` is honoured: every request went to the proxy
  (user agent `Deno/2.9.8`, `accept: */*`). An unfrozen run requests 11 packuments (`GET /<name>`) and 11 tarballs
  (`GET /<name>/-/<name>-<version>.tgz`). A frozen run with the full lock requests only the four root packuments
  (`/chai`, `/crypto-js`, `/moment`, `/underscore`) and the 11 tarballs: 15 requests.
- **Fake registry.** A static server replaying those 15 recorded responses (packuments unmodified, their
  `dist.tarball` still naming registry.npmjs.org) served a frozen `deno cache` into a fresh `DENO_DIR` (exit 0, 15
  requests, no other host); Deno builds tarball URLs from the configured registry, not from `dist.tarball`. The same
  fake with an altered lock failed on the checksum.
- **Hosts for `allowedHosts`.** The linux-x64 asset URL answers `302` from `github.com` to
  `release-assets.githubusercontent.com` (a signed, short-lived URL) and then `200`. So the Deno download needs
  `github.com` and `release-assets.githubusercontent.com`; the registry needs `registry.npmjs.org`, or the host of the
  `NPM_CONFIG_REGISTRY` value. UNCONFIRMED: other redirect hosts GitHub may use for other assets or later.
- **Update check.** With stderr piped (not a terminal), `deno run` made no connection (a logging CONNECT proxy saw
  none, though it does see `deno upgrade`'s `dl.deno.land:443`), with and without `DENO_NO_UPDATE_CHECK=1`. A terminal
  run was not observable here (UNCONFIRMED); R-18 sets the variable regardless.

*Note 2026-12-14, scripts run against the pinned lock (task 1132 finding, release 0.1 R2, R-18):* observed on the
pinned Deno 2.9.8 (Windows, seeded binary, offline with the proxies pointed at a closed port).

- **The finding.** Setup's frozen `deno cache` writes npm `registry.json` only for the four libraries the module
  imports; the seven transitive packages keep their tarballs and lose their metadata. A lockless
  `deno run --cached-only --no-lock` then fails offline with `npm package not found in cache: "assertion-error"`, so
  every scripted check failed after setup, in the image and on hosts.
- **The run flags now.** `deno run --no-prompt --cached-only --no-config --frozen --lock=<file>
  --v8-flags=--max-old-space-size=128 [--allow-net=<hosts>] <shim>`, with `DENO_NO_UPDATE_CHECK=1`. Each script run
  writes `denoPins.lock` into its own `os.tmpdir()` directory and removes it after, so a run needs a writable
  temporary directory; a lock that cannot be written fails that step as `script`, never the run. This supersedes
  `--no-lock` in [design §10](../07-implementation/phase-3/m13-monitor-design-v1.md); the spike lines above that show
  `--no-lock` stay as observed.
- **An import outside the lock.** A script's `import()` of an unlocked package rejects inside the shim with
  `Failed loading <registry>/<package>` over the cache a frozen setup writes (Deno re-resolves the graph and lacks
  the transitive metadata), and with `The lockfile is out of date` over a cache holding every package's metadata. Both
  map to one fixed reason naming the pinned libraries, never Deno's `--frozen=false` remedy.
- **Follow-up.** The phase 3 MCP design ([m9 design](../07-implementation/phase-3/m9-mcp-design-v1.md)) plans its Deno
  runs with `--no-lock`. If that path loads npm packages from a frozen cache it repeats this failure and conflicts
  with R-18.

*Note 2026-12-14, release 0.1 is built, pending R8 (task 1156):* the monitor ships in the bundled `@stainlex/cli`
package, with `stainlex monitor setup` downloading the pinned Deno and script libraries into the user's cache (R-2),
and as the image `ghcr.io/stainlexhq/stainlex-monitor` with them preinstalled (R-4);
`docker/monitor/compose.example.yml` runs the published image. The release gate checked that the built AWS Lambda
runner bundle no longer carries `--no-lock`. Nothing is published yet: the image and the npm package are the
maintainer's R8 launch in the [release 0.1 plan](../07-implementation/release-0.1/release-0.1-plan-v1.md).


*Note 2026-12-29, M22, the monitor groundwork for the status page ([F50](f50-status-page.md)):* a run executes 16 checks at
once, stops starting checks before its host's time limit (a check not reached is `notRun`, no failure and no alert) and
stores its finished checks every 15 seconds. The state keeps the newest 500 outages of each check. Daily figures have files
of their own, kept 400 days, and the run history summary no longer holds days. A private status feed per location names
the failing checks and since when (D1 keeps none). Upgrading from 0.4.3 needs no step but the new D1 table, alarms nobody,
and going back to 0.4.x shows no uptime until the next upgrade. The proof is
[the M22 proof](../07-implementation/phase-4/m22-proof-v1.md); the guide's section is "What changes when you upgrade" in
[history and dashboard](../../docs/cli/guides/monitor-history-and-dashboard.md).

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F4](f04-diagnostics.md), [F6](f06-resources-and-methods.md),
[F10](f10-client-and-environments.md), [F11](f11-authentication.md), [F12](f12-retries-timeouts-idempotency.md),
[F20](f20-target-contract.md), [F35](f35-tests-and-mock-server.md), [F42](f42-stainlex-cli.md)
**Applies:** [P1, P3, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-12-29 (status).** `in-progress`: the monitor ships in 0.4. Acceptance 4, 5 and 7 pass. Acceptance 1 (real Runscope exports), 2 (a timed first-Slack-message walk), 3 (the 24-hour daemon soak) and 6 (a recorded fresh-agent trial) pass only on synthetic or parse-level tests and wait on the maintainer (tasks 989, 981, 983 and 986). Proof: [M15 proof](../07-implementation/phase-3/m15-monitor-proof-v1.md), with the runners in [M16](../07-implementation/phase-3/m16-serverless-runners-proof-v1.md) and the gaps in [M17](../07-implementation/phase-3/m17-monitor-gaps-proof-v1.md).

**2027-01-01 (status).** `in-progress`. Acceptance 6 passes: a fresh agent created, ran, debugged and scheduled a monitor with the guide alone. The automated part of acceptance 2 passes (`f48-acceptance-2` in `test/e2e/f48-acceptance-2.e2e.spec.ts`); a person with a stopwatch is open. Acceptance 3 is not met by 0.5.1: in Docker each run of a 1-minute schedule started a little later than the one before, and after an hour one run was missing. The daemon now counts from the minute a run was due (`monitor-daemon.service.spec.ts`), and the 24 hours have to be run again on a release that holds it. Acceptance 1 waits for the maintainer's real exports. Proof: [M15 proof v2](../07-implementation/phase-3/m15-monitor-proof-v2.md).
