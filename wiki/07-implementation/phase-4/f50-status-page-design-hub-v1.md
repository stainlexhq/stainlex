---
title: F50 status page design (v1), the hub — one page that shows the live state of several status pages
version: 1
status: approved by the user 2026-12-30
milestone: M26 (Core)
---

# F50 status page design: the hub

This page designs a new part of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the
self-hosted replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor: **a
list of other status pages with their live state.** A page that has only this list is a hub, such as
status.atlassian.com. Read [part 1](f50-status-page-design-v1.md) (publishing, writing without the admin) and [part
3](f50-status-page-design-3-v1.md) §15 (security) first. The research is [raw
17](../../99-method/raw/17-status-hubs-research.md), the tasks are [1851 to 1859](f50-status-page-plan-tasks-9-v1.md),
the decisions D265 to D269 in [the log](../../06-decisions/decision-log-phase-4-f50-v1.md). The mock-ups are outside
the repository, in `notes/status-hub-2026-12-30/`; the user approved them on 2026-12-30.

This page holds the shapes of the hub, once. "Linked page" is the word in code; people read "status page".

## H1. The design in one minute

1. The team pastes the addresses of status pages. The admin finds each one's name and state, and they press Add.
2. Once a minute the admin reads `/api/v2/summary.json` of each: the file that Statuspage, incident.io, openstatus and
   stainlex serve. It keeps the **state**, and none of the words.
3. A state goes into the page's own files like everything else. Readers never call another host.
4. **A page that has not answered for five minutes shows "No information" and since when,** never its last green tick.
   When the admin itself is down, all of them do.
5. If the page has no components of its own, its headline is about the list. If it has, the headline stays about them,
   and the line below it names what is wrong in the list.

## H2. The questions, and what was chosen

| Question | Choice | Why | Turned down |
|---|---|---|---|
| A kind of page, or a section? | **A section any page may have.** No components of its own: the page is a hub | One thing to build and to learn. A company with 20 products and a team with three suppliers use the same screen | A page type with a switch: a second way to say what the content says already |
| Which sources? | **`/api/v2`** (`summary.json`, else `status.json`) of any address. Anything else, or a page behind a login, is **a link without a state** | One format, served by at least five makers (raw 17 §4). A list with a hole is worse than a link | A reader for each vendor (Instatus, Better Stack, AWS, Google Cloud): each is a promise to follow somebody's file. Reading HTML |
| Who reads, and how often? | **The admin, once a minute, into the page's files** | The page stays plain files, calls no other company (part 3 §17) and makes no visitor known to 20 others. 100,000 readers cause no request at a source | The reader's browser, as Atlassian does: 26 requests a visit, nothing without a script, and a failure is a grey bar for ever (raw 17 §1). Both: two truths on one page |
| Admin down? | All states become "No information" (H5) | We cannot know. The links still work, and that is what the reader needs then | Showing the last states with a time: a green tick from this morning is read as green |
| Whose words? | **Ours.** The name is what the team typed; the state is from our own table; no title of an incident | Nothing hostile, wrong or libellous of another site stands on the team's page, and a changed title is no new edition | Titles of incidents: useful, but they are other people's text. Can be added later without a rebuild |
| The state on top? | Names the worst, counts the rest, says what does not answer (H6). "All" only if every one was read and is well | "2 of 23" is true; a green tick over a red product is not | The worst state alone: one of 23 would paint the page red without saying which |
| Order | The team's, in groups. Trouble does not move a line | A person finds a product where it was. The headline names the trouble | Trouble first, as Sorry does: the list jumps under the reader |
| Logos | Uploaded by the team, one for each line, or none | The page asks no other host for anything | Fetching a favicon |
| Search | **None.** 100 lines at most; from 31 on, groups start closed | The browser's own search finds a name in a page of 100. The largest list seen has 26 | A search field, which needs a script |
| History, uptime | None for a linked page. The hub's own incidents, history and feeds work as always | We do not know what we did not see. The link leads to the page that knows | An uptime from our reads: a figure about somebody else that they would dispute |
| Subscribers | The hub's list gets the hub's own news only, **and the form says so** | Atlassian does the same without saying it. Mail about products is R2 (H9) | Doing it now: needs its own choice for each person, and a limit against flapping |
| Hub of hubs, loops | **A hub is never read for a state;** it can be a link. So nothing can go round (H4.4) | Two hubs that list each other would keep an outage alive for ever | Counting steps, or a list of who was asked |
| Where is it set up? | In the admin, by API and by CLI. **Not in `status.yml`** | Part 1 §4.1: what belongs to the page is in the database, and no setting lives in both | A list in the file |
| Several pages in one admin (R4)? | Both tables name their page from the start; nothing else | A page of the same admin can then be read from the database instead of the network | Building for it now |

## H3. The shapes

### H3.1 Tables

A new schema step, the next free number when it is built. Tried on `node:sqlite` (Node 24.22.2) on 2026-12-30,
deletion included.

```sql
CREATE TABLE linkedPage (                -- content: every change goes through the one rule for writes (part 1 §4.2)
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, name TEXT NOT NULL,
  url TEXT NOT NULL,                     -- https and a host, nothing after it: where readers go and what is read
  groupName TEXT,                        -- a word on the page; not a componentGroup
  position INTEGER NOT NULL, logoKey TEXT,
  isRead INTEGER NOT NULL DEFAULT 1,     -- 0: a link without a state
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE UNIQUE INDEX linkedPageByUrl ON linkedPage (pageId, url);
CREATE TABLE linkedPageRead (            -- what the reads found: no content, so it moves no revision
  linkedPageId TEXT PRIMARY KEY REFERENCES linkedPage(id) ON DELETE CASCADE,
  state TEXT, stateSince INTEGER,        -- what the page said last, and when we first read it
  readAt INTEGER, triedAt INTEGER NOT NULL, retryAt INTEGER,    -- the last good read, the last try, not before
  problem TEXT,                          -- why the last try failed, one of our own sentences
  isLiveFileThere INTEGER,               -- whether it serves a stainlex live.json; asked when added, then once a day
  entityTag TEXT, isTold INTEGER NOT NULL DEFAULT 0
);
```

- `page.settingsJson` gets `linkedPagesTitle`, the title of the list; "Status pages" without one.
- **`notice.subjectKind` allows `linkedPage` too,** in step 2, which no release has shipped. SQLite cannot change a
  CHECK later without copying the table. It is the one thing built ahead (H9).
- A group is a name on the line. It exists while a line has it, and stands where its first line stands.

### H3.2 `site.json`, version 3

```text
page.linkedPagesTitle
linkedPages: [ { id, name, url, groupName, position, logoKey, createdAtMs, updatedAtMs,
                 state,          operational | openIncident | degraded | partialOutage | majorOutage | underMaintenance | unknown;
                                 null for a link without a state
                 sinceMs,        when we first read this state; for unknown the last good read, null if there was none
                 stateBefore } ] for unknown: what it said last, null if nothing
```

Older models have neither field and are read as an empty list. `logoKey` joins the `images` of `publish.json`.
`changedAtMs` is the later of the last change written and the newest change of a shown state.

**No time of the last read is in it.** It would change every minute, and with it 20 files. `live.json` has that time
for the whole page: what is not unknown was read less than five minutes before its `checkedAt`.

### H3.3 `/api/v2` of a page with a list

- `summary.json` gets one key more, **only when there is a list**: `linked_pages: [{ id, name, group, url, status,
  since }]`. `status` is `operational`, `open_incident`, `degraded_performance`, `partial_outage`, `major_outage`,
  `under_maintenance`, `unknown` or `null`; `since` is a time or `null`. All of Statuspage's keys stay.
- **On a hub,** `status.indicator` comes from the list: each state counts as the component status it is named after
  (`openIncident` and `unknown` as degraded), by the rules a page's components have. So something unknown is `minor`,
  never `none`. `status.description` is the headline in plain text. On a page with components both are about those
  alone, as before.
- With links only, nothing is read and `indicator` stays `none`, as for any page without components; `description`
  says that the page has no state of its own.
- The feeds and all other files hold the page's own events only.

### H3.4 Screens, API, commands, code

| Where | What | Role or scope |
|---|---|---|
| Screen 13, **Status hub**, `GET, POST /status-hub` | The list; paste addresses, look them up, add; order; rename a group; the title | viewer; editor to post |
| Screen 13, one line of it, `GET, POST /status-hub/<id>` | One line: name, address, group, logo, "Show its state", what was read; remove | viewer; editor to post |
| `GET, POST P/linked-pages`, `GET, PATCH, PUT, DELETE P/linked-pages/{id}`, `POST P/linked-pages/preview` | The same, in the manner of `P/components`; the body is `linked_page: { url, name, group, position, is_read }`. `preview` takes `addresses`, looks them up and saves nothing; only a `write` key may, as it makes the server call them | read, write |
| `status hub list`, `status hub add <address>… [--name] [--group] [--link-only]`, `status hub remove <id>` | **A**, through that API; `--dry-run` looks up and adds nothing | |

**"Status hub" is the name of the screen in the admin's menu, on every page:** also on one that lists only its
suppliers, as nobody should have to look for it under another name. Readers never see it: they see the title the team
gives the list. In code, in the API and in the JSON one entry is a linked page.

One new code: **`Status/LinkedPageUnreadable`** (Warning): a linked page has given no state for 30 minutes; names it
and the reason. Told once until it answers again, all in one message. `doctor` finds it at once.

## H4. Reading

### H4.1 When

A part of the tick of its own, with its own lease, as the monitor's feed. Publishing in the tick runs after it, so
that a restarted server does not first publish everything as unknown.

| Limit | Value | Why |
|---|---|---|
| Lines on a page | 100 | Read within the time below; about 40 KB of the front page's 500 |
| At once | 10 | |
| One page, redirects included | 8 seconds | |
| All of them | 20 seconds; the rest counts as not read this minute | Publishing waits for it |
| An answer | 512 KB, packed and unpacked | The largest seen has 202 KB. Reading 2 MB of hostile JSON blocked the server for half a second |
| Entries of one list in it | 2,000 | |
| Not answered | **5 minutes** without a good read: unknown | A lost minute is no news. Better Stack waits 15 |

Pages that answered last time are read first, so that dead ones cannot take the time of the others. `If-None-Match` is
sent with the last entity tag. After 429 or 503 with `Retry-After` it waits as told, ten minutes at most. The request
says `User-Agent: stainlex-status/<version>` and nothing about the team.

### H4.2 Which address

What is typed is brought to `https://` and a host; a path is dropped. **Every request, and every redirect, goes
through one guarded fetch** (task 1852), which the import's images (1803) and later the webhooks (1834) use too:

1. `https` on port 443, a host name with a dot, no address in numbers, no user name in it.
2. Every address the name has must be public. One private, loopback, link-local, shared, multicast, documentation or
   otherwise reserved address among them refuses the call, in IPv4 and IPv6, also when one is written inside the
   other.
3. **The connection goes to the address that was checked,** not to a second answer of the DNS. The certificate is
   checked against the name.
4. At most three redirects, each through 1 to 3 again. No cookie, no key, no `Referer`.
5. Time and size as above, enforced while reading, not afterwards.

When a page is added, the address at the end of the redirects is the one that is saved, and the screen says so.
Refused with a reason: the hosts of this page, of the admin and of the subscriber links; an answer with this page's
own `page.id`; an address that is there already.

On Workers a program cannot choose the address it connects to. Whether their own rules are enough is UNCONFIRMED and
belongs to 1847.

### H4.3 From an answer to a state

Only these fields are looked at; all others may be missing or odd. The worst line that holds counts.

| In the answer | State | Mark and word on the page |
|---|---|---|
| `status.indicator` is `critical`, or an open incident with that `impact` | `majorOutage` | Major outage |
| `major`, or such an incident | `partialOutage` | Partial outage |
| `minor`, or such an incident | `degraded` | Degraded performance |
| An open incident with another `impact`, or none | `openIncident` | Open incident, with the mark of degraded |
| `maintenance`, or `scheduled_maintenances` has one `in_progress` or `verifying` | `underMaintenance` | Under maintenance |
| `none` | `operational` | Operational |

- An incident is open unless its `status` is `resolved` or `postmortem`. Missing lists are empty lists: incident.io
  leaves them out.
- `maintenance` is Statuspage's fifth value, seen on 2026-12-30 ([raw 18 §2](../../99-method/raw/18-statuspage-import-answers.md)). Their word
  leaves out an open incident that names no component; here such an incident counts, so it stands above the maintenance.
- The three words for outages follow our own map from a page's status to `indicator` (task 1766), read backwards.
- **Not a state:** no JSON, no `status.indicator`, a value not in the table, HTML with 200, a hub (H4.4). That is a
  failed read.
- `summary.json` answers 404: `status.json` is tried in the same turn. It has no incidents and no maintenance.
- **A stainlex page can be old itself:** its files stay green when its admin has died. So its `live.json` is read too.
  When `checkedAt` is over ten minutes old, "operational" and "under maintenance" count as a failed read; trouble
  stays trouble, since somebody may have written it by hand.
  While nobody can say whether a new page has that file (a 5xx or no answer), the same holds.

### H4.4 Why nothing can go round

The only page whose `indicator` depends on other pages is a hub. A hub is recognised by `linked_pages` with entries
and `components` without, and gives no state to anybody. So no state passes through more than one page. A page that
lists only its suppliers is read like any other: its `indicator` is about its own components.

## H5. Honest in every case

| What happens | The page |
|---|---|
| One source fails for a minute | Nothing changes |
| For five minutes | "No information", "No answer since 14:02. Before that: operational". The headline no longer says "all" |
| It answers again | Its state, "since" that minute |
| All fail at once, so it is probably our own network | All unknown; the time is said once, in the head of the list |
| The part that reads hangs or fails | The same after five minutes: **unknown is worked out from `readAt` when the model is made,** never written by the reader |
| The admin is down | After ten minutes an open page shows its notice (part 1 §5.2), and its script hides every state of the list and shows "No information": both are in the HTML, as with a planned window |
| Somebody writes with `--without-admin` | **The command publishes every state as unknown,** since the `checkedAt` of the last `live.json` the admin wrote. It calls no other host: it needs the store and nothing else |
| The admin comes back | It reads first, then publishes |
| No JavaScript, and the admin is down | The states stay as they were. The footer says when the text last changed and that this is not when it was checked. This is so for the page's own components too |
| The source says something wrong | We repeat it: "Each line repeats what that page says about itself." The team can write an incident of its own |

## H6. The page

**Where the list stands:** on a hub right after the page's own open incidents and running downtime; on a page with
components after them. Its look is in the mock-ups: the rows of `.part` in two columns from 1024 px, a 24-pixel logo,
the name as a link, the state. Three classes are new, `linked-list`, `linked-page` and `linked-logo`, and `is-unknown`
on the hero, which has the colours of `is-maintenance`. No new token.

**The headline of a hub** (look §5 has the others). "Read" lines only; links without a state are never counted.

| When | Headline | Line under it |
|---|---|---|
| An open incident of the hub itself | Its name | The sentences below, about the list |
| One has trouble | Larkmoor Payouts: **partial outage** | The other 22 report no trouble. |
| Several | Larkmoor Payouts and 2 more are **affected** | The first three with their states, "and 4 more", those that do not answer, the others |
| None has, some do not answer | 22 of 23 **operational** | **Larkmoor Terminal** has not answered since 14:02. The other 22 report no trouble. |
| None answers | No **current information** | No status page below has been read since 14:04. Open one to see how it is. |
| Only maintenance | **Planned maintenance**: Larkmoor Ledger | The other 22 report no trouble. |
| All well | All systems **operational** | All 23 status pages below report no trouble. |
| Only links, so nothing is read | Status pages of Larkmoor, nothing highlighted | This page has no state of its own. Open one to see how it is. |

On a page with components one sentence is added to the line under the headline while something in the list has
trouble: "**Coastline Mail**, a service listed below, reports a partial outage."

**What a hub leaves out,** because it would be false or empty: the components' panel; "Uptime" in the menu; "Nothing
is planned" and "Nothing happened in these 14 days". Under "Past 14 days" it says "Only news of this page. What
happened at a product is on its own page."

**Groups** are open up to 30 lines. From 31 on they start closed, but for those with trouble or without an answer, and
each says its sum: "All operational", "1 of 7 affected". On a phone a line with news has its state under the name.
Links open in the same tab, with `rel="noreferrer"`.

## H7. Setting it up

1. **Paste.** One box, one address on each line, 30 at a time. "Look them up".
2. **Look.** Name (`page.name`, at most 255 characters) and state are filled in; group is empty or the last one used.
   An address without a state says so and offers "Add it as a link only".
3. **Add.** The server reads each address again, since a form can say anything, and saves the first state with the
   line. On the page in about a minute.

The name is the team's from then on; a new name at the source changes nothing here. The import of 1808 reads the
account's list of pages (`GET /v1/pages`). When there are more than the one that was imported, it offers them, looked
up already, in this same box.

## H8. Threats

| Threat | Answer |
|---|---|
| Reaching inside the network, by name, redirect or a DNS answer that changes | H4.2. **The third named exception** to "every address the server calls is in `status.yml`" (part 3 §15). A host behind the firewall cannot be listed, on purpose |
| Using the server to knock on doors | Only signed-in editors and `write` keys; only port 443 of public addresses; only fixed paths; 30 addresses a look-up, one look-up at a time, and the limit `write`. The answer says "gives no state", never what came back |
| A huge or endless answer, or one that unpacks to gigabytes | 512 KB and 8 seconds, cut while it runs. The 512 KB hold for the bytes that arrive and for what they unpack to: packed bytes without end can unpack to nothing |
| Script or HTML in a name | Only the name is taken, once, into a field a person sees; escaped like every text. No other text of a source is kept, logged or shown: `problem` is a sentence of ours |
| A source that lies, or is taken over | It can make its own line wrong. No word and no link of its making gets on the page; the address stays the one that was saved |
| A redirect to somebody else after the domain was sold | The state is read there, the link stays. |
| A source that changes every minute | At most one new edition a minute, 20 files. No mail and no alert hangs on it |
| The team's private pages | They cannot be read, so nothing of them gets out |
| Being taken for an attacker by the source | One small request a minute with a name in it, `If-None-Match`, `Retry-After` obeyed |

The person of gate G4 reviews the guarded fetch and this table.

## H9. Subscribers, and what comes later

**Core:** the form of a hub has no choice of components and says "You get what we announce on this page. For news of
one product, open its page and sign up there."

**R2 may add,** each without a rebuild: mail when the state of a listed page changes, for people who tick it (a notice
with the subject `linkedPage`, a table `subscriberLinkedPage`, one message in 30 minutes for one page). **R3's 1866**
(a component that follows *one component* of a supplier, with an override) uses this reader. **R4's 1880** reads a
page of the same admin from the database.

## H10. Load

| Question | Sum | Answer |
|---|---|---|
| Requests | 100 lines, one a minute, one more for stainlex pages | At most 200 a minute, 10 at once |
| Time | 100 answers of half a second, 10 at once | 5 seconds; at worst the 20 of H4.1 |
| Traffic | 20 pages of 5 KB each minute, no `ETag` | 144 MB a day; less where there is one. An estimate |
| Writes when nothing changes | — | None: as today, one `live.json` |
| Database | one row a line, written each minute in one batch | 100 small rows |

## H11. Acceptance

Lines 33 to 40 of [F50](../../02-spec/f50-status-page.md); the [checks page](f50-status-page-plan-checks-v1.md) says
which task closes each.

## H12. What a first version does not do

- No titles or texts of incidents, no planned maintenance of a product before it runs, no history, no uptime.
- No mail, webhook or feed about products. No alert to the team when a supplier has trouble; Home shows it.
- No other format than `/api/v2`, no pages behind a login or in the own network, no path in an address (so no
  incident.io sub-page).
- No single component of a supplier, and no override (R3, 1866). No search, no list of well-known vendors.

## H13. Looked at again as a hostile reviewer (2026-12-30)

| Found | Done |
|---|---|
| A switch "counts in the headline" on each line | Taken out: whether the page has components decides it |
| Groups of their own, with a table, texts and an order | A name on the line |
| Adapters for Instatus and Better Stack | Taken out; the link without a state covers them |
| Keys in `status.yml` | Taken out: a second place for one fact |
| The reader marks a line as unknown. If the reader hangs, it stays green | Worked out from `readAt` when the model is made (H5) |
| A stainlex source whose admin has died stays green for ever | Its `live.json` is read (H4.3) |
| Two hubs that list each other keep an outage alive | A hub gives no state (H4.4) |
| Dead sources are always the ones not read for longest, and would take all the time | Those that answered come first (H4.1) |
| The look-up's answer came back in a form and was believed | Add reads again (H7) |
| A page of links alone would say "All systems operational" | A headline of its own (H6) |
| `changedAtMs` comes from the change log, which a new state is not in: an open page would not see that it changed | H3.2 |
| "Nothing is planned" and "Nothing happened" would be false on a hub | H6 |
| A restore would lose lines added after the backup | They are public and come back from `site.json` (1855) |
