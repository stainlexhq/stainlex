---
title: Moving from Atlassian Statuspage
status: built 2026-12-31 for release 0.6, but for the rows of later releases; the steps for users are in docs/cli/quickstarts/migrate-from-statuspage.md
sources:
  - ../99-method/raw/15-statuspage-atlassian-research.md
  - https://developer.statuspage.io/ (retrieved 2026-12-28)
  - https://gdpr-info.eu/art-28-gdpr/ (retrieved 2026-12-28)
  - https://gdpr-info.eu/art-7-gdpr/ (retrieved 2026-12-28)
---

# Moving from Atlassian Statuspage

*Note, 2026-12-31 (task 1811): the steps for users are now in [the migration guide](../../docs/cli/quickstarts/migrate-from-statuspage.md),
and where the two differ, the guide is right. What was built differs from this page in these places:*

- *Sending has no switch of its own. It is on from the moment a test email has passed, also before step 7. So until the switch a team
  writes at Statuspage only.*
- *People who are to be asked again get that email as soon as the test email has passed, also before the switch.*
- *A plain CSV may also have `whole_page`, and an owner stands for a whole list with a day too (`--confirmed-at`).*
- *Before the old page is closed, the whole import is run again; there is no import of the unsubscribed list alone.*
- *Uptime for 90 past days of a component is one question, and more only where there was downtime. The 75 minutes below are too many.*

This page is the planned move from Atlassian Statuspage to the **stainlex status page**
([F50](../02-spec/f50-status-page.md)), a self-hosted page in stainlex, an open-source SDK generator with an API
monitor. It is written for the team that moves. How the import works inside is in the [design
§13](../07-implementation/phase-4/f50-status-page-design-3-v1.md); which features exist in which release is in the
[coverage table](../07-implementation/phase-4/f50-status-page-coverage-v1.md).

**In short:** set up the new page beside the old one, import, look, change one DNS record, close the old one two weeks
later. Readers keep the same address, tools keep the same JSON, email subscribers keep their choices and are not asked
again.

## Is it time yet?

| You use | Move with |
|---|---|
| A public page with email subscribers, feeds and the JSON | Core. (Preview runs a page, but has no import and no email) |
| The embed on your own site, template folders, corrected uptime days | R2; or move with Core and drop the embed until then |
| SMS, webhook, Slack or Teams subscribers | R2 |
| Metrics, PagerDuty or Opsgenie rules, third-party components, posts to X | R3 |
| Several pages, finer roles, custom CSS, HTML or JavaScript, translation | R4 |
| A private or audience-specific page | R5 |

`stainlex status import statuspage --dry-run` answers this for your page. It reads everything, writes nothing, and lists
what would wait for a later release.

## Before you start

- **Start early with your mail provider.** Add your sending domain (SPF, DKIM, DMARC) and ask for a daily limit above
  twice your number of subscribers. A new Amazon SES account may send 200 messages a day until it is approved ([raw 16
  §6.2](../99-method/raw/16-status-page-market-research.md)). This is the slowest step of the whole move.
- **An account owner makes a Statuspage API key.** It has full access and can be set to end soon ([raw 15
  §10](../99-method/raw/15-statuspage-atlassian-research.md)). Delete it when you are done.
- **Do not cancel Statuspage yet.** A cancelled page can go inactive at once, and whether its API still answers is
  UNCONFIRMED.
- **Choose the host.** Not the provider your product runs on. A domain of its own is safer still, since it survives a
  DNS fault of the main one, but in a move it is usually worth more to keep the address people know.

## The steps

Numbers in brackets are people's time, not waiting time.

1. **Start the new page** (15 minutes) with the [five steps](../07-implementation/phase-4/f50-status-page-design-v1.md)
   of the setup, at a test address. On the last screen choose "Import from Statuspage" in place of typing components.
2. **Look at the import** (5 minutes). Give the page id and the key. The same by command, on the server:

   ```sh
   export STATUSPAGE_API_KEY=…
   docker compose exec -e STATUSPAGE_API_KEY="$STATUSPAGE_API_KEY" status stainlex status import statuspage --page y2j98763l56x --dry-run
   ```

   The preview shows counts, what cannot be carried, and the choices in the next section. Their limit is 60 calls a
   minute: 25,000 subscribers take about four minutes, and day-by-day uptime takes one call per component per day, so 50
   components for 90 days take 75 minutes. You can close the window.
3. **Import** (1 minute). Press Apply, or run it without `--dry-run`. Nothing is sent to anyone. Subscribers are loaded
   but sending stays off until step 7. You can go on editing here: a later import refreshes only what you have not
   touched, and names what it left alone.
4. **Check the page** (10 minutes) at a test address of the new store. Compare components, the open incidents, the last
   month and the uptime figures. Uptime totals come over for whole past days; today is worked out from today's
   incidents. Differences are listed by the import itself.
5. **Connect the rest** (20 minutes): how your team signs in, Slack, your mail provider, the monitor's checks on each
   component, and any script that calls Statuspage's API (below). Send yourself the test email and paste its headers
   back: it checks that one-click unsubscribing will work, and sending cannot be turned on without it.
6. **Rehearse** (5 minutes): schedule a test downtime for yourself, publish and cancel it with "tell subscribers" off,
   and run one command with `--without-admin --drill`.
7. **Switch** (5 minutes). A day before, lower the DNS record's life to five minutes. Then import once more (it adds
   what is new, and refreshes what you have not changed here), turn off notifications in Statuspage, turn sending on in
   the new admin, and point the record at the new page.
8. **Wait two weeks.** Post in one place only: the new one. The old page still answers old links to its `statuspage.io`
   address and old unsubscribe links. Before closing it, import the unsubscribed list again, so nobody who left through
   an old email is written to.
9. **Close Statuspage** and delete the key.

**Going back** before step 9 is one DNS change, plus typing in what was posted since.

## What is carried

| From Statuspage | Carried | Notes |
|---|---|---|
| Page name, headline, description, links, time zone, twelve colours, logo and favicon, mail footer | yes, but for eleven colours and the footer | Images are fetched once and stored; the cover image has no place here. The link colour becomes the one colour of the page. The footer comes with R2 |
| Components and groups: names, order, dates, switches | yes | Ids are kept |
| Automation address of a component | no | Reported; R3 has a new one |
| Third-party components | as ordinary components | Their link cannot be read; R3 makes a new one |
| Incidents, updates, impact, metadata, postmortems | yes, all but unpublished drafts of postmortems | Ids are kept, so `/incidents/<id>` on your own domain still opens. HTML tags become Markdown |
| Maintenance and its switches | yes, but for those that send messages | Future ones run in the new page. Their messages to subscribers are off until you switch them on |
| Who wrote each update | no | Not in their API |
| Uptime | yes, as totals per day | Which days were corrected by hand is not known |
| Status changes made without an incident | only as those totals | |
| Templates | yes | Group names are not in their API. Folders come in R2; until then the list is flat |
| Email subscribers and their components | yes | Next section |
| SMS, webhook, Slack, Teams subscribers | SMS and webhook are kept waiting until R2 | Slack must subscribe again: only a masked channel name can be read. Teams: UNCONFIRMED whether the address can be read |
| Team members | no | Add your on-call people by email, once, or let them sign in and raise their role |
| Custom CSS and HTML, SAML and DNS settings, integration rules | no | Not in their API. Copy CSS and HTML into the settings by hand |
| Metric definitions; metric points | definitions in R3; **points never** | Their API cannot read points |
| Audience users and groups | in R5 | Passwords are not used any more |
| Activity log, page analytics | no | They have no export |
| Short links (`stspg.io`) | no | They belong to Atlassian and stop with your page |

## Subscribers: moving them without asking again

This is information, not legal advice. Under the GDPR the reasoning is:

- **Your company decides why and how these addresses are used. Atlassian only handled them for you.** When that service
  ends, it must return or delete the data, as you choose ([Article 28(3)(g)](https://gdpr-info.eu/art-28-gdpr/)). Taking
  the list back is that return.
- **The consent was given to you, for this purpose.** Same sender, same page, same kind of message: nothing the person
  agreed to has changed, so the change of tool does not by itself need a new yes. This is our reading.
- **You must be able to show the consent** ([Article 7(1)](https://gdpr-info.eu/art-7-gdpr/)). Statuspage gives only a
  created date and a state. The import stores both, with the words "confirmed in Atlassian Statuspage". Keep their
  export file somewhere private as well.

So the import does this:

| State in Statuspage | In the new page | Why |
|---|---|---|
| Active | Active, not asked again | Confirmed for you |
| Unconfirmed | **Not imported** | They never said yes |
| Quarantined | Quarantined | Writing to dead addresses harms your sender's name |
| Unsubscribed | Only a keyed hash, to keep them out | They said no |
| **Active, created before 2024-02-29** | You choose: keep, or ask to confirm | Until that date a paid page could add people without a confirmation ([staff post](https://community.atlassian.com/forums/discussion/2624654/change-to-skip-confirmation-notification-option-in-statuspage)). Their API does not say who was. The preview shows how many there are. Recommended: keep them if they signed up on the page; ask if your staff added them |

**A list from somewhere else,** as a CSV with `email`, `components`, `confirmed_at` and `consent_source`: rows with a
date and a source come in as active; the others are asked once to confirm. For a list you can vouch for as a whole, such
as your own staff, an owner writes one sentence saying how these people agreed, and it is kept as the proof.

What you still do yourself:

- Name your new mail provider in the privacy notice, and have its data agreement in place.
- Every message says why the person gets it and has a one-click way out. That is built in, and cannot be turned off.
- **Do not ask everyone to confirm "to be safe".** Most people do not answer such a mail, and would then miss the next
  outage notice. Ask only where you doubt the first yes.
- **SMS is stricter.** Sender registration belongs to the sender and does not move with the list ([raw 16
  §6.3](../99-method/raw/16-status-page-market-research.md)). Imported numbers stay asleep until R2 and until your own
  sender is registered.
- Outside the EU and UK other laws apply. If in doubt, choose "ask to confirm" for that part of the list.

## Tools and scripts

| Today | After |
|---|---|
| `https://<your domain>/api/v2/*.json`, `/history.rss`, `/history.atom` | The same address and shape. Nothing to do |
| The same on `<name>.statuspage.io` | Change to your domain before step 9 |
| `https://api.statuspage.io/v1`, with an API key | Your admin's address, `/v1`, and a new key in the same header. It has components, groups, incidents, updates, maintenances and subscribers; templates, postmortems, uptime and page settings follow in R2 |
| `cdn.statuspage.io` scripts: the embed, or their JavaScript library | R2: one new script line, `embed.js` from your page. Until then take the old line out, or read `summary.json` yourself |
| Outside services that watch your page | They read `/api/v2`. If they know you by your `statuspage.io` name, tell them the new address |
| PagerDuty or Opsgenie rules | Copy by hand before you leave; there is no export. They return in R3 |

## What to tell people

Subscribers: nothing is needed. If you wish, one line under the next real message: "We have moved our status page. Your
choices are the same." Do not send a separate mail to the whole list from a brand-new sending domain on its first day;
mail providers distrust that.

## Checklist

- [ ] Mail limit approved, test email passed, `status doctor` clean
- [ ] Preview read, the choice about old subscribers made
- [ ] Page compared, uptime looked at
- [ ] Two owners can sign in, on-call people added
- [ ] Drill done, store key kept where it does not need your company sign-in
- [ ] Statuspage notifications off, sending on, DNS changed
- [ ] Two weeks later: last import of unsubscribed people, old page closed, key deleted
