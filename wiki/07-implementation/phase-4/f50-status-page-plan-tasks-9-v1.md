---
title: F50 status page plan, tasks 9 (v1) — the hub, a list of other status pages (M26, 1851–1859)
version: 1
status: approved by the user 2026-12-30
milestone: M26
---

# F50 status page plan, tasks 9

Tasks of the [plan][pl] for the **stainlex status page** ([F50][f50]), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. They build the hub: one page that shows the
live state of several status pages ([design][dh], sections H1 to H13). The plan's rules (§5) and gates (§6) apply. The
user approved the mock-ups in `notes/status-hub-2026-12-30/` on 2026-12-30. Paths: **`S/`** is `packages/status/src/`,
**`V/`** `packages/status-server/src/`, **`N/`** `packages/status-runners/src/`, **`C/`** `apps/cli/src/`. A bare file
name is in the folder of the one before it. A spec sits beside its file.

## M26, continued — the hub (1851–1859)

**Two lanes.** One: 1851, 1853, 1854, 1857, 1858. Two: 1852, 1855, 1856, 1859. The longest chain is 1851, 1853, 1854,
1857, 1858, 1859.

### Task 1851: linked pages in the database (M)
- **Goal.** The database holds a page's list of other status pages, and every change of it follows the one rule for
  writes.
- **Files.** Create `S/constants/schema-step-<next>.constant.ts`, `S/enums/linked-page-state.enum.ts`,
  `S/interfaces/i-linked-page.ts`, `i-linked-page-read.ts`, `S/services/linked-page.service.ts`,
  `S/constants/linked-page-limits.constant.ts`; change `S/constants/schema-steps.constant.ts`,
  `schema-step-2.constant.ts` and `S/enums/notice-subject-kind.enum.ts` (the subject `linkedPage`),
  `S/enums/change-target-kind.enum.ts`, `wiki/02-spec/f04-diagnostics.md` and the generated catalogue
  (`Status/LinkedPageUnreadable`).
- **Depends on.** 1785.
- **Build.** [H3.1][dh]: add several in one write, change, order, rename a group, remove.
- **Failing tests first.** `it('adds twenty pages in one write with one line in the log')`; `it('refuses the same
  address twice and the hundred and first page')`; `it('deletes a page with what was read of it')`; `it('renames a
  group on every page that has it')`; `it('changes no revision when a read is written')`; `it('lets a notice be about
  a linked page')`; the clean-up test of 1770 over both tables.
- **Done when.** `status export` has the list, and an upgraded database of Preview keeps every row.
- **Risk.** Step 2 may be changed only while no release has shipped it. Check before the change; if one has, leave the
  subject out.
- **SP rows.** None (ours).

### Task 1852: a fetch that cannot be led inside (M)
- **Goal.** The server can call an address that a person typed, and never one in its own network.
- **Files.** Create `N/services/node-guarded-fetch.service.ts`, `public-address.function.ts`,
  `V/ports/guarded-fetch.port.ts`, `V/interfaces/i-guarded-answer.ts`.
- **Depends on.** —
- **Build.** [H4.2][dh] and the first four rows of [H8][dh], with Node's own `https` and `net.BlockList`, no new
  dependency. 1803 was to make this for images; it now uses it, with its own limits.
- **Failing tests first.** `it('refuses every reserved range in IPv4 and IPv6, also one inside the other')`;
  `it('refuses a name with one private address among public ones')`; `it('connects to the address it checked when the
  DNS answers differently the second time')`; `it('checks each redirect again and stops at the fourth')`; `it('refuses
  http, another port, a name without a dot and a user in the address')`; `it('cuts an answer that unpacks to more than
  its limit')`; `it('gives up after its time, also when bytes keep coming')`; `it('sends no cookie, key or
  referrer')`.
- **Done when.** The ranges are one table with the source of each (the special-purpose registries of IANA).
- **Risk.** High. A second reviewer, and part of gate G4. The tests need a way to call a loopback server: a
  constructor argument that only specs give, never a setting.
- **SP rows.** None (ours).

### Task 1853: from an answer to a state (S)
- **Goal.** One pure rule says what a status page says about itself.
- **Files.** Create `S/services/linked-page-state.service.ts`, `read-linked-summary.function.ts`,
  `S/interfaces/i-linked-summary.ts`; recorded, cleaned answers under `S/test-support/`.
- **Depends on.** 1851.
- **Build.** The tables of [H4.3][dh], [H4.4][dh], and the five minutes of [H4.1][dh] as a function of `readAt` and
  now.
- **Failing tests first.** `it('reads the files of Statuspage, incident.io, openstatus, Oracle and stainlex')`;
  `it('takes a missing list of incidents for an empty one')`; `it('finds an open incident on a page that says none')`;
  `it('takes HTML, an unknown indicator and a hub for no state')`; `it('gives a stainlex page that is older than ten
  minutes no green state, and keeps its trouble')`; `it('is unknown after five minutes without a good read')`;
  `it('never gives a text of the other page')`.
- **Done when.** A random object of the right and wrong types never throws.
- **Risk.** Low.
- **SP rows.** None (ours).

### Task 1854: reading every minute (M)
- **Goal.** The database knows the state of every linked page, and the team hears of one that stays silent.
- **Files.** Create `V/services/linked-page-part.service.ts`, `linked-page-reader.service.ts`,
  `linked-page-trouble.service.ts`, `doctor-linked-page.service.ts`; change `S/enums/lease-name.enum.ts`,
  `V/tick.module.ts`, `publishing-part.service.ts` (runs after it in a tick), `home-trouble.service.ts`,
  `packages/core/src/status.wiring.ts`.
- **Depends on.** 1852, 1853.
- **Build.** [H4.1][dh]; the code of [H3.4][dh]; lines on Home for what is in trouble or silent.
- **Failing tests first.** `it('reads a hundred pages in one tick, ten at once')`; `it('gives those that answered the
  first turn when thirty are dead')`; `it('ends after twenty seconds and holds up no other part')`; `it('waits as long
  as Retry-After says, ten minutes at most')`; `it('publishes no green state after a restart before it has read
  again')`; `it('tells the team once of a page silent for thirty minutes')`, with `LinkedPageUnreadable`; `it('writes
  nothing public when nothing changed')`.
- **Done when.** A stopped part shows as unknown after five minutes, in a test that never calls it.
- **Risk.** It runs beside the tick's other parts; a list that is empty costs one small read.
- **SP rows.** None (ours).

### Task 1855: the list in the public model (M)
- **Goal.** `site.json` and the JSON say what the list says, also without the admin and after a restore.
- **Files.** Create `S/interfaces/i-site-linked-page.ts`, `S/services/linked-page-mapper.service.ts`,
  `emergency-linked-page.function.ts`, `take-back-linked-page.function.ts`; change
  `S/constants/site-model-version.constant.ts`, `S/schemas/site-model.schema.ts`, `S/services/site-rows.service.ts`,
  `site-model-mapper.service.ts`, `publish-pass.service.ts` (`changedAtMs`), `list-image-keys.function.ts`,
  `site-figures.service.ts`, `api-v2-summary.service.ts`, `emergency-start.service.ts`,
  `emergency-publish.service.ts`, `take-back.service.ts`.
- **Depends on.** 1851.
- **Build.** [H3.2][dh], [H3.3][dh] and the rows "with `--without-admin`" and "the admin comes back" of [H5][dh].
- **Failing tests first.** `it('reads a model of version 2 as one without a list')`; `it('gives a new state a new time
  of change')`; `it('publishes every linked state as unknown without the admin and calls no other host')`; `it('keeps
  the time of the first command when a second one publishes')`; `it('never says none in api v2 while one of a hub is
  not known')`; `it('leaves api v2 as it was without a list')`; `it('brings back a page added after the backup')`;
  `it('keeps the logo of a linked page through a sweep')`.
- **Done when.** The private-string scan covers both tables: `problem` and `entityTag` are in no public file.
- **Risk.** It touches the files of the emergency path. A second reviewer.
- **SP rows.** None (ours).

### Task 1856: the list and the hub's headline (M)
- **Goal.** Readers see the list, and one honest sentence on top.
- **Files.** Create `S/services/linked-page-list.service.ts`, `hub-headline.service.ts`,
  `S/constants/linked-page-words.constant.ts`; change `S/services/front-page.service.ts`, `page-headline.service.ts`,
  `page-shell.service.ts`, `sign-up-form.service.ts`, `S/constants/page-style.constant.ts`,
  `S/browser/page-notices.ts`, the look guide.
- **Depends on.** 1855.
- **Build.** [H6][dh], the row "The admin is down" of [H5][dh], and the first paragraph of [H9][dh]; HTML and CSS from
  the mock-ups.
- **Failing tests first.** `it('says all only when every page was read and is well')`, with every mix of states;
  `it('claims nothing on a page of links alone')`; `it('names the worst first and counts the rest')`; `it('keeps the
  headline about the components when there are some, and names the supplier in trouble')`; `it('takes every linked
  state away when the page is out of date')`; `it('opens a group with trouble on a long list and says the sum of a
  closed one')`; `it('says that nothing is planned on no hub')`; `it('says that a sign-up brings news of this page
  only')`; `it('stays under 60 KB with a hundred pages')`.
- **Done when.** Every state of the mock-ups stands beside its mock-up at 390 and 1440 pixels, dark and light, and the
  accessibility test has both a hub and a page with suppliers.
- **Risk.** It shares `front-page` and `page-headline` with 1798 and 1804. Merge one at a time.
- **SP rows.** None (ours).

### Task 1857: pasting addresses (M)
- **Goal.** Twenty pages are on the list after one paste and two presses.
- **Files.** Create `V/linked-page-screens.module.ts`, `V/services/linked-page-look-up.service.ts`,
  `linked-page-list-screen.service.ts`, `linked-page-list-content.service.ts`, `linked-page-found-content.service.ts`,
  `V/constants/linked-page-words.constant.ts`; change `admin-shell.service.ts` (the menu's "Status hub", on every
  page), `route-table.service.ts`, [appendix §D][a1] (its routes, which the test of 1775 compares; that page is at its
  limit of 400 lines, so first move a part of it to appendix 3).
- **Depends on.** 1852, 1853, 1854.
- **Build.** [H7][dh]; the list, its title, the order and the name of a group, from [H3.4][dh].
- **Failing tests first.** `it('finds the name and the state of each address pasted')`; `it('takes an address without
  https, with a path and with a capital letter')`; `it('offers a link without a state for a page it cannot read')`;
  `it('refuses this page itself, the admin and a page already there, each with its reason')`; `it('saves the address
  at the end of the redirects and says so')`; `it('believes nothing the form says about a state')`; `it('has the first
  state on the page at once')`; `it('looks up thirty at most and one paste at a time')`; `it('shows a viewer the list
  and no form')`.
- **Done when.** The screens match the mock-ups, and work without JavaScript.
- **Risk.** The one place where a person makes the server call an address.
- **SP rows.** None (ours).

### Task 1858: one line of the list (S)
- **Goal.** Name, address, group, logo and removal of one linked page.
- **Files.** Create `V/services/linked-page-screen.service.ts`, `linked-page-form.service.ts`; change
  `V/services/image-upload.service.ts` if it knows only the logos of the settings.
- **Depends on.** 1855, 1857.
- **Build.** The second row of [H3.4][dh]; images by the rules of the settings (PNG, JPEG, WebP, ICO, 1 MB).
- **Failing tests first.** `it('shows a logo from our own store and never from the other page')`; `it('forgets what
  was read when the address changes')`; `it('turns a page into a link without a state and back')`; `it('asks once
  before it removes a line')`.
- **Done when.** The screen matches its mock-up.
- **Risk.** Low.
- **SP rows.** None (ours).

### Task 1859: the API, the commands and the proof (M)
- **Goal.** An agent can set up a hub, and the hub's promises run in CI.
- **Files.** Create `V/services/api-linked-page.service.ts`, `V/interfaces/i-api-linked-page.ts`,
  `C/services/status-hub-command.service.ts`, `docs/cli/commands/status-hub-add.md` and its peers,
  `docs/cli/guides/status-page-hub.md`, `test/e2e/f50-hub.e2e.spec.ts`; change the OpenAPI document of 1783, [appendix
  §D][a1] (its routes), the command groups and the agent skill.
- **Depends on.** 1856, 1858.
- **Build.** The last two rows of [H3.4][dh]; acceptance 33 to 40 of [F50][f50].
- **Failing tests first.** `it('adds a page with a write key and refuses a read key')`; `it('adds twenty addresses
  from one command')`; `it('looks up and adds nothing with --dry-run')`; `it('shows twenty pages, one stopped, one in
  trouble, from the paste to the public files')`; `it('takes every green state away when the admin is stopped')`.
- **Done when.** Every command block of the guide runs as written.
- **Risk.** Low.
- **SP rows.** None (ours).

## What changes in other tasks

| Task | Change |
|---|---|
| 1803 | Uses the fetch of 1852 and no longer makes it; depends on 1852 |
| 1808 | One more step: the other pages of the imported account are offered in the box of 1857, with `it('offers the other pages of the account as a list')`; depends on 1857 |
| 1811 | The migration guide has a part on several pages; depends on 1859 |
| 1813 | The review also covers the fetch, the look-up and design [H8][dh]; depends on 1859 |
| 1814 | Acceptance 24 to 40 |
| 1834, 1847, 1866, 1880 | Build on this: the fetch; its form on Workers; the reader; a page of the same admin read from the database |

[f50]: ../../02-spec/f50-status-page.md
[dh]: f50-status-page-design-hub-v1.md
[a1]: f50-status-page-design-appendix-v1.md
[pl]: f50-status-page-plan-v1.md
