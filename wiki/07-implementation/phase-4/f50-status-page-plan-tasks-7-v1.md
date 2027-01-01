---
title: F50 status page plan, tasks 7 (v1) — the move from Statuspage, load, the Core gate (M26, 1800–1814)
version: 1
status: approved by the user 2026-12-29
milestone: M26
---

# F50 status page plan, tasks 7

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. The plan's rules (§5), gates (§6) and rulings
X-1 to X-11 (§8) apply to every task. Paths: **`S/`** is `packages/status/src/`, **`V/`** `packages/status-server/src/`,
**`N/`** `packages/status-runners/src/`, **`M/`** `packages/monitor/src/`, **`R/`** `packages/monitor-runners/src/`,
**`C/`** `apps/cli/src/`. A bare file name is in the folder of the one before it. A spec sits beside its file.

## M26 — the move from Statuspage, load, and the Core gate (1800–1814)

### Task 1800: what a trial page answers (S, spike)
- **Goal.** Settle what the import must know and the docs do not say.
- **Files.** Create `wiki/99-method/raw/17-statuspage-import-answers.md` (or the next free number) and its index row;
  recorded, cleaned answers under `packages/status-server/src/fixtures/`.
- **Depends on.** —
- **Build.** The open rows of [appendix 2 §K][a2]: one-day uptime, `indicator` under maintenance, and one example of
  each resource.
- **Failing tests first.** None: it is a spike. Each question gets an answer or stays UNCONFIRMED with the reason.
- **Done when.** The fixtures hold no name, address or key.
- **Risk.** Needs a trial page the user opens. Without it, 1803 reads uptime as documented and says so.

### Task 1801: reading into staging (M)
- **Goal.** A whole Statuspage account is read, slowly, and can stop.
- **Files.** Create `S/constants/schema-step-4.constant.ts` (step 3 is the hub's; `importItem`, `importedRow`),
  `V/services/statuspage-client.service.ts`, `import-reader.service.ts`, `V/interfaces/i-statuspage-page.ts` and its
  peers.
- **Depends on.** 1770, 1785, 1800.
- **Build.** The first two points of [part 3 §13][d3]. The interfaces come from the documented shapes in [raw 15][r15].
- **Failing tests first.** `it('asks once a second and goes on after a 429')`; `it('continues where it stopped')`;
  `it('never stores or prints the key')`; `it('calls no host but the one of the Statuspage API')`; `it('deletes the
  staging rows at the end or after seven days')`.
- **Done when.** The recorded account reads fully offline.
- **Risk.** This host, `api.statuspage.io`, is fixed in the code and is the one named exception to `status.yml` beside
  the images ([part 3 §15][d3], X-7).

### Task 1802: the preview (M)
- **Goal.** People see what will come over before anything does.
- **Files.** Create `V/services/import-preview.service.ts`, `import-choice.service.ts`,
  `V/interfaces/i-import-report.ts`. Added 2026-12-30: `import-preview-content.service.ts` draws it; 1808 adds the route.
- **Depends on.** 1801.
- **Build.** The third point of [part 3 §13][d3]; the tables of [the move][mv].
- **Failing tests first.** `it('writes nothing')`; `it('lists what cannot be carried')`, with `ImportIncomplete`;
  `it('names the release a setting waits for')`, with `NotYetHonoured`; `it('counts the people added before 2024-02-29
  and asks')`.
- **Done when.** Every row of "What is carried" in the move page has a line in the report.
- **Risk.** Low.

### Task 1803: settings, components and uptime (M)
- **Goal.** The page looks right and its figures match.
- **Files.** Create `V/services/import-page.service.ts`, `import-component.service.ts`, `import-uptime.service.ts`,
  `import-image.service.ts`. The guarded fetch is made by [1852](f50-status-page-plan-tasks-9-v1.md) (changed 2026-12-30).
- **Depends on.** 1798, 1802, 1852.
- **Build.** [Part 3 §13][d3]; the address rules for images in [part 3 §15][d3] (X-7); "Imported days" in [part 2
  §8.4][d2].
- **Failing tests first.** `it('keeps ids, order, dates and switches')`; `it('stores whole past days only')`;
  `it('counts an outage on the day of the import')`; `it('takes the link colour as the one colour, and names the eleven it leaves')`;
  `it('refuses an image that is not one')`; `it('fetches no image from a private address, nor after a redirect to
  one')`; `it('gives up on an image over 1 MB or after 10 seconds')`.
- **Done when.** The uptime of the recorded page matches Statuspage's within its rounding.
- **Risk.** Hostile addresses. The guarded fetch of 1852 is part of the second review, and 1834 uses it again.

### Task 1804: postmortems (S)
- **Goal.** A resolved incident can carry its postmortem.
- **Files.** Create `S/services/postmortem.service.ts`, `V/services/postmortem-form.service.ts`; change
  `S/services/incident-page.service.ts`, `api-v2-incident.service.ts`.
- **Depends on.** 1766.
- **Build.** [Part 2 §7][d2]; the `postmortem` state under the incident table of [appendix 2 §I][a2].
- **Failing tests first.** `it('takes a postmortem only on a resolved incident')`; `it('shows the postmortem state in
  api v2')`; `it('draws its Markdown as safely as an update')`.
- **Done when.** The page, the feeds and the JSON agree.
- **Risk.** Low.
- **SP rows.** SP-45.

### Task 1805: incidents, downtime and templates (M)
- **Goal.** The whole history comes over, at the same addresses.
- **Files.** Create `V/services/import-incident.service.ts`, `import-downtime.service.ts`, `import-template.service.ts`,
  `html-to-markdown.service.ts`.
- **Depends on.** 1797, 1803, 1804.
- **Build.** [Part 3 §13][d3]; the import rows of [appendix 2 §I][a2]. Metadata is stored, unseen until R2.
- **Failing tests first.** `it('keeps the address of every incident')`; `it('turns the allowed tags into Markdown and
  keeps the rest as text')`; `it('tells nobody')`; `it('runs a future maintenance here')`; `it('takes a maintenance in
  any state')`.
- **Done when.** The recorded history draws without a warning.
- **Risk.** Hostile or odd HTML: the converter works from a list of allowed tags.

### Task 1806: subscribers and any CSV (M)
- **Goal.** People keep their choices, and nobody is written to without a yes.
- **Files.** Create `V/services/import-subscriber.service.ts`, `subscriber-csv.service.ts`, `import-consent.service.ts`;
  change `C/services/status-subscribers-command.service.ts` (`import`).
- **Depends on.** 1794, 1802.
- **Build.** The CSV point of [part 3 §13][d3]; the subscriber table of [the move][mv].
- **Failing tests first.** `it('leaves unconfirmed people behind')`; `it('keeps people who left out, as a hash')`;
  `it('holds SMS and webhook people until their channel ships')`; `it('asks a CSV row without proof once and sends it
  nothing else')`; `it('keeps the words of the owner as the proof for a whole file')`; `it('names the line of a bad row
  and takes the rest')`.
- **Our own export.** `status subscribers export` puts an apostrophe before a cell that begins with `=`, `+`, `-`, `@`, a tab, a
  carriage return or an apostrophe, so that no spreadsheet runs it. `'+a@example.com` is a valid address of somebody else. So read
  each cell of a CSV through `readCsvCell` of `V/services/csv.function.ts`, after the quotation marks and before anything else: it takes
  one apostrophe away when one of these signs follows, and leaves any other.
- **Done when.** Each row has its consent record.
- **Risk.** High: a mistake writes to people who said no.
- **SP rows.** SP-87.

### Task 1807: importing again (M)
- **Goal.** The second run on the day of the switch is safe.
- **Files.** Create `V/services/import-merge.service.ts`, `imported-row.service.ts`.
- **Depends on.** 1805, 1806.
- **Build.** "Run again, it follows one rule" in [part 3 §13][d3].
- **Failing tests first.** `it('changes nothing on a third run')`; `it('keeps an edit made here and names it')`;
  `it('brings back nobody who left')`; `it('goes on after a stop in every batch')`; `it('refreshes a row nobody
  touched')`.
- **Done when.** The rule is one function that every kind of row uses.
- **Risk.** Low.

### Task 1808: the import screen and command (S)
- **Goal.** The move in one screen or one command.
- **Files.** Create `V/services/import-screen.service.ts`, `C/services/status-import-command.service.ts`,
  `docs/cli/commands/status-import-statuspage.md`; change `V/services/set-up-screen.service.ts`.
- **Depends on.** 1807, 1857.
- **Build.** Screen 11 of [appendix §D][a1]; the `import statuspage` row of [appendix §C][a1]. When the account has more pages, they are
  offered in the box of 1857 ([hub, H7](f50-status-page-design-hub-v1.md)). Built 2026-12-31; what it settled is at the end of [part 3 §13][d3].
- **Failing tests first.** `it('goes on when the window is closed')`; `it('asks for a fresh sign-in')`; `it('prints the
  same report as the screen')`; `it('imports a recorded account end to end')`; `it('offers the other pages of the account as a list')`.
- **Done when.** The set-up screen offers the import on a new page.
- **Risk.** Low.

### Task 1809: leaves are never lost (S)
- **Goal.** A restore brings back nobody who left.
- **Files.** Create `V/services/leave-record.service.ts`; change `S/services/restore-catch-up.service.ts`,
  `.github/workflows/` (a nightly job).
- **Depends on.** 1769, 1787.
- **Build.** "Leaving is never lost" in [part 3 §16.2][d3].
- **Failing tests first.** `it('applies the leaves made after the backup before any mail')`; `it('still leaves when the
  private store is down, and writes it later')`; the nightly restore on an empty host.
- **Done when.** The nightly job has run three times.
- **Risk.** Low.

### Task 1810: the load proof (M)
- **Goal.** The numbers of the design hold.
- **Files.** Create `test/benchmark/status-page-load.ts`, `wiki/07-implementation/phase-4/f50-load-proof-v1.md`; change
  `package.json` (a script).
- **Depends on.** 1799.
- **Build.** The rows marked "budget" in [part 3 §18][d3].
- **Failing tests first.** `it('stays under 100 KB compressed and 256 MB with 1,100 components and 25,000 people')`; `it('publishes
  ten updates in an hour while mail is going out')`; `it('writes nothing but live.json in a quiet minute')`.
- **Done when.** Every estimate in §18 has a measured figure beside it.
- **Risk.** A budget that fails sends work back to 1733 or 1790.

### Task 1811: Core's documents (M)
- **Goal.** A Statuspage team can move from the docs alone.
- **Files.** Create `docs/cli/quickstarts/migrate-from-statuspage.md`, `docs/cli/guides/status-page-email.md`,
  `status-page-privacy.md`; change `wiki/04-migration/from-atlassian-statuspage-v1.md` (dated note),
  `docs/agents/status.md`, the generated reference and skill.
- **Depends on.** 1793, 1808, 1809, 1859.
- **Build.** [The move][mv] and [part 3 §17][d3]. It says what is not legal advice.
- **Failing tests first.** `it('runs every command block of the migration guide against the recorded account')`.
- **Done when.** The user has read the privacy page.
- **Risk.** Low.

### Task 1812: the second drill (S, with the user)
- **Goal.** An outage with subscribers, on real machines.
- **Files.** Create `wiki/07-implementation/phase-4/core-drill-v1.md`.
- **Depends on.** 1810, 1811.
- **Build.** Gate G5 of the [plan][pl], with a real mail provider and test addresses of the team.
- **Failing tests first.** None: the script of the drill is written first.
- **Done when.** Every step has a time and a result.
- **Risk.** The provider's daily limit. Ask for it weeks before.

### Task 1813: the second security review (S, a person)
- **Goal.** *(Since 2026-12-31 after the release, D271.)* Gate G4: sign-up, the queue, the import and the hub's reads of other hosts, signed by a person.
- **Files.** Create `wiki/07-implementation/phase-4/core-security-evidence-v1.md`.
- **Depends on.** 1799, 1808, 1809, 1859.
- **Build.** The last paragraph of [part 3 §15][d3]; the table of [hub, H8](f50-status-page-design-hub-v1.md); D260.
- **Failing tests first.** One for each finding, before its fix.
- **Done when.** The person has signed, with the commit they reviewed.
- **Risk.** As 1779.

### Task 1814: the Core gate (S)
- **Goal.** Release Core.
- **Files.** Create `wiki/07-implementation/phase-4/core-proof-v1.md`; change `wiki/02-spec/f50-status-page.md` (dated
  note).
- **Depends on.** 1780, 1812. Not 1813, which follows the release (D271).
- **Build.** Acceptance 24 to 40 of [F50][f50], and 1 to 23 again.
- **Failing tests first.** None new.
- **Done when.** The full gate is green, `lastReleaseBefore` of schema step 2 names the last release of Preview (1785 wrote
  `0.5.0` before there was one), and the user says release.
- **Risk.** Low.

[f50]: ../../02-spec/f50-status-page.md [d2]: f50-status-page-design-2-v1.md [d3]: f50-status-page-design-3-v1.md [a1]:
f50-status-page-design-appendix-v1.md [a2]: f50-status-page-design-appendix-2-v1.md [pl]: f50-status-page-plan-v1.md
[r15]: ../../99-method/raw/15-statuspage-atlassian-research.md [mv]: ../../04-migration/from-atlassian-statuspage-v1.md
