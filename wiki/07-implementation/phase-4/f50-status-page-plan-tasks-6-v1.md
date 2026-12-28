---
title: F50 status page plan, tasks 6 (v1) — email subscribers (M25, 1785–1799)
version: 1
status: draft 2026-12-28, awaiting the user
milestone: M25
---

# F50 status page plan, tasks 6

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and open
points X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`**
`packages/status-server/src/`, **`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`**
`packages/monitor-runners/src/`, **`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A
spec sits beside its file.

## M25 — email subscribers, the queue, templates (1785–1799)

### Task 1785: Core's tables, codes and keys (M)
- **Goal.** The database can hold subscribers and a queue.
- **Files.** Create `S/constants/schema-step-2.constant.ts`, `S/interfaces/i-subscriber.ts`, `i-notice.ts`,
  `i-delivery.ts`; change `S/schemas/status-config.schema.ts` (`subscriberUrl`, `email.replyTo`, `email.perSecond`,
  `email.perDay`), `wiki/02-spec/f04-diagnostics.md` and the generated catalogue.
- **Depends on.** 1770.
- **Build.** The seven tables and the codes that the [checks page §3][ck] gives to 1785, from [appendix §A][a1] and
  [appendix 2 §H][a2].
- **Failing tests first.** `it('upgrades a Preview database and keeps every row')`; `it('deletes a subscriber with every
  delivery')`; `it('deletes an incident with its notices')`; the clean-up test of 1770 over the new tables.
- **Done when.** A Preview `status.yml` still loads unchanged.
- **Risk.** The first upgrade a user makes. Test it from a real Preview file.

### Task 1786: signing up (M)
- **Goal.** A reader asks for mail and confirms it.
- **Files.** Create `V/services/subscriber-routes.service.ts`, `sign-up.service.ts`, `confirm-page.service.ts`,
  `S/services/sign-up-form.service.ts`; change `V/services/tick-loop.service.ts` and
  `C/services/status-serve-command.service.ts` (the second port).
- **Depends on.** 1785.
- **Build.** [Part 2 §10.1][d2], points 1 to 3; the subscriber port of [appendix §D][a1].
- **Failing tests first.** `it('says check your mail for a known and an unknown address')`; `it('confirms by the button,
  never by a GET')`; `it('records when, what and where the person agreed')`; `it('serves no sign-in and no admin route
  on this port')`; `it('offers the feeds when the port is down')`; `it('posts an incident at the first try during 1,000
  sign-ups a minute')`.
- **Done when.** The form is on the page only while `subscriberUrl` and `email` are set.
- **Risk.** The first public port with a form.
- **SP rows.** SP-66, SP-75, SP-76, SP-79.

### Task 1787: leaving and changing (M)
- **Goal.** One click leaves, and nothing brings the person back.
- **Files.** Create `V/services/leave.service.ts`, `manage-page.service.ts`, `S/services/suppression.service.ts`.
- **Depends on.** 1786.
- **Build.** [Part 2 §10.1][d2], points 4 and 5.
- **Failing tests first.** `it('leaves by one POST with no cookie and no redirect')`; `it('does not leave on a GET')`;
  `it('deletes the row and keeps only a keyed hash')`; `it('sends the manage link to the address, not to who typed
  it')`; `it('works with a link from last year')`; `it('lets the person see, export and delete what we hold')`.
- **Done when.** The two standard headers of RFC 8058 are built here and used by 1792.
- **Risk.** Low.
- **SP rows.** SP-82, SP-83, SP-84.

### Task 1788: limits against abuse (S)
- **Goal.** Nobody can sign up thousands of strangers.
- **Files.** Create `V/services/sign-up-limit.service.ts`; change `V/services/sign-up.service.ts`.
- **Depends on.** 1786.
- **Build.** "Against abuse" in [part 2 §10.1][d2].
- **Failing tests first.** `it('sends one confirmation in ten minutes and three a day')`; `it('stops an IP address after
  ten in an hour')`; `it('pauses sign-up after 500 confirmations an hour and tells the team')`; `it('drops a form with
  the hidden field filled')`; `it('forgets the hashed addresses after 24 hours')`.
- **Done when.** Every limit is one constant with its reason.
- **Risk.** Low.
- **SP rows.** SP-85.

### Task 1789: notices and who gets them (M)
- **Goal.** One row says what to tell, in the same write as its cause.
- **Files.** Create `S/services/notice.service.ts`, `notice-audience.service.ts`, `notice-release.service.ts`.
- **Depends on.** 1785.
- **Build.** The first three points of [part 2 §10.2][d2] and the table of [part 2 §10.3][d2].
- **Failing tests first.** `it('makes one delivery per person, whatever they chose')`; `it('tells the newest update once
  when an incident spreads')`; `it('waits for the page, but two minutes at most')`; `it('holds what the clock started
  until the catch-up')`; `it('tells nobody of a backfill or a status change without an incident')`; `it('has at most one
  notice per update and person')`, with random sequences.
- **Done when.** The fan-out is one SQL statement.
- **Risk.** Low.
- **SP rows.** SP-78.

### Task 1790: the sender (M)
- **Goal.** 10,000 messages, one each, through a crash.
- **Files.** Create `V/services/delivery-sender.service.ts`, `delivery-lease.service.ts`,
  `V/services/delivery-rate.service.ts`; change `N/services/smtp.status-mailer.ts` (kept-open connections).
- **Depends on.** 1789.
- **Build.** "The sender", "One newest update wins" and "After a crash" in [part 2 §10.2][d2].
- **Failing tests first.** `it('reaches everyone after a kill halfway, at most five of them twice')`; `it('sends only
  the newest text to those not yet reached')`; `it('keeps the Message-ID of a repeated message')`; `it('holds the rate
  per second')`; `it('sends nothing twice with two senders')`.
- **Done when.** The kill test runs with 10,000 rows in CI.
- **Risk.** High. Lost and double mail are both visible to thousands.

### Task 1791: when mail fails (M)
- **Goal.** A refusal stops the queue, not the product, and people know.
- **Files.** Create `V/services/mail-pause.service.ts`, `delivery-retry.service.ts`, `quarantine.service.ts`,
  `V/enums/mail-outcome.enum.ts`.
- **Depends on.** 1790.
- **Build.** The failure table of [part 2 §10.2][d2].
- **Failing tests first.** `it('pauses the whole queue when the login is refused and costs nobody an attempt')`, with
  `MailPaused`; `it('pauses on a daily limit and quotes the provider')`; `it('tries one address again after 1, 5, 15 and
  60 minutes')`; `it('quarantines after a permanent refusal')`; `it('drops what is four hours old and counts it')`;
  `it('starts by itself when the provider is back')`.
- **Done when.** Each row of the table has its loopback server behaviour and its test.
- **Risk.** Providers word their refusals differently; unknown wording counts as temporary.
- **SP rows.** SP-91.

### Task 1792: what a mail looks like (M)
- **Goal.** A plain, readable mail that says why it came and how to leave.
- **Files.** Create `S/services/subscriber-mail.service.ts`, `mail-html.service.ts`, `mail-text.service.ts`,
  `S/constants/mail-words.constant.ts`.
- **Depends on.** 1787, 1789.
- **Build.** [Part 2 §10.2][d2]; words from one table, as the page's.
- **Failing tests first.** `it('holds the full text and the earlier updates')`; `it('carries both unsubscribe
  headers')`; `it('shows hostile text as text')`; `it('keeps a line break in a name out of the headers')`; `it('loads
  nothing from outside but the logo of the page')`; `it('tracks nothing')`.
- **Done when.** The user has seen each kind of mail in two mail programs.
- **Risk.** Low.
- **SP rows.** SP-94, SP-95.

### Task 1793: the test email and the send switch (M)
- **Goal.** Sending stays off until a real mail has proved the headers.
- **Files.** Create `V/services/test-email.service.ts`, `mail-header-check.service.ts`, `doctor-mail.service.ts`,
  `N/services/node-dns-lookup.service.ts`; change `packages/monitor-runners/package.json` (the `nodemailer` release).
- **Depends on.** 1774, 1792.
- **Build.** The DKIM and "Before the first incident" points of [part 2 §10.2][d2]; the mail checks of [part 3
  §16.1][d3].
- **Failing tests first.** `it('keeps sending off until DKIM covers both headers')`, with `SenderNotVerified`;
  `it('reads the h= list of a folded header')`; `it('warns when one update would pass the daily limit')`, with
  `MailLimitLow`; `it('finds a missing SPF or DMARC record')`.
- **Done when.** Proved once with a real provider the user has.
- **Risk.** Waits on X-8 (no port for DNS) and X-11 (`nodemailer`).
- **SP rows.** SP-96, SP-98.

### Task 1794: the subscribers screen and commands (M)
- **Goal.** Owners find, export, delete and put back.
- **Files.** Create `V/services/subscriber-screen.service.ts`, `subscriber-export.service.ts`,
  `queue-screen.service.ts`, `C/services/status-subscribers-command.service.ts` and its pages.
- **Depends on.** 1791.
- **Build.** Screen 10 of [appendix §D][a1]; the `export` and `delete` commands of [appendix §C][a1]; [part 3 §17][d3].
- **Failing tests first.** `it('finds one person and deletes every trace but the hash')`; `it('asks for a fresh sign-in
  before an export')`; `it('writes a cell that starts with = as text in the CSV')`; `it('logs the id and never the
  address')`; `it('puts one quarantined address back')`.
- **Done when.** An editor and a reader see counts only.
- **Risk.** Personal data on a screen. Part of the second review.
- **SP rows.** SP-88, SP-89, SP-90.

### Task 1795: subscribers in the API (S)
- **Goal.** Statuspage's subscriber calls, for an `admin` key.
- **Files.** Create `V/services/api-subscriber.service.ts`, `V/interfaces/i-api-subscriber.ts`.
- **Depends on.** 1794.
- **Build.** The subscriber row of [appendix §D][a1].
- **Failing tests first.** `it('refuses a write key')`; `it('asks the person to confirm when one is created')`; `it('has
  every key of the recorded answers')`.
- **Done when.** The route walk of 1775 covers it.
- **Risk.** Low.
- **SP rows.** SP-173.

### Task 1796: telling people from each flow (M)
- **Goal.** Each screen says who will be told, and shows what became of it.
- **Files.** Create `V/services/tell-choice.service.ts`, `delivery-count.service.ts`, `untold-updates.service.ts`;
  change the incident, downtime, component and Home screens, `S/services/time-steps.service.ts`,
  `V/services/api-incident.service.ts`, the CLI's `--tell`.
- **Depends on.** 1765, 1791, 1792.
- **Build.** [Part 2 §7][d2], [§8.2][d2] and the second switch of [§6.6][d2]; the button of [part 1 §5.4][d1].
- **Failing tests first.** `it('shows the number of people before I press')`; `it('sends one message, not two, for
  downtime 40 minutes ahead')`; `it('sends no reminder that is 15 minutes late')`; `it('tells of an automatic incident
  only with the second switch on')`; `it('tells nobody by itself about updates made without the admin')`; `it('counts
  waiting, sent, refused, replaced and dropped')`.
- **Done when.** The words under the button and what is sent come from one function.
- **Risk.** Touches many files late. Runs alone in its lane.
- **SP rows.** SP-38, SP-39, SP-54, SP-55, SP-61, SP-62.

### Task 1797: templates (M)
- **Goal.** Ready text for incidents and downtime.
- **Files.** Create `S/services/template.service.ts`, `V/services/template-screen.service.ts`; change both forms.
- **Depends on.** 1785.
- **Build.** Screen 12 of [appendix §D][a1]; [part 2 §7][d2].
- **Failing tests first.** `it('fills the form and publishes nothing')`; `it('leaves out a component that was
  archived')`; `it('fills downtime as well as incidents')`.
- **Done when.** A template never changes an incident already made from it.
- **Risk.** Low.
- **SP rows.** SP-40, SP-64.

### Task 1798: colours and the "powered by" line (S)
- **Goal.** The page and the mail look like the team's.
- **Files.** Create `S/services/theme-contrast.service.ts`; change `S/constants/page-style.constant.ts`,
  `V/services/settings-screen.service.ts`, `S/services/mail-html.service.ts`.
- **Depends on.** 1792.
- **Build.** The look and contrast points of [part 3 §11][d3].
- **Failing tests first.** `it('refuses a pair that is hard to read and names the nearest that passes')`; `it('hides the
  line on the page and in mail')`.
- **Done when.** The accessibility test runs with a custom theme too.
- **Risk.** Low.
- **SP rows.** SP-152, SP-157.

### Task 1799: M25 proof (M)
- **Goal.** Mail works on the worst day.
- **Files.** Create `test/e2e/f50-mail.e2e.spec.ts`, `wiki/07-implementation/phase-4/m25-proof-v1.md`.
- **Depends on.** 1788, 1793, 1795, 1796, 1797, 1798.
- **Build.** Acceptance 24 to 28 of [F50][f50].
- **Failing tests first.** `it('starts the mail of an update within two and a half minutes with the store down')`;
  `it('reaches 10,000 people through a kill')`; `it('finds no address in any public file or log line')`.
- **Done when.** Each acceptance line has its run on the proof page.
- **Risk.** Low.

[f50]: ../../02-spec/f50-status-page.md
[d1]: f50-status-page-design-v1.md
[d2]: f50-status-page-design-2-v1.md
[d3]: f50-status-page-design-3-v1.md
[a1]: f50-status-page-design-appendix-v1.md
[a2]: f50-status-page-design-appendix-2-v1.md
[pl]: f50-status-page-plan-v1.md
[ck]: f50-status-page-plan-checks-v1.md
