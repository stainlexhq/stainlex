---
title: M17 monitor dashboard and run report mockups (v1)
version: 1
status: approved 2026-12-18, with one change (fonts)
milestone: M17
---

# Monitor dashboard and run report mockups (v1)

Task 1217. Static mockups of the three pages M17 adds or redesigns: the dashboard index and a check page that
`stainlex monitor dashboard` writes ([design §4.7](m17-monitor-gaps-design-v1.md#47-the-dashboard-g-6-g-7)), and the
per-run HTML report that `monitor run` writes, moved to the same theme
([design §4.11](m17-monitor-gaps-design-v1.md#411-look-and-feel-the-dashboard-and-the-run-report-g-27)). Each page is
in light and dark, at desktop (1280 px) and narrow (390 px) widths. Nothing here is code: tasks 1215 (dashboard) and
1218 (run report) build these once the maintainer approves them.

## The files

Open them straight from disk; each is one self-contained HTML file.

| Page | Mockup | What it shows |
|---|---|---|
| Dashboard index | [index.html](m17-monitor-ui-mockups-v1/index.html) | the verdict, one row per check: status and the last 50 runs per location, uptime for 24 h, 7 d and 30 d, p95, the last failure |
| Check page | [checks/booking-lifecycle.html](m17-monitor-ui-mockups-v1/checks/booking-lifecycle.html) | the open incident and its claim, status and uptime per location, daily bars over `keepDays`, the p95 trend, the failure list, the deliveries of each alerting run |
| Run report | [run-report.html](m17-monitor-ui-mockups-v1/run-report.html) | the run's verdict, `runId` and `location`, a check table, each step's request, response, timing, extracted variables and assertions with expected and actual, the deliveries, the heartbeat, the diagnostics |

The paths follow the dashboard's output keys (appendix §C.1: `index.html`, `checks/<check>.html`). Only
booking-lifecycle has a check page in the mockup; the others would look the same.

## The data

The checks are the hands-on guide's demo set (booker-auth, booking-lifecycle, httpbin-features, posts-contract
against the public restful-booker, httpbin and JSONPlaceholder demo APIs) plus one partner-sandbox check, run every 5
minutes in two locations, `default` and `eu-west`, with `quorum: { minFailingLocations: 2 }`. The step results of the
run report are those of the guide's real run, re-timed. The story:

- booking-lifecycle fails in both locations from 2026-12-18 09:05 UTC: step 3, read booking back, asserts
  `json $.bookingdates.checkin equals "2026-12-25"` and the API returns `"2026-12-24"`. Steps 4 to 9 are not run.
- eu-west wins the claim (appendix §C.3) and sends the change to the four channels of appendix §B: team-slack,
  oncall (PagerDuty `trigger`) and api-team-mail are sent; incident-hook (webhook) fails after 3 attempts with 503.
  default records the same four deliveries as `deduplicated`, claimed by eu-west (design 2 §7.5).
- Because a delivery failed, the heartbeat pings `{{env.HEARTBEAT_FAIL_URL}}` (design 2 §6).
- httpbin-features passes on attempt 2 of 3 (a retried check; the report keeps the last attempt's steps only).
- partner-sandbox is skipped in eu-west in the last 2 runs: `{{env.PARTNER_TOKEN}}` is not set there.
- Earlier history: a 45-minute outage on 2026-12-03 in both locations, 3 missed runs in default on 2026-12-09.

The shapes are appendix §A.2 (`runId`, `location`, `deliveries`, `heartbeat`), §A.3 (the failure detail) and §A.4
(the summary: `recent` 50, `days` with `latencyBuckets`, `lastFailure`). p50 and p95 are shown as `≤` the bucket
bound reached, since §A.4 makes them approximate.

Uptime is over the rolling 24 h, 7 d and 30 d before 09:20 UTC: 288, 2,016 and 8,640 scheduled runs per location,
less the missed ones (a missed run did not run, so it is not counted), with a skipped run counted as failing. For
booking-lifecycle: 4 failed of 288 (98.61%) and 4 of 2,016 (99.80%) in each location; over 30 d, default 13 of 8,637
(99.85%, 3 missed on 2026-12-09) and eu-west 14 of 8,640 (99.84%); the index's combined figures are 8 of 576, 8 of
4,032 and 27 of 17,277. Run ids are valid ULIDs whose time part decodes to the run's start (`01MA46BG…` is
2026-12-18 09:05 UTC).

## The look

- **Tokens.** Every colour, size, radius and space is a value of the website's `app/assets/css/tokens.css` (G-27 (a)),
  light values by default and the `.dark` values under `prefers-color-scheme: dark`. Passed is `--color-link` (text)
  and `--color-secondary` (marks); failed is `--color-danger`; skipped, not run and deduplicated are
  `--color-text-muted`. The header band uses `--grid-cell`, the site's grid. The tokens have no warning colour, and
  the pages need none.
- **Fonts.** Host Grotesk and Martian Mono are web fonts, which a self-contained page cannot load. The pages use the
  tokens' own fallbacks: `ui-sans-serif, system-ui, …` and `ui-monospace, monospace`.
- **Status is a word and a mark.** Every status is written (Passed, Failing, Skipped, Not run, Sent, Failed,
  Deduplicated) beside a mark whose shape also differs: a dot for passed, a square for failed, a ring for the
  muted states. In the run strips a failed run is a full-height tick and a passed run a short one, so the strip reads
  in greyscale. Each strip and chart has a text alternative, and the check page lists every day with failures or
  missed runs as text.
- **No motion, no script.** The pages have no `<script>`, no transitions and no external request. Passed checks'
  steps fold into a native `<details>`; failed checks' steps are open.
- **Narrow widths.** The index rows and every data table reflow into labelled stacks below 640–760 px; nothing scrolls
  sideways.

## Screenshots

Full-page captures, taken with Playwright (Chromium) from `file://`.

| Page | Light | Dark |
|---|---|---|
| Index, desktop | ![Dashboard index, light, desktop](m17-monitor-ui-mockups-v1/screenshots/index-light-desktop.png) | ![Dashboard index, dark, desktop](m17-monitor-ui-mockups-v1/screenshots/index-dark-desktop.png) |
| Index, narrow | ![Dashboard index, light, narrow](m17-monitor-ui-mockups-v1/screenshots/index-light-narrow.png) | ![Dashboard index, dark, narrow](m17-monitor-ui-mockups-v1/screenshots/index-dark-narrow.png) |
| Check page, desktop | ![Check page, light, desktop](m17-monitor-ui-mockups-v1/screenshots/check-light-desktop.png) | ![Check page, dark, desktop](m17-monitor-ui-mockups-v1/screenshots/check-dark-desktop.png) |
| Check page, narrow | ![Check page, light, narrow](m17-monitor-ui-mockups-v1/screenshots/check-light-narrow.png) | ![Check page, dark, narrow](m17-monitor-ui-mockups-v1/screenshots/check-dark-narrow.png) |
| Run report, desktop | ![Run report, light, desktop](m17-monitor-ui-mockups-v1/screenshots/report-light-desktop.png) | ![Run report, dark, desktop](m17-monitor-ui-mockups-v1/screenshots/report-dark-desktop.png) |
| Run report, narrow | ![Run report, light, narrow](m17-monitor-ui-mockups-v1/screenshots/report-light-narrow.png) | ![Run report, dark, narrow](m17-monitor-ui-mockups-v1/screenshots/report-dark-narrow.png) |

## Checks run on the mockups

axe-core is not in the repository's dependencies, so the scan is a Playwright script run against each page in both
modes at both widths (12 runs) with every `<details>` opened. It measures, on the rendered page:

- **Text contrast.** Every visible text node and every narrow-layout `data-label`, its colour blended over the
  composited background of its ancestors, against 4.5:1 (3:1 for large text). 0 failures; lowest ratio 4.93 in
  light, 7.26 in dark.
- **Marks.** Strip ticks, the red share of the daily bars and the latency lines against 3:1. 0 failures; lowest 3.19
  (the light pass tick on the failing row's tint).
- **Structure.** `lang="en"`; one `<header>` (banner), one `<main>`, one `<footer>` (contentinfo) on every page, a
  breadcrumb `<nav>` on the check page; one `h1`, no skipped heading level; every `role="img"` labelled; every table
  has header cells; a skip link to `#main`; no `<script>`.
- **External requests.** 0 requests other than `file:` across the 12 loads, and a static scan of the HTML finds only
  in-page anchors and relative links: no `src`, no `url(…)`, no `@import`, `<link>`, `<script>`, `<img>` or frame.

The token pairs, computed from the hex values (WCAG 2.x relative luminance):

| Mode | Foreground | Background | Ratio |
|---|---|---|---|
| light | text `#0e1a14` | surface `#ffffff` | 17.85 |
| light | text-muted `#56615b` | surface / raised / fail tint | 6.45 / 6.22 / 5.94 |
| light | link `#0a7a55` (passed) | surface / raised | 5.35 / 5.15 |
| light | danger `#b42318` (failed) | surface / fail tint | 6.57 / 6.05 |
| light | secondary `#0f9d6e` (pass mark, non-text) | surface / fail tint | 3.46 / 3.19 |
| dark | text `#e8f2ec` | surface `#0a110d` | 16.69 |
| dark | text-muted `#9aaba1` | surface / raised / fail tint | 7.93 / 7.51 / 7.28 |
| dark | link `#34c38f` (passed) | surface / raised | 8.51 / 8.06 |
| dark | danger `#ff8a7a` (failed) | surface / fail tint | 8.34 / 7.66 |

The fail tint is `--color-danger` mixed 5% (light) or 7% (dark) into the surface.

## Where the theme will live

Per G-27 (a), the website's `tokens.css` stays the source. Tasks 1215 and 1218 add a generated copy of the values
these pages use inside stainlex, beside the run report's style in `packages/monitor/src/constants/`
(today `html-run-report.constant.ts`), shared by the run report and the dashboard; the website's `sync-stainlex-data`
check fails when that copy drifts. The mockups inline the same values by hand, once, for review only.

## For the maintainer to decide

1. **Approve the three pages**, or name the changes.
2. **Uptime across locations.** The index shows one uptime per check, counting every run in both locations; the
   check page splits it per location. Alternative: per location on the index too (wider rows).
3. **A skipped run counts against uptime**, as it fails the run today (`check-transition.service.ts`). Alternative:
   leave skipped runs out of uptime.
4. **Index order.** Failing checks first, then by name. Alternative: by name only.

## Approved by the maintainer on 2026-12-18

The three pages are approved, with one change: use the website's fonts, Host Grotesk and Martian Mono, instead of the
system fallbacks. The build tasks 1215 and 1218 embed them as ruling R7 sets out: vendored OFL woff2 latin subsets,
inlined as `@font-face` data URIs, so the pages stay self-contained.

The answers to the questions above:

1. One uptime figure per check across locations on the index, as mocked.
2. Skipped runs count against uptime.
3. Failing checks first, then by name.
