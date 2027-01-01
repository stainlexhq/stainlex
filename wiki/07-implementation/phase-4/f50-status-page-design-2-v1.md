---
title: F50 status page design (v1), part 2 — the monitor link, incidents, planned downtime, the admin and signing in, subscribers
version: 1
status: approved by the user 2026-12-29
milestone: M22 to M26 (Preview and Core)
---

# F50 status page design, part 2

This page continues the design of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the
self-hosted replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. Read
[part 1](f50-status-page-design-v1.md) first (architecture, the store, publishing). [Part
3](f50-status-page-design-3-v1.md) follows (§11 to §22). Shapes are in the
[appendix](f50-status-page-design-appendix-v1.md). Keys such as (GOOG) are listed in [appendix
2](f50-status-page-design-appendix-2-v1.md) §K.

## 6. The monitor link

### 6.1 First, changes to the monitor (milestone M22)

The survey found gaps that hurt F48's own users: an outage's start is lost when it ends, a run cut off at its time limit
stores nothing, four checks at a time are too few, and slow looks the same as dead. They are fixed first, as a release
of their own, listed in [appendix 2 §G](f50-status-page-design-appendix-2-v1.md). The monitor then writes one new small
file per location, the **status feed**: for each check its state, since when, and the recent outages. About 15 KB for
100 checks.

### 6.2 Pull, not push

The admin reads the feed from the monitor's own history store once a minute, with a read-only key. The other way, a
signed webhook to the admin, was rejected: the monitor's webhook is not queued, so one lost message leaves an incident
open for ever (survey §4), and it needs the admin to be reachable from the monitor. A file read again each minute heals
by itself. Cost: up to a minute of delay.

A feed says by when its next run is due (`nextRunBy`: the schedule's next time, with room for a missed run, at least five
minutes), so a check that rests at night wakes nobody. After that time it is **quiet**; one that does not say is quiet after
three intervals. Its checks count as unknown, the team is told, and nothing public changes. The feed usually lives with another provider, so a monitor whose own network is broken
cannot write it, and goes quiet instead of reporting every service down.

### 6.3 From checks to a component

A component's screen has a list, "Checks that watch this", filled from the feed. That is all there is to set up.

- All of its checks failing: major outage. Some: partial outage. Only slow: degraded performance. A run is **slow** when
  the only assertions that failed are about response time; it is confirmed by the same rule as a failure (§6.4), and one
  real failure among the confirming runs makes it an outage. Any check can be given a fixed status instead.
- With several locations the monitor's own quorum decides whether a check is failing.
- A skipped check (a missing secret, say) is unknown, not failing. The team is told that the check cannot run. Skipped
  runs, and runs the deadline cut off, are left out when runs are counted.
- A component with no checks is moved only by people. A check on no component is only the monitor's business.

### 6.4 Confirm, then one incident at a time

Each check is judged by itself; a component fails when one of its checks does. The feed carries the last ten results of
each check, so the judgement needs no memory.

- **A failure is confirmed** when a check has failed **twice in a row, 2 minutes apart or more**, or in **4 of its last
  10 runs**. The first catches an outage; the second a service that answers every other time, which would never fail
  twice in a row. It counts as a partial outage.
- **It is clear** when no check has failed for **5 minutes** and each has passed at least twice since.
- Time and not only a count, because runs get slower exactly when things break. The two times can be changed per
  component; nobody should need to.

**Once a minute the rule looks at the state, not at the change:** *a component that is failing and not covered gets a
draft* (or an incident, if it is on automatic). Covered means one of these:

| Covered by | Until |
|---|---|
| An open draft or incident that names it | It closes. New failures go on its private timeline |
| Maintenance on the component | 5 minutes after it ends |
| A person who dismissed this failure, or resolved while the checks still failed (the button warns) | The checks are clear |

So a failure that outlasts its maintenance does open, five minutes after the end, and a missed minute or a restart loses
nothing.

- **Failures close together are one event.** A component that is confirmed within 10 minutes of an unpublished draft
  joins it.
- **Coming back** within 30 minutes of clearing reopens the same draft, or adds an update to an automatic incident.
- **After silence.** When a quiet feed returns with passes while an incident is open, the 5 minutes of clear start then.
  One good run does not close anything.
- **Start time** is the first failure, or the end of the maintenance if that is later.

With a one-minute check: first failure, confirmation 2 to 3 minutes later, plus up to 1 minute to read the feed. A draft
and an alert in **about 4 minutes**, before PagerDuty's advice of a first post within five (raw 16 §4) has passed.

### 6.5 The draft

The admin writes the draft from a fixed sentence and the component's public name, with no check name and no error text.
The alert (Slack and email) says what failed, since when, and links to the draft. The link never publishes by itself,
because mail scanners open links. Behind sign-in the person sees the exact public text and the number of people who will
be told, and presses **Publish**.

| Then | What happens |
|---|---|
| Nobody acts | The alert repeats after 10, 30 and 60 minutes, then stops. The monitor's own channels do the paging |
| It recovers first | The draft is withdrawn and the team told. Two buttons: publish it as a past incident, or leave it |
| Someone dismisses it | Nothing more for this outage. A later one starts fresh |
| It recovers after publishing | The incident shows "all checks pass since 03:40" to the team, with a one-click "resolved" text. A person decides |

**As built (task 1764, 2026-12-29).**

- **"Within 10 minutes" is counted between the first failures,** not between the moments they were confirmed. A minute that
  the server missed then changes nothing.
- **Downtime covers a component from its start to its end,** or to its planned end when nobody has ended it. So downtime that
  goes on because checks fail (§8.2) still gets its draft, five minutes after the planned end. A window that has begun counts
  even when nobody pressed "Start now".
- **A draft says how bad it was at its worst,** and says of a component that has recovered that it works. It is withdrawn when
  none is left. The end is then the first pass after the failure, which a past incident needs.
- **Dismissing lasts until the checks are clear,** also over a silence of the monitor. Publishing after all, or opening the
  incident again, takes it back. Resolving counts as dismissing only while a check fails in that minute.
- **A new draft never begins before the incident ended that came before it.**
- **The monitor leaves a draft alone that a person has changed,** and so does not withdraw it.
- **The suggestion to resolve** goes only to incidents of components whose checks failed while the incident was open. That
  other checks pass says nothing about a problem they never saw.

### 6.6 Automatic, per component

One switch: "Publish without asking". A second one, off by default: "and email subscribers". Telling 10,000 people on a
machine's word should be a choice of its own.

- On confirmation the draft is published at once. On clear it is resolved with a plain text. The team is told of both.
- **A person who touches it owns it.** After any human update the automation only adds private notes.
- **A brake.** After three automatic incidents on a component in 24 hours, it goes back to drafts until midnight, and
  the team is told why.

**As built (task 1765, 2026-12-29).**

- **An automatic failure never joins a draft, and a draft never joins a published incident.** So a component that asks first
  is never on the page because of one that does not. Failures of automatic components that are found in the same minute and
  began within ten minutes are one incident; a later one is an incident of its own, since the monitor adds nothing to a
  public incident but its end (appendix 2 §I).
- **Before the catch-up** (part 1 §5.4) it is a draft, and the team hears why. After it, the draft is published by itself,
  unless a person has changed it, its components are no longer on automatic, or its checks do not fail in that minute.
- **A draft that waits already is not published** when somebody turns the switch on, nor at midnight after the brake.
- **"In 24 hours" is the day in the page's time zone,** which is what `automaticDay` and `automaticCount` keep. Opening the
  same incident again within 30 minutes does not count, and does not happen while the brake is on.
- **Turning the switch off** also stops the automatic end of an incident that is open: the team is asked to resolve it. The
  brake does not stop that end.
- **The end is the minute in which it is resolved,** as with a person's one press; the text says since when the checks pass.
- **An editor may turn the switch,** as everything else on the component's screen (§9.3).

## 7. Incidents

States are in [appendix 2](f50-status-page-design-appendix-2-v1.md) §I. Points that are choices:

- **Four public states,** as Statuspage: investigating, identified, monitoring, resolved. Any order is allowed, since
  real incidents go backwards. A resolved incident can be reopened.
- **Impact** follows Statuspage's documented rules, and can be overridden. While it is open, an incident has the impact of
  what it says now. Once it is over, or all its components work again, it has the worst it had, so that the history does not call an
  outage harmless; what Statuspage does then is UNCONFIRMED.
- **Backfill** never notifies, and may name components, which changes uptime for those hours.
- **Editing a past update** is allowed. The page marks it "edited"; the old text stays in the change log.
- **Deleting** asks for the incident's name, removes its files in the same pass (§5.1), and keeps the text in the change
  log. What the page showed still counts in uptime. Only a backfilled incident takes its hours back out (ruled 2026-12-29).
- **What the team was told is kept on the incident,** in `teamRemindersJson`: the repeats of a draft's alert, the
  reminders below, the one suggestion to resolve. So a restart repeats nothing.
- **Reminders to the team** about an open incident: after 3, 6, 12 and 24 hours, then **every 24 hours**. Statuspage
  stops after 24.
- **With Core: tell subscribers** is ticked by default and shows the number of people. It works without a component too:
  those who follow the whole page are told. Statuspage cannot do that.
- **With Core: templates** with a name, title, text, state and components, and a **postmortem**, one Markdown text on a
  resolved incident. Imported ones need both. Folders, ready-made texts, drafts of a postmortem and telling people
  about it are R2. As built (1804): readers see it only while the incident is resolved, and it can be taken back (appendix 2 §I).

## 8. Planned downtime

### 8.1 The flow

Home has two buttons: **Report a problem** and **Add downtime**. On a phone:

```text
+---------------------------------------+    +---------------------------------------+
| Add downtime                          |    | Database upgrade          Scheduled   |
| What are you doing?                   |    | Sun 10 Jan, 22:00 to 23:00            |
| [ Database upgrade                  ] |    | your time (London)                    |
| Which parts are affected?             |    | [ Start now ]  [ Change ]             |
| [x] Payments API    [ ] Dashboard     |    | [ Cancel this downtime ]              |
| [ ] Webhooks        [ ] Everything    |    +---------------------------------------+
| When?   Your time: London             |      While it runs:
| [10 Jan] [22:00]  for [1 hour      v] |      [ Finish now ]  [ +30 min ]  [ +1 h ]
| Ends 23:00. 22:00 UTC. 17:00 New York |
| > Message and other options           |      New York is the page's own zone. It is
| 412 people will be told now, 1 hour   |      shown only when it is not the viewer's.
| before, at the start and at the end.  |
| [        Schedule downtime          ] |
+---------------------------------------+
```

1. **Three things.** The date starts at the next full hour, the length at one hour. With one component it is ticked.
2. **The message writes itself:** "We are doing planned work on Payments API, which may be unavailable during this time."
   It can be changed under "Message and other options", with the switches of §8.2.
3. **One button.** The sentence above it says exactly what will happen, so no confirm step is needed.
4. **It checks for you.** A start in the past asks "Is it running now?". An overlap with other downtime on the same
   component is shown, not refused. A daylight-saving change inside the window shows both offsets.
   - **A time that does not exist** (the clock jumps from 01:00 to 02:00) moves forward by the jump, and the screen says
     so.
   - **A time that happens twice** takes the first one, and a choice "first or second 01:30" appears. In a command, an
     offset such as `+01:00` decides.
5. **It saves as you type,** in the browser, so a lost signal loses nothing.

By command: `stainlex status downtime add "Database upgrade" --component payments-api --start 2027-01-10T22:00 --for
1h`. A time without an offset is in the page's zone, and the command prints it in three zones before it answers.

### 8.2 What happens by itself

| Moment | Default | Can be switched off |
|---|---|---|
| Saved | On the page; subscribers told (Core) | the telling |
| 3 hours before | The team told | in settings |
| 1 hour before | Subscribers reminded | yes. R2 adds more times, such as 7 days and 1 day |
| Start | "In progress"; components "under maintenance"; subscribers told | each of the three |
| End | "Completed"; components released; subscribers told | each of the three |

- **It does not finish over a failing service.** If the component's checks still fail at the end time, the maintenance
  stays in progress and the team is asked: extend, or finish and report a problem. Statuspage, with no checks, would
  turn it green.
- **No two emails close together.** A reminder is skipped if people were told anything about this downtime in the last
  60 minutes. So downtime added 40 minutes ahead, or moved just before, sends one message and not two. A start or an end
  is always told.
- **The server was down at the start time.** On return the admin first catches up (§5.4). Then each missed step is
  recorded with its planned time. Notices more than 15 minutes late are not sent: "starts in one hour" after the start
  is worse than nothing.
- **As built (task 1754, 2026-12-29).** Only the state `failing` holds the end back. An end that waited for the checks has the
  time at which it came, and no other step does. A step more than 15 minutes late, and the end of downtime that nobody
  started, says on the page only that the planned time has passed. Downtime that somebody starts by hand after its planned
  end goes on until it is given a new end or finished. The team's reminders are not public, so they do not wait for the
  catch-up of §5.4. In each minute the monitor is read first, so that a server that was off ends nothing over old states.
- **Meanwhile the page is still right,** because it prints the window, and its script marks a window that has begun as
  "planned window now".

### 8.3 Cancelled, extended, repeated

- **Cancel** is a real state. Subscribers who were told are told. In the `/api/v2` files, whose tools know only four
  states, it appears as `completed` with a last update that says it was cancelled.
- **Extend and finish early** are one tap. Extending tells subscribers; the end-time steps move with it.
- **Repeat** (weekly, every two weeks, monthly) is R2. Only the next occurrence exists at any time, made when the last
  one ends, in the page's zone, so 22:00 stays 22:00 across daylight saving. It is a rule on one row, not a calendar
  engine.
- **Calendar file** (R2): `maintenance.ics` lists upcoming downtime, and a cancelled one as cancelled.

### 8.4 Uptime

- **Statuspage's formula:** major outage counts in full, partial outage at 30%, degraded and maintenance not at all. The
  numbers then stay comparable after a move.
- **From public statuses,** as Statuspage does, not from checks. Publishing a draft sets its start to the first failure,
  so the outage counts from when it began. A dismissed draft counts for nothing. The admin shows the checks' own figure
  beside the public one, so a page that is too kind to itself is visible to its owners.
- **Days are cut in the page's time zone.** Today counts as a whole day ([part 3 §13](f50-status-page-design-3-v1.md)). Days before a component's start date or without information are grey.
- **An outage that goes on is counted up to the last full quarter of an hour** (2026-12-31), since each new figure is a new edition of
  the page. 15 minutes are a hundredth of a per cent of 90 days, the smallest step a reader can see. The day has its colour at
  once and the figure is under 100% at once, and when the outage ends it is exact to the millisecond. Times, statuses and incidents never wait.
- **Imported days** are whole days only. The day of the import is worked out from the imported incidents, never stored
  as a total, because a stored day wins over what happens later that day and would hide it.
- **Corrections** (R2): an editor can set a day's downtime. The page marks that day as corrected. Statuspage shows no
  mark.

## 9. The admin and signing in

### 9.1 Screens

Twelve in Preview and Core, listed with their routes in appendix §D. Home answers three questions in this order: what is
wrong now, what is waiting for me (drafts, untold updates, stuck email), what is planned. The two buttons are always
there. What is left of the setup is a checklist on Home that goes away when done: one more owner, alerts, the monitor,
backups, a drill, and with Core a test email.

### 9.2 The four methods

| Method | Who gets in | How it is checked |
|---|---|---|
| **Google** | One Workspace domain | `openid-client`. The `hd` claim in the signed token must equal the domain. Google says to check the claim, not the request's `hd` parameter and not the email's domain; people are known by `sub` (GOOG) |
| **GitHub** | One organisation, or one team in it | Its own small adapter, since GitHub sign-in is OAuth and not OpenID Connect. Then one call for the membership, whose `state` must be `active`, not `pending` (GH-ORG, GH-TEAM). The app must be **owned by that organisation**: new organisations block outside OAuth apps by default (GH-REST) |
| **Microsoft** | One tenant | `openid-client` with the tenant's own issuer. `common` and `organizations` are refused at start. People are known by `tid` and `oid`; email is never used to decide anything (MS-ID) |
| **Okta, or any OpenID Connect provider** | Whoever the provider lets into the app | `openid-client`, by issuer address. Google's issuer and Microsoft's shared ones are refused here, because they let anyone in without the checks above |
| **Email link** | People an owner has added | §9.4 |

All of them use the code flow with PKCE, a one-time state row, and an exact redirect address built from `adminUrl`,
never from the request's `Host` header. Any mix can be on at once.

### 9.3 Who may do what

- **Three roles.** *Viewer*: sees everything but subscriber addresses. *Editor*: incidents, downtime, components,
  templates. *Owner*: also people, subscribers, keys, look, settings. R4 splits these further. An API key never does
  more than the role that its maker has now; with a lower role, the keys that can do more are ended, unless the owner
  takes the tick away.
- **A person who passes a method's rule but is not yet known comes in as a viewer.** A whole company domain should not
  be able to post to customers. Owners add on-call people by email before they are needed, with a role. The provider's
  setting `newMembers: editor` changes this, and suits a GitHub team or an Okta app that already means "on call".
- **An added person is matched once,** by an email the provider marks as verified, and only while that person has no
  sign-in method yet. After that only the provider's own id counts.
- **A second method is added by the person, signed in,** under "Ways to sign in". Someone who arrives by GitHub with an
  email we already know from Google is told exactly that. No second person is made, and nobody gets into an existing
  account through a weaker provider.
- **Microsoft does not vouch for its email claim.** So a person arriving that way is a new viewer with no email stored,
  unless they added Microsoft from inside. An owner raises them.
- **Sessions** last 7 days, not longer. A leaver loses access at the provider, and within a week here; an owner can end
  a session at once. Seven days is a trade: people must not have to sign in again at 3 a.m. when the provider may be
  down. NIST allows 30 days at its lowest level and 24 hours at the next (OW-SES), so **dangerous actions ask for a
  fresh sign-in** of the last hour: people, keys, subscriber export, deletion, settings.

### 9.4 The email link

The user chose it. NIST does not accept email as a second channel ([raw 16
§5.1](../../99-method/raw/16-status-page-market-research.md)), so it is held tightly: only for people already added;
valid 15 minutes, once; it works only in the browser that asked for it; opening it shows a button, since mail scanners
open links; the answer to "send me a link" is the same for any address. A browser in which the person has signed in has five links an hour
of its own (since 2027-01-01), by a cookie that only the page's key can make. Teams with a provider can leave it out. Passkeys come in R4.

### 9.5 The first owner, and getting in without the provider

**They are the same command.** On the host:

```sh
docker compose exec status stainlex status sign-in-link --email <your address>
```

It creates the person as an owner if there is no owner yet (or with `--role`, if there is), and prints a link that works
once, for 15 minutes. It uses only the database file: no provider, no email, no key. Whoever can run it already controls
the host.

- There is no "first visitor becomes admin", which is a race on a public address, and no default password.
- Each use is in the change log and is announced to every owner and the team's alert channel.
- Until the first owner exists, the admin port answers only with this instruction.

So a team uses the emergency door on its first day. Amazon's 2020 lesson was that a backup nobody knows is slow (raw 16
§3.1).

## 10. Subscribers

### 10.1 Joining and leaving

1. The page's form (address, whole page or components) posts to the **subscriber port**, on its own host name.
2. The answer is always "check your mail". It never tells whether an address is known.
3. The confirm link opens a page with a button. The press records the time, the text agreed to and the source.
4. Every email to subscribers carries `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC-8058). The address takes a
   POST with no cookie and no redirect. A GET shows a page with a button. Leaving **deletes the row** and keeps only a
   keyed hash in `suppression`, so that an old import cannot bring the person back. Signing up again removes the hash.
5. "Manage" sends a link to the address instead of trusting whoever typed it. Statuspage sends a code for the same
   reason.

Unconfirmed sign-ups are deleted after 7 days. If the subscriber port is down, the page still offers the feeds, and says
so.

**Against abuse** (someone signing up thousands of strangers): one confirmation per address in 10 minutes and three a
day; ten sign-ups per IP address an hour; a hidden field that people do not fill; and one limit for the whole page, 500
confirmations an hour and, since 2027-01-01, half of `perDay` in a day (50 without it), after which sign-up pauses and the team is told. Once
half of the day's are used, news goes before the links to confirm. No outside CAPTCHA, which would send every visitor's data to a third party.

### 10.2 The queue

- **Anything to tell people is one `notice` row,** written in the same batch as its cause. A notice is about an
  incident, a component or one subscriber. So the confirmation email uses the same queue today, and webhooks about a
  component change (R2) need no rebuild.
- **The page goes first, but email does not wait for it for long:** when the pass has finished, or **after two minutes,
  whichever is sooner**. In a store outage the email may be the only thing that still reaches people, and it holds the
  full text. Notices the clock or the monitor started wait for the catch-up instead (§5.4).
- One SQL statement then makes one `delivery` row per matching person: 10,000 in under 30 ms (Node 24, 2026-12-28).
- **The sender** claims each message right before it goes out, by one `UPDATE` whose row count decides (task 1790). It uses 5
  kept-open connections at `perSecond` (default 10). One message per person, never a shared "To". What waited
  at the start is held until the first pass has compared the page, but for a person's own links.
- **One newest update wins.** If a second update is saved while the first is still going out, people not yet reached by
  the first get only the second, whose text has the earlier ones below it. So a fast-moving incident with 10,000 people
  does not turn into 40,000 emails that arrive out of order.
- **After a crash** a row whose lease has run out is sent again. At most the 5 messages in flight can arrive twice; they
  keep the same `Message-ID`, which some mail systems use to hide the copy. The alternative is to lose up to five.
- **When it fails:**

| Failure | What happens |
|---|---|
| The provider refuses our login, or cannot be reached | The **whole queue** pauses and tries again after 1, 2, 5, then every 10 minutes. Nobody's row loses an attempt. The team is told at once |
| "Slow down" or a daily limit | The same, and the alert names the provider's words. No answer to a whole message does the same; that one may have arrived, so it is not sent again and counts as `uncertain` |
| A temporary failure for one address | Again after 1, 5, 15 and 60 minutes |
| A permanent failure for one address | Quarantined, kept 90 days, shown to owners, can be put back |
| Still unsent after 4 hours | Dropped and counted, as `expired`. The newest text of an open incident is worth sending late; a four-hour-old one is not |

- **One-click leaving only works if the provider signs both headers.** Mail programs ignore them unless the DKIM
  signature covers `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC-8058 §4), and only the received message shows
  that. So the test email asks its reader to paste the message's headers back. The screen checks that DKIM passed and
  that its `h=` list names both. **Sending to subscribers stays off until that test has passed once.**
- **Before the first incident,** `doctor` and Settings compare the number of subscribers with `perDay`, which the team
  copies from its provider. A new Amazon SES account sends 200 a day (raw 16 §6.2). Finding that out during an outage is
  the most likely way for this feature to fail.
- **Bounces.** Many providers accept first and report the bounce later. The core sees only refusals during the SMTP
  conversation. SES keeps its own list of dead addresses and stops sending to them (SES-SUP), so nothing breaks; R2
  reads such reports and shows them.

### 10.3 Who is told what

| | Told |
|---|---|
| Whole-page subscriber | Every update with "tell subscribers" on |
| Component subscriber | The same, if the incident touches one of theirs |
| Component subscriber, when an incident **spreads** to theirs | The newest update, once; also when a component joins planned downtime without a message |
| Nobody, by email | Status changes without an incident, backfills, and downtime moved without a message. Webhook, Slack and Teams subscribers hear of the first from R2 |

**As built (task 1789).** An incident's components are those it had with that update, and those that leave with it. Of updates that
wait together only the newest by its time on the page goes out, and none from before the end of an incident that is over. What the clock or the
monitor started waits for the catch-up and the page. Nothing goes while a restored page waits for its owner, or while the page is ahead of this
database. Switching the telling off takes a notice back while nobody was told, and an earlier one that had made way for it goes out.

Next: [part 3](f50-status-page-design-3-v1.md).
