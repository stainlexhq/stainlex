---
title: F50 status page plan, tasks 4 (v1) — the admin, sign-in and the API (M24, 1745–1762)
version: 1
status: approved by the user 2026-12-29
milestone: M24
---

# F50 status page plan, tasks 4

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`** `packages/status-server/src/`,
**`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`** `packages/monitor-runners/src/`,
**`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A spec sits beside its file.

## M24 — the admin, its screens, sign-in and the API (1745–1762)

### Task 1745: the web shell (M)
- **Goal.** One table of routes, and a handler that nothing can bypass.
- **Files.** Create `V/interfaces/i-route.ts`, `V/services/request-handler.service.ts`, `route-table.service.ts`,
  `admin-shell.service.ts`, `admin-form.service.ts`, `V/constants/admin-style.constant.ts`,
  `N/services/node-http-server.service.ts`.
- **Depends on.** 1720, 1723.
- **Build.** [Part 1 §3][d1] on frameworks; the limits and the route of the admin's own assets in [appendix §D][a1]
  (X-6); the limits and content policy of [part 3 §15][d3]; the client address by `trustedProxies`.
- **Failing tests first.** `it('fails the build for a route with no role')`; `it('refuses a body over 256 KB before
  reading it all')`; `it('believes X-Forwarded-For for the trusted number of proxies only')`; `it('sends a policy that
  allows no inline script')`; `it('ends a request that takes too long')`; `it('fails the build for a route with no limit
  or scope')`; `it('serves its own assets by hash and nothing else from disk')`.
- **Done when.** A handler is a function from `Request` to `Response`; only one file knows `node:http`.
- **Risk.** Low. The table must match appendix §D; the walk of 1775 compares them.

### Task 1746: sessions, roles and forged requests (M)
- **Goal.** Only the right person, from our own page, changes anything.
- **Files.** Create `V/services/session.service.ts`, `access-guard.service.ts`, `request-forgery-guard.service.ts`,
  `rate-limit.service.ts`, `V/enums/member-role.enum.ts`, `V/interfaces/i-session.ts`.
- **Depends on.** 1745.
- **Build.** [Part 2 §9.3][d2]; rows 1, 2, 6 and 12 of the table in [part 3 §15][d3].
- **Failing tests first.** `it('refuses a post from another origin')`; `it('refuses a post without the form token')`;
  `it('changes the session at sign-in')`; `it('stores only the hash of a session')`; `it('asks for a fresh sign-in
  before a dangerous action')`; `it('ends a session at once when an owner says so')`; `it('answers 429 with Retry-After
  over the limit')`.
- **Done when.** Every guard runs before the handler and none can be skipped by a route.
- **Risk.** High: a mistake here opens the page to strangers. First on the reviewer's list (1779).
- **SP rows.** SP-127, SP-132.

### Task 1747: `status sign-in-link` (S)
- **Goal.** The first owner, and the way in when the provider is down.
- **Files.** Create `V/services/sign-in-link.service.ts`, `V/services/member.service.ts`,
  `C/services/status-sign-in-link-command.service.ts`, `docs/cli/commands/status-sign-in-link.md`; change the command
  groups and golden.
- **Depends on.** 1739, 1746.
- **Build.** [Part 2 §9.5][d2]. Needs only the database file.
- **Failing tests first.** `it('makes the first person an owner')`; `it('works once and for 15 minutes')`; `it('shows a
  button and does not sign in on a GET')`; `it('works with every provider and mail unreachable')`; `it('answers only
  with the instruction while there is no owner')`; `it('tells every owner that it was used')`.
- **Done when.** The command writes one row and one log row, and prints one address.
- **Risk.** Until 1755 the telling is the log and Home only.

### Task 1748: `status serve` and the tick (M)
- **Goal.** One process that publishes on a change and once a minute.
- **Files.** Create `V/services/tick.service.ts`, `tick-loop.service.ts`, `admin-health.service.ts`,
  `C/services/status-serve-command.service.ts`, `docs/cli/commands/status-serve.md`; change the command groups and
  golden, `packages/core/src/status.wiring.ts`.
- **Depends on.** 1735, 1739, 1745.
- **Build.** [Part 1 §1][d1] and [part 3 §16.1][d3], heartbeat included. A loop is a named part with a lease; later
  tasks add theirs.
- **Failing tests first.** `it('publishes within a second of a change')`; `it('runs a job once with two copies of the
  server')`; `it('is unhealthy when no tick finished for three minutes')`; `it('goes on with the other parts when one
  fails')`; `it('finishes the pass before it stops on SIGTERM')`.
- **Done when.** It starts with the smallest `status.yml` of appendix §B and a folder target.
- **Risk.** Low.

### Task 1749: the set-up screen — first live page (S)
- **Goal.** **Someone can run a status page.** Page name, parts, Publish.
- **Files.** Create `V/services/set-up-screen.service.ts`, `S/services/page-settings.service.ts`.
- **Depends on.** 1747, 1748.
- **Build.** Step 5 of [part 1 §0.1][d1], at `/set-up`. The time zone comes from the browser.
- **Failing tests first.** `it('goes from an empty database to a live page in one post')`; `it('makes one component for
  each line and skips empty ones')`; `it('shows the screen only while there is no page')`.
- **Done when.** `stainlex status serve` with `publishTo: ./page`, then the link, then this screen gives a page that
  opens from the folder. Show it to the user here.
- **Risk.** Low. It uses a hand-written `status.yml` until 1771.

### Task 1750: the components screens (M)
- **Goal.** Everything about a component, by mouse, thumb or keyboard.
- **Files.** Create `V/services/component-list-screen.service.ts`, `component-screen.service.ts`,
  `component-group-screen.service.ts`, `V/browser/admin-script.ts`.
- **Depends on.** 1749.
- **Build.** Screen 6 of [appendix §D][a1]; the checks list of [part 2 §6.3][d2], filled once 1763 exists.
- **Failing tests first.** `it('moves a component with the buttons and no script')`; `it('sets a status without an
  incident and logs it')`; `it('asks before it archives a component that an open incident names')`; `it('works at 390
  pixels')`.
- **Done when.** Every form works without JavaScript.
- **Risk.** Low.
- **SP rows.** SP-13.

### Task 1751: the incident screens (M)
- **Goal.** Report, update, publish a draft, correct, delete.
- **Files.** Create `V/services/incident-new-screen.service.ts`, `incident-list-screen.service.ts`,
  `incident-screen.service.ts`, `incident-form.service.ts`.
- **Depends on.** 1725, 1749.
- **Build.** Screens 2 and 3 of [appendix §D][a1]; [part 2 §7][d2].
- **Failing tests first.** `it('shows the exact public text before it is published')`; `it('makes one update from a
  double click')`; `it('keeps my text when someone else posted first')`; `it('asks for the name before it deletes')`;
  `it('offers backfill and says nobody is told')`.
- **Done when.** An incident goes from report to resolved on a phone.
- **Risk.** Low.

### Task 1752: the downtime screens (M)
- **Goal.** Downtime in five actions.
- **Files.** Create `V/services/downtime-new-screen.service.ts`, `downtime-list-screen.service.ts`,
  `downtime-screen.service.ts`, `V/browser/downtime-form.ts`.
- **Depends on.** 1726, 1727, 1749.
- **Build.** Screens 4 and 5 of [appendix §D][a1]; the drawing and points of [part 2 §8.1][d2].
- **Failing tests first.** `it('schedules with a title, one component and a start on 390 pixels')`; `it('shows the time
  in my zone, in UTC and in the page zone')`; `it('offers the second 01:30 on the day it happens twice')`; `it('asks
  whether it is running when the start is past')`; `it('keeps what I typed after a lost signal')`; `it('is on the page
  within 90 seconds')`.
- **Done when.** Extend, finish and cancel are one tap each.
- **Risk.** The most important flow. The user tries it on their own phone before the task closes.

### Task 1753: look and settings (M)
- **Goal.** The page has the team's name, logo, links and accent colour.
- **Files.** Create `V/services/settings-screen.service.ts`, `image-upload.service.ts`, `settings-preview.service.ts`,
  `S/services/image-kind.service.ts`.
- **Depends on.** 1734, 1749.
- **Build.** Screen 8 of [appendix §D][a1]; the last point of [part 3 §11][d3]; one accent colour, as the look guide's §11
  has it.
- **Failing tests first.** `it('refuses an accent colour that is hard to read, and says why')`; `it('refuses an SVG by its bytes, whatever its name says')`; `it('refuses an image over 1
  MB')`; `it('shows the preview in a frame that cannot reach the admin')`; `it('asks search engines to stay away when
  told so')`.
- **Done when.** Nothing changes on the page before Save.
- **Risk.** Uploads are hostile input. Only a type check by bytes, no image library.
- **SP rows.** SP-150, SP-151, SP-160, SP-161, SP-162.

### Task 1754: what the clock does (M)
- **Goal.** Downtime starts and ends by itself, and never wrongly.
- **Files.** Create `S/services/time-steps.service.ts`, `downtime-step-plan.service.ts`, `waiting-steps.service.ts`,
  `incident-reminder.service.ts`.
- **Depends on.** 1726, 1742, 1748, 1755.
- **Build.** [Part 2 §8.2][d2] without the telling of subscribers; team reminders of [part 2 §7][d2]; the gate of [part
  1 §5.4][d1].
- **Failing tests first.** `it('does not start downtime that was cancelled from a laptop')`; `it('records a missed step
  with its planned time')`; `it('stays in progress and asks when the checks still fail at the end')`; `it('marks
  downtime that never started as ended, not confirmed')`; `it('names the waiting steps and offers to do them now')`,
  with `NotCaughtUp`; `it('reminds the team after 3, 6, 12 and 24 hours, then daily')`; `it('repeats no reminder after a
  restart')`, from `teamRemindersJson`.
- **Done when.** Every step is checked against the incident as it is at that moment.
- **Risk.** The rule about failing checks is tested with a written signal until 1763.
- **SP rows.** SP-48, SP-56, SP-57, SP-58.

### Task 1755: telling the team, and SMTP (M)
- **Goal.** The team hears of drafts, incidents and trouble, by Slack and email.
- **Files.** Create `V/services/slack.team-alerter.ts`, `email.team-alerter.ts`, `team-alert.service.ts`,
  `V/interfaces/i-team-alert.ts`, `N/services/smtp.status-mailer.ts`, `S/interfaces/i-status-mail.ts`; change
  `packages/monitor-runners/package.json` and the lockfile (`nodemailer`).
- **Depends on.** 1748.
- **Build.** The ports of [part 1 §3][d1]; row "Slack" of [part 1 §2][d1]. Addresses never reach a log line; the lint
  rule of [part 3 §17][d3] comes here. First move `nodemailer` to its newest release that is at least seven days old and
  has no open advisory (X-11).
- **Failing tests first.** `it('still sends the email when Slack is down')`, with `AlertFailed`; `it('tells the team
  once when a part stops and once when it is back')`; `it('sends one message per person')`; `it('refuses an address
  given to the logger')`; `it('uses TLS or refuses')`; the monitor's own mail specs, unchanged.
- **Done when.** A failing part of any later task needs one line to tell the team.
- **Risk.** The monitor sends with the same package, so its next release carries the move too.
- **SP rows.** SP-109, SP-116.

### Task 1756: Google, Microsoft, Okta and any OpenID Connect provider (M)
- **Goal.** Sign in with the company's account, and nobody else's.
- **Files.** Create `V/services/openid-connect.sign-in-method.ts`, `google-rule.service.ts`,
  `microsoft-rule.service.ts`, `sign-in-attempt.service.ts`, `sign-in-screen.service.ts`,
  `V/services/member-match.service.ts`, `V/test-support/fake-issuer.spec-support.ts`.
- **Depends on.** 1747.
- **Build.** [Part 2 §9.2 and §9.3][d2]. `openid-client` joins `V/`: check licence, age and provenance first and write a
  stack decision.
- **Failing tests first.** `it('refuses another Workspace domain and a missing hd')`; `it('refuses common, organizations
  and another tenant')`, with `SignInMethodInvalid`; `it('refuses a replayed state and another browser')`; `it('refuses
  an issuer that answers as someone else')`; `it('makes no second person for a known email from a second provider')`;
  `it('stores no email from Microsoft')`; `it('builds the return address from adminUrl, not from Host')`.
- **Done when.** Open sessions keep working with the provider down.
- **Risk.** High: account takeover through a weaker provider. Each rule has its refusal test.
- **SP rows.** SP-133.

### Task 1757: GitHub (S)
- **Goal.** Sign in as a member of one organisation or team.
- **Files.** Create `V/services/github.sign-in-method.ts`, `V/interfaces/i-github-membership.ts`.
- **Depends on.** 1756.
- **Build.** The GitHub row of [part 2 §9.2][d2].
- **Failing tests first.** `it('refuses a pending member')`; `it('refuses a member of another team')`; `it('says that
  the organisation must own the app when GitHub blocks it')`; `it('knows a person by the GitHub id after a rename')`.
- **Done when.** Tested against a recorded GitHub, and once by hand with the user's organisation.
- **Risk.** Low.
- **SP rows.** SP-133.

### Task 1758: the email link (S)
- **Goal.** People an owner added can sign in with their mailbox.
- **Files.** Create `V/services/email-link.sign-in-method.ts`, `sign-in-mail.service.ts`.
- **Depends on.** 1755, 1756.
- **Build.** [Part 2 §9.4][d2].
- **Failing tests first.** `it('works only in the browser that asked')`; `it('is not used up by a mail scanner')`;
  `it('answers the same for a known and an unknown address')`, in time too; `it('limits links per address')`.
- **Done when.** All four pass, and the method can be left out of `status.yml`.
- **Risk.** Low.
- **SP rows.** SP-133.

### Task 1759: people, keys and my own sign-ins (M)
- **Goal.** Owners add people, change roles, and make keys.
- **Files.** Create `V/services/people-screen.service.ts`, `own-account-screen.service.ts`, `api-key.service.ts`,
  `V/enums/api-key-scope.enum.ts`.
- **Depends on.** 1756.
- **Build.** Screen 7 of [appendix §D][a1]; [part 2 §9.3][d2]; keys as in [part 3 §12][d3].
- **Failing tests first.** `it('shows a key once and stores its hash')`; `it('ends a key within a year')`; `it('never
  removes the last owner')`; `it('adds a second method only while signed in')`; `it('matches an added person once by a
  verified email')`.
- **Done when.** Every change here is in the log with who did it.
- **Risk.** Part of the security review.
- **SP rows.** SP-126, SP-174.

### Task 1760: the API, its frame and components (M)
- **Goal.** A script written for Statuspage's component calls works with a new address and key.
- **Files.** Create `V/services/api-frame.service.ts`, `api-list.service.ts`, `api-component.service.ts`,
  `api-component-group.service.ts`, `V/interfaces/i-api-component.ts`, `i-api-error.ts`.
- **Depends on.** 1724, 1746, 1759.
- **Build.** Row 1 of the API table and the lines under it in [appendix §D][a1]; names from [raw 15][r15].
- **Failing tests first.** `it('has every key of the recorded answers, with the same types')`; `it('takes both forms of
  the Authorization header')`; `it('gives the first result for a repeated Idempotency-Key')`; `it('refuses a write with
  a read key')`; `it('answers 429 after 60 calls in a minute')`.
- **Done when.** The interfaces come from the documented shapes, with the source in the comment.
- **Risk.** Their odd shapes. Follow them; do not tidy.
- **SP rows.** SP-173.

### Task 1761: the API for incidents, downtime and drafts (M)
- **Goal.** Everything the incident and downtime screens do, by API.
- **Files.** Create `V/services/api-incident.service.ts`, `api-incident-update.service.ts`, `api-draft.service.ts`,
  `V/interfaces/i-api-incident.ts`.
- **Depends on.** 1725, 1726, 1760.
- **Build.** Rows 2 and 3 of the API table in [appendix §D][a1].
- **Failing tests first.** `it('creates, updates and resolves with a recorded Statuspage script')`; `it('schedules
  downtime with their field names')`; `it('cancels and extends')`; `it('previews an incident and writes nothing')`;
  `it('shows a cancelled one as completed')`.
- **Done when.** The five lists answer in the order theirs do.
- **Risk.** Low.
- **SP rows.** SP-173.

### Task 1762: the CLI talks to the admin (M)
- **Goal.** Every everyday command works through the API.
- **Files.** Create `C/services/status-admin-client.service.ts`, `status-draft-command.service.ts`,
  `V/services/api-preview.service.ts`; change `C/services/status-preview-command.service.ts`, the three command services
  of 1741 and `docs/cli/commands/`.
- **Depends on.** 1741, 1761.
- **Build.** The rows marked A in [appendix §C][a1], less `status doctor`, which is 1774; `GET P/preview` of [appendix
  §D][a1] (X-6).
- **Failing tests first.** `it('prints the same command with --without-admin when the admin does not answer')`, with
  `AdminUnreachable`; `it('sends one change id however often it retries')`; `it('writes nothing with --dry-run')`;
  `it('prints JSON for every command and error')`; `it('previews through the admin the files it would publish')`.
- **Done when.** No command asks a question on a terminal.
- **Risk.** Low.

[f50]: ../../02-spec/f50-status-page.md [d1]: f50-status-page-design-v1.md [d2]: f50-status-page-design-2-v1.md [d3]:
f50-status-page-design-3-v1.md [a1]: f50-status-page-design-appendix-v1.md [pl]: f50-status-page-plan-v1.md [r15]:
../../99-method/raw/15-statuspage-atlassian-research.md
