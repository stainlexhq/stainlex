---
title: F50 status page, import from Instatus (v1) — research applied, choices, tasks (1905–1912)
version: 1
status: proposed 2026-12-31, not approved
---

# F50 status page: import from Instatus

A plan for the **stainlex status page** ([F50][f50]), the self-hosted status page in stainlex, an open-source SDK generator with an API
monitor. It can import from Atlassian Statuspage ([part 3 §13][d3]); this adds Instatus. What Instatus gives is in [raw 19][r19], and the
word UNCONFIRMED here means the same as there. The [plan's][pl] rules (§5) apply. Paths: **`S/`** is `packages/status/src/`, **`V/`**
`packages/status-server/src/`, **`K/`** `packages/core/src/`, **`C/`** `apps/cli/src/`.

## 1. In short

- **One new reader, and everything after it stays.** It asks Instatus and fills the same staging table with the same shapes. Preview, question,
  writing in order, the hold on publishing, importing again, the report, the screen and the command stay one.
- **It brings more than any other import from Instatus that we could read:** also the uptime of 90 days to the second, templates and images.
- **Three things need care:** Instatus does not say who really agreed to emails, who has left, or (in its documentation) which incidents are private.
- **A real account has to answer eleven questions** ([raw 19 §13][r19]) before this is released. Building can begin without it.
- **It should be its own release right after 0.6** (§9).

## 2. What comes over

| From Instatus | Here | Notes |
|---|---|---|
| Name, logo, browser icon, website, contact address | yes | The address becomes the support link |
| `brandColor` | the one colour | `#111` and `rgba(…, 1)` become six digits. One that can be seen through stays behind, named |
| Components, groups, order, descriptions, whether uptime shows | yes | Ids are kept |
| Uptime of 90 days | yes | Worked out from the list of outages, by the weights both sides have: 1 and 0.3 |
| Incidents, maintenances, all updates, what is open or planned | yes | Not what the page does not show (§5.3) |
| Templates | yes | Without the name only the team sees |
| Email subscribers who are confirmed, with their components | yes | After the question (§5.1) |
| SMS and webhook subscribers | kept, held until R2 | As from Statuspage |

| Stays there | Why, and what the report says |
|---|---|
| Who has left | Instatus says it nowhere. They are not in the list, so they do not come |
| Slack, Discord, Google Chat; Teams | Must subscribe again, unless 1905 finds an address for Teams, which is then held |
| Postmortems | Not in the reference. Copy them. If 1905 finds them, they come over |
| Time zone, headline, description, search setting | Not given. Set them here |
| Own CSS and HTML | Given, and left: it is written for Instatus's own markup. The report says which places have some |
| Languages | One language here until R4: the default texts come over, `translations` are named |
| General notices | No place for them here. Named, since one may be up now |
| Metrics | R3, named. Unlike Statuspage, Instatus gives the points, so R3 can bring them |
| Private pages | Refused until R5, as from Statuspage |
| Team, groups of readers, monitors, on-call, email sender, analytics | As from Statuspage |

## 3. How the reader fills the staging

The staged documents have Statuspage's shapes. Those are also the shapes of our own API (D252), so they are ours as much as theirs. The reader
translates once, on the way in; nothing later knows Instatus's words.

| Staged | From | Rule |
|---|---|---|
| `page` | the row of `/v2/pages` | `customDomain` or `<subdomain>.instatus.com` is the address. What is not given is `null`, not made up |
| `component`, `componentGroup` | `/v2/…/components` | A group is one that others name, or with `isParent`. `group` is taken as an id or an object. Position: by `order`, then by place in the list, within its group |
| `outage` (new) | `/v1/…/outages` | Only `PUBLISHED`. `from`, `to`, status, component, incident |
| `uptime`, `dayUnderWay` | the staged outages, no request | Each day of the page's zone; where two overlap, major wins; a missing `to` lasts until now. Days without any are one row, as today |
| `incident` | `/v1/…/incidents` | States and statuses by a table. `display_at` is `started`. Text is `messageHtml` through `HtmlToMarkdownService`, else `message` |
| – its components | the staged components and outages | **The status is that of the component now**, so the present code shows what Instatus shows. The first update says the worst outage of that incident, the last one that it is over |
| – its impact | the same outages | By our own `IncidentImpactService`, unless the answer has `impact` |
| `incident` with `scheduled_for` | `/v2/…/maintenances`, then `/v1/…/:id` for each without `components` | The end is `start` and `duration`. The time of the `COMPLETED` update tells one that ended before it began |
| `template`, `metric`, `notice` (new) | their lists | Of metrics and notices only id and name are kept. A template with `deletedAt` is left out |
| `activeSubscriber` | `/v2/…/subscribers?status=confirmed` | Nobody else is asked for. `all` without components is the whole page |

An unknown status, state or shape never becomes a guess: the thing stays behind and is named, or the reading stops with "gave an answer that
this release cannot read".

**Correction of 2026-12-31, after the first part of task 1905** ([raw 20][r20]). Where this differs from the table, this holds:
- Maintenances are listed by `/v1/…/maintenances`. The documented `/v2` is refused with `route_not_allowed`.
- The list of components has no `group`: a child has `groupId`, a group has `isParent`. A hidden one is to be told by `archivedAt`.
- `updates` come in no order: sort them by `started`, then `createdAt`. An update may have an empty text. Its `duration` is in seconds, not minutes.
- `messageHtml` may be without any tag.
- **Postmortems come over after all:** a published one is an update with the status `POSTMORTEM`, while the incident stays `RESOLVED`. The line on postmortems in §2 no longer holds.

**Correction of 2026-12-31, from the filled page** ([raw 21][r21]). It goes before the table and the lines above:
- **Components:** children are only in the `children` of their group's row, without `groupId`. Position: the order of the list, then of `children`.
- **An incident's components come from the updates, not from outages:** each update has `statuses` with the state of each component. `components[].status` is today's state and is not used for the past.
- **Text is always `messageHtml`** through `HtmlToMarkdownService`, whose result escapes signs of Markdown. `message` only when `messageHtml` is missing.
- **Maintenances:** the list has everything, so nothing is asked for one alone. `end` is the planned end, `resolved` the real one; `resolved` before `start` is one called off. The state is the maintenance's own, never that of its last update.
  A start in the past with `NOTSTARTEDYET` stays planned, as Instatus shows it.
- **Outages:** names are objects with `default`. An outage of a maintenance has no `incident`.
- `isHidden` of a general notice is there: the report names only those that are shown.
- `impact` is in the list of incidents. Its `description` is a text that the public page does not show: never stage it.

**Asking.** No limit is documented, so it asks as slowly as Statuspage: one question each 1.1 seconds, a minute's wait after a 429 or
as long as `Retry-After` says up to ten minutes, five tries, until an empty page. Only documented addresses, or the key gets `route_not_allowed`. 25,000 subscribers take
about five minutes, 300 maintenances another five.

**Correction of 2026-12-31.** There are limits, in the headers of each answer and by address: 100 requests in 5 minutes for incidents, maintenances, outages, and for one incident ([raw 20 §2][r20]). One
question each 1.1 seconds breaks that after 100 of the same address. So the reader for Instatus also reads `RateLimit-Remaining` and `RateLimit-Reset`, and waits for the reset when nothing remains. If subscribers have the same limit
(not seen), 25,000 of them take about a quarter of an hour. A 500 with "No status page for that" means that the thing is not there: it is not tried again.

## 4. What becomes neutral, and what is not touched

| Now | Becomes | Why |
|---|---|---|
| `StatuspageClient` | `SourceApiClient`, given host, header and waits by a constant for each service (alternative: `SlowApiClient`) | Pauses, tries, lease and the care for the key are the same |
| `ImportReaderService` | keeps lease, opening, going on and finishing; `StatuspageSourceReader` and `InstatusSourceReader` read lists, behind `ports/import-source-reader.port.ts` | Two readers, one frame |
| `StatuspageAccountService` | one of two that list the pages of a key | |
| `StatuspageProblem`, `StatuspageUnreadableException`, their words | `SourceProblem`, `SourceUnreadableException` with the service | |
| `createStatuspageImport`, `…Tools`, `IStatuspageImport…`, `StatuspageImportService`, `importStatuspage`, `StatuspageKeyRefusedException`, `StatuspagePageUnclearException` | `createStatusImport`, `StatusImportService`, `importPage`, … with `source` in the request | |
| The `import` row, its report, progress and result | have `source`. A row without it is Statuspage's: 0.6 may have been stopped in the middle | No new table and no migration |
| The staged types | `Pick<…>` of what is really used, so that the new reader need not fill in fields of Twitter | Types only |
| The sentences that say "Statuspage" | take the name of the service. A rule may belong to one service only | §6 |
| `createStatuspageProof`, the test for "old", `ImportLeaverService` | ask the service: `isDoubtful`, the words of the proof, how leaving is known | §5 |

**Not touched:** every service that writes (`import-page`, `-component`, `-uptime`, `-incident`, `-downtime`, `-template`, `-write`, `-change`),
all of `S/services/*import*`, the staging SQL, the hold on publishing, the lease, `importedRow`, the names `IStatuspageComponent` and its peers,
the texts of a Statuspage import, `stainlex status import statuspage` with its flags, variable, JSON and exit codes. Three exceptions, each small: a zone and a
search setting that are not given are not written (`import-page`), subscriber proof words, and the length of an id (next).

**Found on the way: an id has 12 characters in three places,** and Instatus's have 25 and more. `S/services/publish-key.function.ts` would delete the page of an old
incident once it leaves the public model, so its address would break. `old-page-copy.service.ts` would cut the id off, and
`S/schemas/emergency-file.schema.ts` would refuse an update without the admin on an imported incident. Task 1907.

## 5. Where the two differ in truth

### 5.1 Consent
Statuspage has a day from which on everybody was asked. Instatus has none: `confirmed` is also true for people a team added without asking, and no field says who. So:

- **The question is about every email subscriber who is not here yet,** not only about old ones. The two answers stay: keep, or ask first.
- Title: "1,204 people are confirmed at Instatus". Text: "A team can also add people there without asking them, and Instatus does not say who was. Keep them if they
  signed up on your page themselves. If your team added them, ask first: each gets one email, and nothing else before they say yes."
- **The proof has the day of the reading,** "Marked as confirmed at Instatus on 31 Dec 2026. The team chose to keep them.", unless the real list has `createdAt`. The
  id is not read for a date. A restore compares that day with the days of leaving; it is later than any leave before the import, so 1909 tests that a leave made here wins.

### 5.2 Leaving, and a second run
Statuspage lists who has left. At Instatus they are only missing. So on a second run **whoever an import from Instatus brought, and who is no longer in its list, has left**: they are
taken out here and kept as a hash, unless they confirmed or chose here themselves. To be safe:

- `consentJson` gets `importSource`, so that nobody from a CSV, or from Statuspage, is taken for missing.
- When somebody leaves while the list is read, the next page moves up by one and skips a person. So when anybody is missing, the list is read once more, and only who is missing
  in both counts.
- An empty or refused list takes nobody out. The preview says how many it would be, before anything happens.
- On the first run nobody can be known to have left. The report says so, and warns of putting an old CSV beside it.

Everything else follows today's rule: what is new is added, what nobody changed here is refreshed, what was changed here stays, a third run changes nothing.

### 5.3 What is private
- **Incidents.** If 1905 finds a field, that decides. If not, the import asks for `/<id>` on the public page, without the key: 200 comes over, a way to the front page (as an
  unknown id has) stays behind and is counted: "4 incidents your page does not show". It costs a request for each that is not here yet. An answer that is neither stops the import.
- **Pages.** `private` or `secureLink` in the list refuses the page. If neither is reliable, a page whose front cannot be read without a key is taken for private.
- The people in `user`, `responders` and groups are never staged.
- **Added 2026-12-31:** a field was found, `visibilityState`, `PUBLISHED` on a public incident ([raw 20 §5][r20]). Only `PUBLISHED` comes over; any other value, or none, stays behind and is counted. Its value for a private
  incident is not seen yet, so asking the public page stays planned until it is. There, `/<id>` has to be asked, not `/incident/<id>`, which leads on for an unknown id as well. A page has `pageType`: only `PUBLIC` is read, and neither
  `private` nor `secureLink` was in the list.
- **Settled 2026-12-31** ([raw 21 §1][r21]): a private incident **is in the list**, as `UNPUBLISHED`, and so are its outages. The field decides; the public page is not asked, which saves a request for each incident. IN-4 stands by itself with it.
  A private incident is counted in the report, never named: "4 incidents that your page does not show stayed at Instatus".
  **Since 2027-01-01** one that was made private after it came over is named, by its name here, as the components are: "1 of them is here already". It stays here until somebody deletes it.
- Every incident, update and maintenance holds addresses (`user`, `uniqueEmail`) and a `description` that Instatus wrote by itself. The reader copies named fields into the staging, never a whole answer.

### 5.4 Uptime
- Nothing has to be asked day by day: outages come a hundred at a time, and the days are worked out here.
- **Which day an outage belongs to depends on the time zone, which Instatus does not give.** It is that of the page here; a new page gets UTC, and the report says to set the zone and import
  again, which works all days out anew.
- An outage of today that is over and has no incident is lost until the next import, which brings it. For Statuspage it stays lost; the sentence differs.
- Where an incident has `customImpactPercentage`, our figure differs a little: named.
- **Added 2026-12-31** ([raw 21 §7][r21]): Instatus counts in whole minutes, the minute of the end included; we count to the second. Over 90 days the digits were the same, over two days 98.06 against 98.09. We keep the seconds, since they are what
  happened. The percentage of its own is in the update's `statuses`, so the report can name the incidents that have one. Instatus draws its bars on days of UTC.

### 5.5 Addresses
| Old address | Kept? |
|---|---|
| `https://status.example.com/<id>`, `/incident/<id>`, `/maintenance/<id>` | **Yes, with one rule in our `404.html`:** its script sends an address of these forms to `/incidents/<id>`. One file for all, nothing for each incident. It needs JavaScript, and a store that serves `404.html`, which our hosting guide asks for already |
| `/history.rss`, `/history.atom` | Yes, the same address. Readers may show entries once more, since these have new ids |
| `/history/1`, `/summary.json`, `/v2/…`, `/v3/…` | No. Tools change to `/api/v2/summary.json` |
| Anything at `<subdomain>.instatus.com` | No: that name belongs to Instatus. The team can leave the old page up with a last notice |

## 6. The screen and the command

**One screen, `/import`.** The title becomes "Import your status page". The first field is "Where is it now?", with **Atlassian Statuspage** and **Instatus**, each with its
logo. The key follows, and beside it where to get it, for the chosen service. The rest is as it is. Set-up says "Is your page at Statuspage or Instatus?"

- Key of Instatus: "Developer, New key. Choose *Can only view*, only this page, and an end." Unlike at Statuspage, it need not open everything.
  **Correction of 2026-12-31:** it must also name the role. A key with the role Editor may not read subscribers or metrics ([raw 20 §1][r20]). "Choose the role *Member*" is the likely text; it is not seen yet.
  **Settled 2027-01-01** ([raw 23 §1][r23]): *Member* with *Can only view* is enough for all that is read.
- **A key that begins with `inst_sk_` is never sent to Statuspage:** the form says that it belongs to Instatus. The other way round it cannot be told, since older keys have no
  such beginning.
- Lines read as for Statuspage, with the other name. Lines of one service only: §2, short links, the eleven colours, folders.

**The command.** `stainlex status import instatus`, with the same `--page`, `--dry-run`, `--old-subscribers keep|ask` and `--state`, the same words, exit codes and JSON, which gets
`source`. The key comes from `INSTATUS_API_KEY`. Its help says of `--old-subscribers`: what to do with the people of the old page, who may never have been asked.

## 7. How it is tested

- **A stand-in, `InstatusStandIn`,** on a loopback port like `StatuspageStandIn`: bare arrays, pages from 1 with 100 at most, the refusals of [raw 19 §1][r19], and
  `route_not_allowed` for every address that is not documented. Its account is made from the documented examples, marked as documented and not seen. It covers both forms of
  `group`, lists with and without optional fields, and people who leave during a reading. 1905 replaces it with cleaned real answers.
- **Nothing changes for Statuspage:** before 1906, the full report, preview, screen, `--help` and JSON of the recorded account are kept as goldens; after each task they are the same to
  the byte.
- **Only a real account proves:** the eleven questions of [raw 19 §13][r19]; that 90 days of each component give Instatus's own percentage; that a private incident stays behind; that
  real HTML turns out well; that a second run takes out exactly who left.

## 8. Tasks

```
1905 (needs the account) ─────────────────────────────┐
1906 ─┬─ 1908 ─┬─ 1910 ─ 1911 ─ 1912 (also needs 1905)
      └─ 1909 ─┘
1907 (by itself)
```

1905, 1906 and 1907 can run side by side, then 1908 and 1909. At most three at once.

### Task 1905: what a real account answers (S, spike)
- **Goal.** The eleven questions have an answer or a reason. **Depends on.** The owner (§10).
- **Files.** `wiki/99-method/raw/20-instatus-import-answers.md` (or the next free number), `V/fixtures/instatus-account/`.
- **Build.** Fill the account by its API with a second key that may change things; read it with a view-only key. Invent ids in the fixtures, leave out names, addresses and keys.
- **Failing tests first.** None: a spike. **Done when.** Each gap of §3 and §5 is closed, or this plan has a v2.
- **State on 2026-12-31: the first part is done, on a nearly empty page** ([raw 20][r20]), with first fixtures. The second part, the filled page, too ([raw 21][r21]), with the
  fixtures of a whole account. The page stays as it is for 1912. Open: subscribers (a key with the role Member, best one that can only view), a hidden component, a private page.

### Task 1906: an import knows its service (M)
- **Goal.** §4 without any change that a user of Statuspage can see. **Depends on.** Release 0.6 being cut.
- **Files.** Create `V/enums/import-source.enum.ts`, `V/ports/import-source-reader.port.ts`, `V/services/source-api-client.service.ts`, `statuspage-source-reader.service.ts`; change
  `import-reader.service.ts`, `import-reading.service.ts`, `statuspage-import*.module.ts`, `import-*.constant.ts`, `K/statuspage-import.wiring.ts`, `K/services/statuspage-import.service.ts`.
- **Failing tests first.** `it('says word for word what it said before')`; `it('takes an import without a service for one from Statuspage')`; `it('goes on with an import that 0.6 began')`;
  `it('sends a key to the host of its own service only')`.
- **Risk.** It touches finished work. Names move in a commit of their own, before any behaviour.

### Task 1907: longer ids, and the old addresses (S)
- **Goal.** An imported incident is a full one, at its old address. **Depends on.** —
- **Files.** `S/services/publish-key.function.ts`, `old-page-copy.service.ts`, `S/schemas/emergency-file.schema.ts` (one shared pattern in `S/constants/`: 12 to 40 lower-case letters and digits),
  `not-found-page.service.ts`, `S/browser/page-script.ts`. New ids stay at 12.
- **Failing tests first.** `it('keeps the page of an old incident with a long id')`; `it('copies the page of a long id whole')`; `it('takes an update without the admin on a long id')`; `it('leads
  /<id>, /incident/<id> and /maintenance/<id> to the incident')`; `it('stays where it is for any other address')`.
- **Risk.** An older command line refuses an emergency file with a long id: the notes say to update both.

### Task 1908: reading Instatus (M)
- **Goal.** A whole account is in the staging, slowly, and can stop. **Depends on.** 1906.
- **Files.** Create `V/services/instatus-source-reader.service.ts`, `instatus-account.service.ts`, `instatus-event.function.ts`, `instatus-component.function.ts`, `outage-day.service.ts`,
  `V/interfaces/i-instatus-*.ts`, `V/constants/instatus-api.constant.ts`, `V/test-support/instatus-stand-in.spec-support.ts`; change `V/enums/import-item-kind.enum.ts`.
- **Failing tests first.** `it('asks documented addresses only')`; `it('continues where it stopped')`; `it('takes a group as an id and as an object')`; `it('cuts an outage over midnight into the days of the
  page')`; `it('counts two outages at once only once, the worse one')`; `it('counts no outage that is not published')`; `it('shows what Instatus shows while an incident is open')`; `it('leaves behind what the
  public page does not show')`; `it('refuses a private page before it reads more')`; `it('names a thing with a state nobody knows')`; `it('works all days out anew in another time zone')`.
- **Risk.** High: privacy (§5.3). A second reviewer.

- **Built 2026-12-31.** What 1910 has to know:
  - `IImportFacts.left` has what stays: `hiddenEventCount` (a number, never a name), `unknownThings`, `notices`, `ownPercentages` (their days can have another figure here), `repeatedMaintenances`,
    `notGiven` (the time zone and who left). `page.notes` has, by Instatus's own names, the places with CSS or HTML, the other languages, and the pictures that are Instatus's own.
  - `zoneId` is always `null`, so the present line on the time zone does not fit. Nor does the one on hidden uptime: Instatus gives it for every component, and it comes over.
  - `css_link_color` is empty without a colour, and as Instatus wrote it when something shines through.
  - The part "incidents" of the progress is made of the lists `incident` and `maintenance`, and nothing waits while the uptime is worked out.
  - `SourceProblem` has two more: `roleRefused` and `formUnknown`. A list of templates, notices or metrics that the role may not read is in `refusedLists`; for any other the reading stops.
- **Waiting.** One request in 3.1 seconds over all addresses. `Retry-After` counts, else `RateLimit-Reset`, for ten minutes at most, and the lease is renewed each minute meanwhile. This holds for Statuspage too.
- **Postmortems, decided 2026-12-31:** no field that was seen tells a draft, so one comes over only when the public page of its incident (`/<id>`, asked without the key and at the same pace) shows its text to a reader. Text in scripts,
  attributes and comments does not count. By [raw 20 §5][r20] the page shows it to a plain request; if a browser were needed, all would stay behind. `left.unprovenPostmortems` names the incidents of the others, for
  1910: "1 postmortem that we could not find on your public page".
  **Not proven is not gone** (decided the same day): one that is here already stays as it is, and `left.keptPostmortems` names those, for the same line: "1 of them is here already, and stays as it is."
  Only when Instatus itself has none any more does the rule of importing again decide.
- **Hidden components, decided 2026-12-31:** a component or a group comes over only when the public list `/components.json` has it and it has no `archivedAt`. That list is asked for without the key, afresh directly before and directly after the list of components, and what either copy lacks stays behind;
  without it the import stops (`SourceProblem.publicPageUnread`). For 1910: `left.hiddenComponents` ("2 components that your page does not show", with their uptime) and `left.keptComponents`, those of them that are here from an import
  before: "They stay as they are here, and readers see them. Delete them here if nobody should." Incidents, maintenances, templates and people's choices lose only the name.
- **What the public list cannot prevent:** a cache may keep it for about three minutes (`max-age=120`, `stale-while-revalidate=60`, [raw 20 §6][r20]), so a component that was hidden within those can still come over. Its status is the one of that list
  too, where the API says another: one that recovered within those minutes can come over as down. The next change of its status or the next import corrects it.
- **Texts, from the review of 2026-12-31:** every text goes through `keepVisibleHtml` on its way into the staging: comments, scripts, hidden elements, attributes and the words behind a picture are left out. Every address in a postmortem has to be on the
  public page as well. The public page is asked at the domain of the team, then at `<subdomain>.instatus.com`; an answer with `data-status-live` is a page of ours and proves nothing. After three tries in vain nothing is noted.
- **Maintenances, decided 2026-12-31:** they say nothing of who may see them, so the public page proves them. `/v3/summary.json` has all that go on or are to come, in one request; every other one is asked for at `/<id>`, and has to say its name there.
  300 past ones take 300 requests, about 15 minutes. A private one leads to the front page, and one that was called off answers 500: both stay behind, as any that cannot be read. `left.unprovenMaintenances` names them, and
  `left.keptMaintenances` those that are here already, which stay as they are.
- **Still open for 1912:** that a published postmortem is found on its page, and what a draft looks like; hidden components, tables and code from the dashboard, whether a team's own picture can be at `instatus.com`
  (it would stay behind, named), a 429, a repeated maintenance, one that says `INPROGRESS`.

### Task 1909: the people of Instatus (M)
- **Goal.** §5.1 and §5.2. **Depends on.** 1906.
- **Files.** Change `V/services/import-subscriber.service.ts`, `import-consent.service.ts`, `import-leaver.service.ts`, `V/constants/import-consent-words.constant.ts`; create
  `V/services/instatus-person.function.ts`.
- **Failing tests first.** `it('asks about everybody whom Instatus calls confirmed')`; `it('reads nobody who has not confirmed')`; `it('takes out who is missing on a second run')`; `it('keeps who confirmed here,
  came by a list or from Statuspage')`; `it('reads the list again before it takes anybody for missing')`; `it('takes nobody out for an empty or a refused list')`; `it('brings back nobody who left here, also after a restore')`;
  `it('gives no wider choice when all chosen components are gone')`.
- **Risk.** High: a mistake writes to people who said no. A second reviewer.

### Task 1910: the report, the screen and the command (M)
- **Goal.** §6. **Depends on.** 1908, 1909.
- **Files.** `V/constants/import-*-rules.constant.ts`, `import-screen-words.constant.ts`, `import-report-words.constant.ts`, `set-up-words.constant.ts`, `V/services/import-start-content.service.ts`,
  `import-screen.service.ts`, `import-run.service.ts`, `C/services/status-import-command.service.ts`, `K/services/env.service.ts`.
- **Failing tests first.** `it('asks which service, and says where its key is made')`; `it('sends no key of Instatus to Statuspage')`; `it('has a line for everything of §2')`; `it('never says Statuspage in an import from
  Instatus')`; `it('prints the same report as the screen')`; `it('imports the account of the stand-in end to end, and a third run changes nothing')` (`test/e2e/f50-import.e2e.spec.ts`).
- **Done when.** Seen in a browser at 390 and 1440 pixels, dark and light, by keyboard too.

### Task 1911: documents (S)
- **Goal.** A team can move by itself. **Depends on.** 1910.
- **Files.** `docs/cli/commands/status-import-instatus.md` and the generated references, `docs/cli/quickstarts/migrate-from-instatus.md`, `docs/cli/environment.md`, `docs/agents/status.md`, privacy guide, README, the notes of the
  release, [part 3 §13][d3]; texts for the website.
- **Failing tests first.** `it('runs every command of the guide')`, beside `test/e2e/f50-guides-statuspage.e2e.spec.ts`.

- **Written 2026-12-31:** the guide [Move from Instatus](../../../docs/cli/quickstarts/migrate-from-instatus.md), the lines in the other guides, and [raw 22](../../99-method/raw/22-instatus-import-answers-3.md).
  Compared with the finished import on 2027-01-01, and `it('runs every command of the guide')` is in `test/e2e/f50-guides-instatus.e2e.spec.ts`. The texts for the website are apart. `docs/cli/whats-new-next.md` gets the number of the release as its name once there is one.

### Task 1912: the real import (S, gate)
- **Goal.** What only a real account proves (§7). **Depends on.** 1905, 1911, and a clear review of 1906 to 1910.
- **Done when.** Every figure of uptime equals Instatus's own to its last digit or has a named reason (since 2026-12-31: the staged outages, counted by the rule of [raw 21 §7][r21], must give it exactly); a private incident stayed behind; a second run was right; nobody got an email. The key is revoked.
- **Done on 2027-01-01, but for people** ([raw 23 §4][r23]): by the screen and by the command, each twice. All days of uptime were those of the published outages to the second, and that list gives Instatus's own figures by the rule of [raw 21 §7][r21]. Two private incidents stayed behind, the
  second run changed nothing, and nobody got an email. Two faults were found and repaired: the public pages were read as empty, and the report said nothing of whoever never confirmed. Open: a confirmed subscriber, and one who leaves between two imports. The key is not revoked yet.

### What 1906 to 1909 must know (added 2026-12-31, from [raw 20][r20])

- **1906.** The waits of `SourceApiClient` are by address and follow the headers, not one constant for a service. Which answer is final is a rule of the service too: Instatus answers 500 for a thing that is not there, and 403 for a page that is not there.
  It never logs headers: they hold the name that the owner gave the key.
- **1907.** The ids seen have 25 characters. The three old forms of address are right as planned.
- **1908.** The corrections in §3, §5.3 and §5.4. The fixtures in `V/fixtures/instatus-account/` are a whole real account, cleaned. Not seen, so marked in the stand-in: a hidden component, a group without components, a repeated maintenance, one that says
  `INPROGRESS`, a private page. `it('leaves behind what the public page does not show')` uses the two `UNPUBLISHED` incidents and their outages; the check by the public page falls away. A new test: `it('takes the state of a component from the update, not
  from today')`.
- **1909.** A key whose role may not read subscribers gets `role_not_allowed`. It is a refusal, not an empty list:
  - It is asked for **first**, one row, before anything else is read, so that the preview says it before anything happens.
  - The preview, the report, the screen and the command say one sentence, and **never "0 subscribers":** "Your subscribers stay at Instatus: this key may not read them. Make a key with the role *Member* there and import again; what is already here stays."
    That the role Member is enough is not seen yet.
    **Seen on 2027-01-01:** it is ([raw 23 §1][r23]).
  - Everything else may be imported without them. On a second run nobody is taken for missing (§5.2). The JSON has `"subscribers": "refused"`, not a number.
  - Tests: `it('says that a key may not read subscribers, and what to do')`; `it('never says 0 subscribers for a refused list')`.
  - What a subscriber looks like, and what is said of somebody who left, is **still not seen**. 1909 can be built on the documentation, but is not done before a key could read them.
    **Seen on 2027-01-01,** for one person who never confirmed ([raw 23 §3][r23]). Whoever left is most likely not listed.

### Task 1909 as built (2026-12-31)

Built on the documentation: **no real list of subscribers was seen yet**, so all of it that Instatus answers is UNCONFIRMED.
**On 2027-01-01 one was** ([raw 23 §3][r23]): the shape below holds for somebody told by email. It also has `createdAt`. The proof keeps it as what it is, "on the list at Instatus since 3 May 2025", beside the day of the reading, which stays the time of the proof: it is not when somebody agreed. The list takes 45 requests in 5 minutes, so 25,000 people
take about 27 minutes. A confirmed person and somebody who leaves between two imports are still UNCONFIRMED.

- **For the reader of the account (1908).** Its `readAccount` calls `InstatusPeopleReader.askAccess(run)` before anything else and `.read(run)` after everything else. Paths begin with `/v2`, so the base address of its
  `ISourceApi` is `https://api.instatus.com` without a version. `ImportMissingService`, which the people reader needs, takes the store, the staging and the clock.
- **One place knows the shape:** `readInstatusSubscriber`. `confirmed`, `approved` and `all` must be there as yes or no, `components` as a list of ids or of objects with an `id`. Anything else, in any row, is taken for no list at all: the rest goes on without people, as after a refusal, and the report says so and what to do (decided 2026-12-31).
  Only whoever is confirmed and approved is staged. Somebody with an address and a telephone number is two subscribers here, one of them held.
- **Choices.** `all` with a list of components is that list. A chosen group stands for its components only while nothing else that was chosen is gone, since the missing one may have been the one of that group.
- **Kept once is kept.** Whom an earlier import brought as active is not in the question again, and still follows what they choose at Instatus, also when they left there and came back under a new id.
- **Who somebody is here** (`InstatusIdentityService`): the id here is a keyed hash of the id there and the address. So an address that was changed there is somebody new, about whom the question is, and the old one leaves.
- **Who is missing** came from this very page there (`importSource` and `importPageId` in `consentJson`), has an address that is in neither of two readings, and has neither confirmed nor chosen here. The second reading is made only when somebody is
  missing; who comes over is then who is in the second.
- **Nobody is taken out,** and the report says why and how many it is about, when the list is empty, refused or not read twice to its end; when somebody of the first reading is not in the second, or more rows stood in
  the first one again than the second has people who are new, since then the order changed and somebody may be in none of the pages; when those who are here came from another page there; or when more than a quarter of them and more than three are missing (decided 2026-12-31).
  **What stays open:** a changed order in both readings, together with at least as many sign-ups, is not seen, and only the guard of a quarter stands before it.
- **A leave here always wins** over such a proof, whatever its day: it is only the day of the reading, and an import into a restored copy can come before the server has read who left (`LeaveRecordService`).
- **A refusal, a list that is not as expected, or an Instatus that fails for them again and again** (`IImportFacts.peopleGap`), at any moment, forgets who was read so far, and the rest goes on. The next reading asks again, since the key may be another one. The report then has no line about people but the one sentence.
- **Left for 1910:** the other lines that still say "Statuspage", what a first import says about people who left before it, `"subscribers": "refused"` in the JSON, and the progress of the reading.

## 9. When: in 0.6, or right after?

**Its own release right after 0.6.** 0.6 is built, reviewed and in its last checks. Task 1906 goes through the heart of the finished import, and the drill that 0.6 still has to pass ([core drill](core-drill-v1.md)) imports by that very code.

| | In 0.6 | Right after |
|---|---|---|
| Building, with agents, by the clock | 9 to 11 h | 9 to 11 h |
| On top | 3 h: all proofs of the Statuspage import, the full CI and the import part of the drill once more | 1.5 h: CI, notes, website, publishing |
| 0.6 waits | 12 to 14 h, and as long as the account is missing | not at all |
| If Instatus surprises us | 0.6 is late | only this is |

The hours follow what tasks 1803 to 1808 took on 2026-12-31: about two hours for an M, and as much again for review and repairs where people's data is concerned. They are an estimate, not a promise. **Work can begin at once** on a branch
beside 0.6.

## 10. Choices, and what the owner gives

| # | Choice | Recommendation |
|---|---|---|
| IN-1 | In 0.6 or after | **Its own release right after** (§9) |
| IN-2 | Whom the question is about | **Everybody confirmed there**, since nobody can tell. The other way, keeping all without asking, would trust a word that proves nothing |
| IN-3 | Whoever is missing on a second run | **Is taken out**, with the four guards of §5.2. Else people who unsubscribed at Instatus after the first import would get emails |
| IN-4 | Private incidents, if no field tells | **Only what the public page shows comes over** |
| IN-5 | Old addresses | **One rule in `404.html`.** A small file for each incident would also work without JavaScript, but doubles the pages |
| IN-6 | Name of the flag | **Keep `--old-subscribers`** for both. Alternative: `--subscribers` |
| IN-7 | Own CSS | **Stays there, named** |
| IN-8 | Neutral names in §4 | As listed. The shapes keep their name, so that finished files stay as they are |
| IN-9 | A real account before the release | **Yes, a gate**, because of IN-3 and IN-4 |

IN-1 to IN-4 are for the owner. The others stand as recommended unless he objects.

**From the owner, about 20 minutes:**

1. **A free Instatus account (Starter)** with one test page. It has the API, incidents, maintenances, templates, notices, five metrics and 200 subscribers ([pricing](https://instatus.com/pricing.md)).
2. **Two keys** from Developer: one "Can only view", one "Can view and change", both for this page, with an end in two weeks. Into the same private file as the key of Statuspage, as `INSTATUS_API_KEY` and
   `INSTATUS_FILL_KEY`; never into the chat.
3. **By hand in the dashboard,** since no documented call does it: one postmortem; and two addresses of his own that he confirms by email, of which one then leaves. The rest, a private incident
   and a hidden component included, the agent makes with the second key.
4. **On the day of 1905, the 7-day trial of Pro,** for a custom domain, people added without asking and a second language. Private pages are a trial of 14 days (Private Pro). Whether a trial wants a card is UNCONFIRMED.
   Without a trial, 1905 leaves those three open and the import refuses or asks, as above.

[f50]: ../../02-spec/f50-status-page.md
[d3]: f50-status-page-design-3-v1.md
[pl]: f50-status-page-plan-v1.md
[r19]: ../../99-method/raw/19-instatus-import.md
[r20]: ../../99-method/raw/20-instatus-import-answers.md
[r21]: ../../99-method/raw/21-instatus-import-answers-2.md
[r23]: ../../99-method/raw/23-instatus-import-answers-4.md
