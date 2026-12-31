---
title: F50 status page plan, tasks 5 (v1) — the monitor link, operation, the Preview gate (M24, 1763–1780)
version: 1
status: approved by the user 2026-12-29
milestone: M24
---

# F50 status page plan, tasks 5

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`** `packages/status-server/src/`,
**`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`** `packages/monitor-runners/src/`,
**`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A spec sits beside its file.

## M24, continued — the monitor link, public files, operation and the Preview gate (1763–1780)

### Task 1763: reading the feed (M)
- **Goal.** Once a minute the admin knows the state of every component's checks.
- **Files.** Create `S/enums/signal-state.enum.ts`, `S/services/signal-state.service.ts`, `check-verdict.service.ts`,
  `V/services/feed-reader.service.ts`, `V/interfaces/i-feed-read.ts`.
- **Depends on.** 1707, 1724, 1732, 1748, 1755.
- **Build.** [Part 2 §6.2 to §6.4][d2] and the signal table of [appendix 2 §I][a2]. Rules are pure; the reader only
  fetches, with the monitor's own variables and a key that may only read (X-1).
- **Failing tests first.** `it('confirms after two failures two minutes apart')`; `it('confirms a check that fails every
  other run')`; `it('is clear only after five minutes and two passes')`; `it('treats a skipped check as unknown and
  tells the team')`, with `CheckUnknown`; `it('treats an old feed as quiet, never as down')`, with `FeedQuiet`;
  `it('starts the clear time when a quiet feed returns')`; `it('uses the quorum of the monitor over several
  locations')`; `it('calls a component degraded when its checks are only slow')`; `it('leaves skipped and not-run
  letters out of the count')`.
- **Done when.** The recorded feeds of [part 3 §19][d3] are fixtures here and in 1764.
- **Risk.** Low.

### Task 1764: drafts (M)
- **Goal.** A failure prepares one draft, and one click publishes it.
- **Files.** Create `S/services/draft-rule.service.ts`, `draft-cover.service.ts`, `draft-text.service.ts`,
  `V/services/draft-alert.service.ts`.
- **Depends on.** 1751, 1754, 1763.
- **Build.** [Part 2 §6.4 and §6.5][d2]; "what follows from a state" in [appendix 2 §I][a2].
- **Failing tests first.** `it('has a draft and an alert within five minutes and nothing public')`; `it('publishes with
  the time of the first failure')`; `it('makes one draft from two hours of flapping')`; `it('opens a draft five minutes
  after maintenance that did not help')`; `it('opens nothing again for a failure a person dismissed')`; `it('withdraws a
  draft that recovered and offers it as a past incident')`; `it('joins failures within ten minutes')`; `it('never
  publishes from the link alone')`; `it('names no check and no error text')`; `it('repeats the alert after 10, 30 and 60
  minutes, once each, restarts included')`.
- **Done when.** The rule reads states only; a skipped minute changes nothing.
- **Risk.** High: false or missing drafts decide whether people trust it.

### Task 1765: automatic, per component (S)
- **Goal.** A component may publish by itself, with a brake.
- **Files.** Create `S/services/automatic-incident.service.ts`; change `V/services/component-screen.service.ts`.
- **Depends on.** 1750, 1764.
- **Build.** [Part 2 §6.6][d2]. The second switch, about subscribers, comes with 1796.
- **Failing tests first.** `it('publishes and resolves by itself')`; `it('changes nothing after a person has added an
  update')`; `it('goes back to drafts after three in a day and says why')`; `it('waits for the catch-up')`;
  `it('resolves nothing after one good run from a quiet feed')`.
- **Done when.** All of acceptance 8 passes.
- **Risk.** Low, after 1764.

### Task 1766: the `/api/v2` files (M)
- **Goal.** Tools that read Statuspage's JSON read ours.
- **Files.** Create `S/services/api-v2-summary.service.ts`, `api-v2-incident.service.ts`, `api-v2-component.service.ts`,
  `S/interfaces/i-api-v2-summary.ts` and its parts.
- **Depends on.** 1726, 1735.
- **Build.** The JSON rows of [appendix §E][a1]; [part 3 §11][d3].
- **Failing tests first.** `it('has every key of the live files, with the same types')`, from the lists in [raw
  15][r15]; `it('shows a cancelled maintenance as completed with a last update')`; `it('gives null for what we do not
  have')`.
- **Done when.** The `indicator` under maintenance is `maintenance`, as seen in task 1800 (changed 2026-12-30; it was `none`, UNCONFIRMED).
- **Risk.** Low.
- **SP rows.** SP-18, SP-169, SP-170, SP-171, SP-172.

### Task 1767: RSS and Atom (S)
- **Goal.** People can follow the page without an address.
- **Files.** Create `S/services/feed-document.service.ts`, `rss-feed.service.ts`, `atom-feed.service.ts`.
- **Depends on.** 1734.
- **Build.** The feed row of [appendix §E][a1].
- **Failing tests first.** `it('passes the RSS and Atom rules')`; `it('keeps the id of an entry when it is updated')`;
  `it('shows hostile text as text in a reader')`.
- **Done when.** Both are drawn by the pass and by the CLI alike.
- **Risk.** Low.
- **SP rows.** SP-71, SP-72.

### Task 1768: Home, the log and conflicts (M)
- **Goal.** What is wrong, what waits for me, what is planned.
- **Files.** Create `V/services/home-screen.service.ts`, `home-checklist.service.ts`, `change-log-screen.service.ts`,
  `conflict-screen.service.ts`.
- **Depends on.** 1742, 1749.
- **Build.** Screens 1 and 9 of [appendix §D][a1]; [part 2 §9.1][d2].
- **Failing tests first.** `it('shows a conflict until a person adds or discards it')`; `it('shows not published yet
  while the store refuses')`; `it('shows the page as healthy when nothing waits')`; `it('keeps the public store and the
  log apart for a viewer')`.
- **Done when.** Every state of [part 1 §2][d1] that the team must act on has a line on Home.
- **Risk.** Low.

### Task 1769: backup and restore (M)
- **Goal.** A lost disk costs an hour of drafts, never the page.
- **Files.** Create `V/services/backup.service.ts`, `backup-keep.service.ts`, `S/services/restore-catch-up.service.ts`,
  `C/services/status-backup-command.service.ts`, `status-restore-command.service.ts` and their pages.
- **Depends on.** 1732, 1742, 1748.
- **Build.** [Part 3 §16.2][d3], over `backUp` of 1722 and the backup store's own variables.
- **Failing tests first.** `it('brings back incidents published after the backup')`; `it('does not count a backup that
  fails its check')`, with `BackupMissing` after a day; `it('starts no restore after ordinary CLI writes')`; `it('keeps
  the clock and mail off until an owner has looked')`; `it('asks about an incident the page no longer shows')`;
  `it('refuses to restore under a running server')`.
- **Done when.** A restore on an empty folder gives the same page.
- **Risk.** The backup holds personal data from Core on. Its key belongs to nothing else.

### Task 1770: clean-up and upgrades (S)
- **Goal.** Old rows go, and a bad upgrade goes back.
- **Files.** Create `S/services/retention.service.ts`, `V/services/upgrade.service.ts`.
- **Depends on.** 1769.
- **Build.** [Part 3 §16.3 and §16.4][d3], for the tables that exist.
- **Failing tests first.** `it('deletes one of every kind of old row with all its neighbours present')`; `it('backs up
  before a schema step')`; `it('leaves the page alone when a step fails')`.
- **Done when.** The deletion test lists its tables from the schema, so a new table without a rule fails it.
- **Risk.** Low.

### Task 1771: `status init` (M)
- **Goal.** Five steps from nothing to a live page.
- **Files.** Create `S/services/init-plan.service.ts`, `init-store-check.service.ts`,
  `packages/status/templates/compose.yml`, `C/services/status-init-command.service.ts`,
  `docs/cli/commands/status-init.md`; change the command groups and golden.
- **Depends on.** 1732, 1739.
- **Build.** [Part 1 §0.1][d1]; the `init` row of [appendix §C][a1]. Templates ship inside the CLI tarball
  (`tools/lib/ship-assets.mjs`).
- **Failing tests first.** `it('writes files that serve accepts unchanged')`; `it('says what is wrong with the store and
  its address')`, with `PublicAddressWrong`; `it('overwrites no file that is there')`; `it('writes one trusted proxy')`;
  `it('puts the key in .env and nowhere else')`; `it('writes a monitor check for the page')`; `it('writes the three sets
  of store variables, the page's own filled in')`; `it('warns that a gs store leaves the laptop out')`, with
  `StoreOnlyFromGoogle`.
- **Done when.** The line it prints is the whole of step 4.
- **Risk.** Low.

### Task 1772: `status export` (S)
- **Goal.** A team can take everything out.
- **Files.** Create `V/services/export.service.ts`, `C/services/status-export-command.service.ts`,
  `docs/cli/commands/status-export.md`.
- **Depends on.** 1740.
- **Build.** The `export` row of [appendix §C][a1].
- **Failing tests first.** `it('exports every table but holds no secret or hash')`; `it('gives the same bytes twice')`.
- **Done when.** A new table that is not exported fails the test.
- **Risk.** Low.

### Task 1773: the image (M)
- **Goal.** `docker compose up -d` starts the page, the monitor and the proxy.
- **Files.** Create `docker/status/Dockerfile`, `healthcheck.mjs`, `smoke-test.sh`, `tools/status-docker.spec.ts`;
  change `.github/workflows/release.yml`, `.gitignore`.
- **Depends on.** 1748, 1771.
- **Build.** [Part 3 §20][d3]. The same npm package as the monitor's image; the rehearsal image name follows the
  monitor's.
- **Failing tests first.** `it('pins the base image by digest')`; `it('runs as a user that is not root')`; the smoke
  test: start, link, publish, kill, start, still there.
- **Done when.** A rehearsal release builds it, and the end-to-end test of 1743 also runs against the container.
- **Risk.** Low. The monitor's image is the pattern.
- **SP rows.** SP-149.

### Task 1774: `status doctor` (M)
- **Goal.** One command says what is wrong and what to do.
- **Files.** Create `V/services/doctor.service.ts`, `doctor-store.service.ts`, `doctor-address.service.ts`,
  `doctor-host.service.ts`, `api-doctor.service.ts`, `N/services/node.dns-lookup.ts`,
  `C/services/status-doctor-command.service.ts`, `docs/cli/commands/status-doctor.md`.
- **Depends on.** 1743, 1756, 1762, 1763, 1769.
- **Build.** [Part 3 §16.1][d3], less the mail checks of 1793; the address checks of [part 3 §11][d3]; `GET P/doctor` of
  [appendix §D][a1]. Providers are compared by the host names in the feed (X-5), through the DNS port.
- **Failing tests first.** `it('says which of index, type, cache and cross-origin header is missing')`, with
  `PublicAddressWrong`; `it('asks about Always Online when Cloudflare answers')`, with `AlwaysOnline`; `it('warns when a
  proxy is not trusted')`, with `ProxyNotTrusted`; `it('says how old the last backup and the last drill are')`, with
  `DrillDue`; `it('warns when the page or the admin shares a provider with a checked address')`, with `SharedProvider`;
  `it('goes on after a check that fails')`; `it('tests each store with its own variables')`; `it('warns about a gs
  store')`; `it('finds a monitor feed that can be read without a key')`, with `HostsNotSeparate`.
- **Done when.** Every check prints one next step, and the exit code is 1 only for an Error.
- **Risk.** Low.

### Task 1775: security evidence (M)
- **Goal.** The reviewer has tests, not promises.
- **Files.** Create `test/e2e/f50-security.e2e.spec.ts`, `V/services/route-walk.spec.ts`,
  `wiki/07-implementation/phase-4/preview-security-evidence-v1.md`.
- **Depends on.** 1743, 1750, 1752, 1753, 1757, 1758, 1762, 1765, 1766, 1767, 1768.
- **Build.** Each row of the table in [part 3 §15][d3], with the test that proves it.
- **Failing tests first.** `it('calls every route as every role, with no session and from another origin')`; `it('shows
  hostile text as text on the page, in the admin and in feeds')`; `it('finds no private string in any published file or
  log line')`; `it('serves no script the policy does not allow')`.
- **Done when.** The walk reads the route table, so a new route is tested without a new test. The walk also compares the
  table with [appendix §D][a1].
- **Risk.** It will find things. Fixes go back to the task that owns the file.

### Task 1776: everyone can use it (M)
- **Goal.** WCAG 2.2 AA by machine. *(Until 2026-12-30 also by a person; the user waived that, D270.)*
- **Files.** Create `test/e2e/f50-accessibility.e2e.spec.ts`; change the page and admin styles.
- **Depends on.** 1734, 1737, 1750, 1752, 1753, 1768.
- **Build.** The accessibility point of [part 3 §11][d3].
- **Failing tests first.** `it('passes the WCAG 2.2 AA rules on every page, light and dark')`; `it('has targets of 44
  pixels')`; `it('reaches everything by keyboard in reading order')`.
- **Done when.** The tests pass. The walk by a person with a screen reader stays open in the proof page, for whoever offers,
  and nothing waits for it (D270). Until somebody has done it, no text says more than that machines checked it.
- **Risk.** The checker is a new dev dependency: check licence and age.

### Task 1777: Preview's documents (M)
- **Goal.** Set up, run and rescue a page from the docs alone.
- **Files.** Create `docs/cli/quickstarts/status-page.md`, `docs/cli/guides/status-page-hosting.md`,
  `status-page-sign-in.md`, `status-page-outage.md` (the runbook), `docs/agents/status.md`; change the two `index.md`
  files, `docs/cli/environment.md`; regenerate the CLI reference and `skills/stainlex/SKILL.md`.
- **Depends on.** 1762, 1771, 1772, 1773, 1774.
- **Build.** The hosting rule of [part 1 §1][d1]; [part 3 §12][d3] for agents; restore and upgrade from [part 3
  §16][d3]; the store variables of [appendix §B][a1], that `gs://` leaves the laptop out, and that the monitor's feed
  must never be public.
- **Failing tests first.** `it('runs every command block of the quickstart')`; `it('names every Status code in the
  docs')`.
- **Done when.** Someone who has never seen stainlex has a live page in 15 minutes, by the clock.
- **Risk.** Needs a person who has not seen it.

### Task 1778: a real outage drill (S, with the user)
- **Goal.** Prove the rescue on real machines, not in CI.
- **Files.** Create `wiki/07-implementation/phase-4/preview-drill-v1.md`.
- **Depends on.** 1777.
- **Build.** Gate G2 of the [plan][pl]. A real store and CDN, a real server.
- **Failing tests first.** None: the script of the drill is written first, with the expected result of each step.
- **Done when.** Every step has a time and a result, and each surprise has a task or a line in the runbook.
- **Risk.** Needs accounts and an hour of the user.
- **Status.** Held 2026-12-30 in a short version: every step has a time and passed ([record](preview-drill-v1.md)). Two small surprises wait for
  later, and nobody has signed.

### Task 1781: custom CSS (S)
- **Goal.** A team changes any colour, font, space or shape of its page.
- **Files.** Create `S/services/custom-style.service.ts`; change `V/services/settings-screen.service.ts`,
  `S/services/page-shell.service.ts`, `S/constants/schema-step-1.constant.ts` (`customCss` on the page).
- **Depends on.** 1753.
- **Build.** D263. The CSS is a published file of its own, loaded after ours, up to 100 KB. It cannot end the page or load
  a script. The class names and `--status-*` names it may rely on are in the look guide.
- **Failing tests first.** `it('loads the own style after ours, as a file')`; `it('shows the page as another brand with
  CSS alone')`; `it('keeps the admin unchanged by the page style')`; `it('lets only an owner change it')`.
- **Done when.** The other brand of the approved mockup is drawn from its stylesheet.
- **Risk.** A broken style hides news. The settings preview comes before Save, and `status publish --plain` leaves it out.
- **SP rows.** SP-153.

### Task 1782: custom HTML header and footer (M)
- **Goal.** The page carries the team's own header and footer.
- **Files.** Create `S/services/custom-html.service.ts`; change `V/services/settings-screen.service.ts`,
  `settings-preview.service.ts`, `S/services/page-shell.service.ts`, `S/constants/schema-step-1.constant.ts`
  (`customHeaderHtml`, `customFooterHtml`).
- **Depends on.** 1781.
- **Build.** D263. No scripts, event attributes, frames, forms or `javascript:` addresses: the text is refused with the
  place and the reason, never changed quietly. The page's Content-Security-Policy holds even if a check fails. The
  admin shows it only in the frame that cannot reach the admin.
- **Failing tests first.** `it('refuses a script, an event attribute and a javascript address, and names the place')`;
  `it('refuses a frame and a form')`; `it('runs no script even when a refused text is written to the database')`;
  `it('never draws the own HTML inside the admin')`; `it('keeps the page whole when a tag is left open')`; `it('lets only
  an owner change it')`.
- **Done when.** The page passes its accessibility checks with a custom header and footer.
- **Risk.** High: hostile or careless HTML. It is part of the review of 1779.
- **SP rows.** SP-154.

### Task 1783: the API's documentation in the admin (M)
- **Goal.** Anybody who is signed in finds out how to call the API, and tries it, without leaving the admin.
- **Files.** Create `V/constants/api-document.constant.ts` and the parts beside it, `V/services/api-screen.service.ts`,
  `api-screen-content.service.ts`, `V/browser/api-trial.ts`, `tools/generate-status-api-reference.mjs`,
  `docs/cli/guides/status-page-api.md`; change `V/constants/admin-menu.constant.ts`, `security-headers.constant.ts`.
- **Depends on.** 1761, 1782.
- **Build.** D264. One OpenAPI 3.1 document; the screen, its download and the public page are made from it. The key that a
  person pastes stays in the field.
- **Failing tests first.** `it('has every call of the route table, with its scope, and no other')`; `it('describes every
  field a call reads, and no other')`; `it('describes every field of every real answer')`; `it('opens for every role, and
  for no key')`; `it('allows calls to our own host on this page alone')`; `it('sends nothing but reading calls from the
  document, without the session')`; `it('keeps the key in the field')`; `it('shows an answer as text')`; `it('is named
  nowhere on the public page')`; `it('is read by stainlex without a diagnostic')`.
- **Done when.** Every example is taken by the real API as it stands, but for `YOUR_KEY` and the ids.
- **Risk.** A place to paste keys is a place to steal them: it is part of the review of 1779.
- **SP rows.** SP-173.

### Task 1779: security review by a person (S, a person)
- **Goal.** Gate G3: a named person reviews the released status page and signs. *(Until 2026-12-30 the release waited for it, D270.)*
- **Files.** Change `wiki/07-implementation/phase-4/preview-security-evidence-v1.md` (findings and signature).
- **Depends on.** 1775, 1777.
- **Build.** D260 and [part 3 §15][d3]. The agent prepares and fixes; it never signs.
- **Failing tests first.** One for each finding, before its fix. Fixes go out in a fix release.
- **Done when.** The person has signed, with the commit they reviewed, and the texts for users that say "no outside person
  has reviewed" are corrected.
- **Risk.** Finding the person takes longer than the review. Ask when M23 ends.

### Tasks 1815, 1816, 1817: the README and the website (M, S, M)
- **Goal.** A stranger learns from the README and from stainlex.dev what the status page is, and what it cannot do yet.
- **1815, the plan.** All texts, pictures, keywords and the proof of every claim. The user approves it before anything is built.
- **1816, the README.** Its part and picture, on the release branch, so it is public with the release. Depends on 1777, 1815.
- **1817, the website.** The product page with its looping story, "Statuspage alternative", menu, home page, docs, changelog.
  Depends on 1777, 1815. Merged on the day of the release.
- **Build.** Nothing reads as if it were there before it is: subscribers and the import come with Core. Every named tool has its
  logo, every comparison a source.
- **Done when.** Every command was run, links and keywords are checked, both walks of a UI review pass at 390 and 1440 (by
  keyboard and with reduced motion too), and the user has seen it.
- **Risk.** Low. A claim whose task does not land comes out.

### Task 1780: the Preview gate (S)
- **Goal.** Release Preview.
- **Files.** Create `wiki/07-implementation/phase-4/preview-proof-v1.md`; change `wiki/02-spec/f50-status-page.md`
  (dated note).
- **Depends on.** 1711, 1770, 1776, 1778, 1816, 1817. Not 1779, which follows the release (D270).
- **Build.** Acceptance 1 to 22 of [F50][f50], one line each with its test, run and date; of 22 the automated part (D270).
- **Failing tests first.** None new: every acceptance line names a test that exists.
- **Done when.** The full gate is green and the user says release.
- **Risk.** Low.

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [d2]: f50-status-page-design-2-v1.md [d3]:
f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md [a2]: f50-status-page-design-appendix-2-v1.md
[pl]: f50-status-page-plan-v1.md [r15]: ../../99-method/raw/15-statuspage-atlassian-research.md
