---
title: Move from Instatus
description: "Move your status page from Instatus to stainlex: make a key, see what comes over and what stays, import components, uptime, incidents and subscribers, compare, switch the domain, and import again."
order: 8
group: Quickstarts
---

# Move from Instatus

You set up a new page beside the old one, import into it, compare the two, and point your domain at the new one. The import only reads at Instatus. The old page stays as it is until you close it.

- **Your readers** keep the domain and the addresses of the feeds. A link to an incident at your own domain still leads to it.
- **Your subscribers by email** keep what they chose. The import tells nobody about old incidents. You decide whether people are asked to confirm first.
- **You can go back** at any time before you close Instatus: point the domain at the old page again.

**Read this first:** AI agents wrote the status page, automated tests check it, and no outside person has reviewed its security yet. The import puts the addresses of your subscribers on your server. [What to do until then](../guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet), and [what is kept of whom](../guides/status-page-privacy.md).

**What was tried.** On 2027-01-01 we imported a real trial page of Instatus, on the screen and with the command, and then once more over the first import. Nobody was sent anything. Its list of subscribers had one person, who never confirmed, so nobody came over. How a confirmed subscriber comes over is tested only against a copy of Instatus's answers. Nobody has moved a page with real subscribers with it yet. What is marked UNCONFIRMED below was not seen.

## Can you move now?

| You use at Instatus | Move now? |
|---|---|
| A public page with components, uptime, incidents, maintenances, templates and email subscribers | Yes |
| Several pages | Yes. Each becomes a page with an admin of its own, and a [status hub](../guides/status-page-hub.md) can list them all |
| Subscribers by text message or webhook | They come over and get nothing. That is planned, and not there yet |
| Subscribers in Slack, Discord, Google Chat or Microsoft Teams | Nothing goes there yet. Those people must subscribe again. They can follow the RSS feed now |
| Metrics, monitors, on-call | Without these. Metrics are planned. For checks there is the [stainlex monitor](monitor.md) |
| A page in several languages | In one language. The translations stay behind |
| A private page | No. Everybody can read a page here, so the import refuses a private one |

## What comes over, and what stays

**Only what your public page shows comes over.** Instatus gives a key more than readers see, and nothing of that may become public by the move. So the import also reads your public page, without the key, and compares.

| Stays at Instatus | What the report says |
|---|---|
| Private incidents, with their outages | Only how many there are |
| Components and groups that your page does not show, with their uptime | Their names |
| Postmortems whose text is not on your public page, such as drafts | The names of the incidents. Copy the text if you want it |
| Maintenances that your public page does not show, those that were called off, and those that could not be read there | Their names |
| General notices | Their names. Open an incident if readers still have to know |
| Text inside an update that your page hides, such as a comment in the HTML | Nothing. The rest of the update comes over |
| Your own CSS and HTML, and translations | Which there are. Write CSS and HTML anew under **Look and settings** |
| Time zone, headline, description and search setting | Instatus does not give them. Set them here |
| Your team, sign-in, integrations and analytics | They are not read |

**Percentages of your own stay too.** If an incident at Instatus gave a component a percentage, such as 40%, the state of the component counts here instead. The uptime of those days can differ a little. The report names the incidents.

**A cache can be late.** Instatus lets its public list of components be kept for up to three minutes. If you hide a component there, wait five minutes before you import. A component that recovered within those minutes can come over as down: its next change, or the next import, corrects that.

**What came over before is not taken back.** If you hide something at Instatus after an import, it stays here, and readers see it. The report names such incidents, components, postmortems and maintenances, an incident by its name here. Delete here what nobody should see.

## Before you start

- **Ask your email provider first.** Your domain needs three records in the DNS, and your account needs a daily limit above the number of your subscribers. This can take days. [Status updates by email](../guides/status-page-email.md) has the steps.
- **Look at your page in a private window.** Everybody must be able to read it while the import runs. Without the public list of components the import stops.
- **Do not close Instatus yet.** You import again on the day of the switch, and once more after it.

### Make the key

In Instatus, open **Developer**, then **New key**. [Instatus has the details](https://instatus.com/help/api). Choose:

1. **The role Member.** It may read your subscribers, also when it can only view. A key with the role Editor may not.
2. **Can only view.** The import changes nothing at Instatus.
3. **Only this one page.**
4. **An end** about two weeks after the switch. On the plan Starter a key lasts 90 days at most.

Copy the key: Instatus shows it once. Stainlex uses it in memory while it reads, and never stores it: it is in no file, no database and no log. Delete it at Instatus when you are done.

**To see whether the key may read your subscribers,** do step 2 below. The import asks for them first. If the key may not, the screen and the report say **Your subscribers stay at Instatus**, and never "0 subscribers". Everything else can come over without them, and nobody who is here is taken out. Make another key and read again. On the plan Business you can also give a key a role of your own.

## 1. Set up the new page

Follow [Put it online](status-page.md#put-it-online) in the quickstart, with a test name for the page, such as `status-new.example.com`. Stop when you have opened the sign-in link. The first screen asks for a name and components. Press **Import it from Instatus** there instead.

You can also use a page that you have already. Then open **Import** in the menu of the admin, and choose **Instatus**. Only an owner sees it.

## 2. See what would come over

Paste the key into **API key of Instatus**, and press **Read my page**. If the key opens several pages, choose one within ten minutes: after that, or when you sign out, the key is dropped.

The same from the terminal, on the server, in the folder of your `compose.yml`:

```sh
$ export INSTATUS_API_KEY=the-key-you-copied
```

In PowerShell:

```powershell
$env:INSTATUS_API_KEY = "the-key-you-copied"
```

Then, in either of them:

```sh
$ docker compose exec -e INSTATUS_API_KEY status stainlex status import instatus --dry-run
```

If the key opens several pages, the command lists them, and you add `--page` with the id of one.

You get one report with three parts, on the screen and in the terminal: what comes over, what waits for a later release, and what stays at Instatus. Nothing has changed yet.

### How long the reading takes

For most of what the import reads, Instatus takes 100 requests in 5 minutes. So the import asks about once in three seconds. For subscribers it takes only 45: that is what we saw on a trial page. Then the import waits until it may ask again. One request gives up to 100 incidents, outages or subscribers. But each past maintenance and each incident with a postmortem takes a request of its own, to your public page.

| An example | Requests | Time |
|---|---|---|
| 300 past maintenances | 303 | about 17 minutes |
| 10 postmortems | 10 | half a minute |
| 25,000 subscribers | 251 | about 27 minutes |

**Once your domain leads to the new page,** maintenances and postmortems take twice as long: the import asks at your domain first, and then at `<your name>.instatus.com`. When somebody of an earlier import is missing in the list of subscribers, that list is read twice.

You can close the window: the reading goes on without it. If it stops, give the key again, and it goes on from there. What is older than an hour is read again.

**If Instatus gives a list without an end,** the import notices. Without templates, notices, metrics or subscribers it goes on, and the report says so. For any other list it stops. Start it again in an hour.

### The one question

At Instatus a team can add people without asking them. Instatus calls them confirmed all the same, and does not say who was added that way, or when. So nobody can pick out the people who may never have agreed, and **the question is about every confirmed subscriber by email who is not here yet:**

- **Keep them,** if they signed up on your page themselves.
- **Ask them first,** if your team added them. Each gets one email to confirm, and nothing else before they say yes. The emails go out as soon as your [test email](../guides/status-page-email.md#4-send-the-test-email-first) has passed, also if that is before the switch. Whoever does not answer in seven days is forgotten, and no later import asks them again.

In the terminal, answer with `--old-subscribers keep` or `--old-subscribers ask`.

### Who had left before

**Nobody can tell who had left before your first import.** Instatus has no list of them: they are only missing. So they do not come over, and stainlex does not know that they left. Do not add an older list of subscribers here: people who said no may be in it.

## 3. Import

Press **Import**, or run the command without `--dry-run` and with your answer:

```sh
$ docker compose exec -e INSTATUS_API_KEY status stainlex status import instatus --old-subscribers ask
```

- **Nobody is told:** no status update about old incidents, and none about planned downtime that came over. For downtime to come, switch its emails on yourself.
- **The page is published once your incidents are here,** so that it does not look well during an outage.
- **If it stops in the middle,** nothing is lost. Press **Go on** on the screen, or run the command again. Do not wait long: after ten minutes, or twenty while the import is at work again, the page is published as it is, and incidents may be missing. The admin's first screen says so.
- **If you stopped an import of another page,** before this one or while this one was stopped, the result names what that one left here. Delete it if it does not belong on this page.

**Then set the time zone** under **Look and settings**. Instatus does not give it, and a new page begins in UTC. Import again after that: the uptime of each day is worked out anew.

What becomes of your subscribers:

| At Instatus | Here |
|---|---|
| Confirmed | By your answer: they get status updates for what they chose, or are asked first |
| Not confirmed, or not approved | Not read, and the report says so. They get nothing, and can sign up on your new page |
| Left | Not known on the first import. For later ones see [below](#who-is-taken-out-later) |
| By text message or webhook | Kept, and nothing is sent until that is there |

## 4. Compare the two pages

Open both, and compare the components, the open incidents, the last month and the uptime. The import works the uptime of the last 90 days out from the outages at Instatus. Instatus counts in whole minutes, and stainlex in seconds, so a figure over a few days can differ a little.

Then change what you like. A later import never touches what you changed.

**Until you switch, write incidents at Instatus only.** Whoever has come over gets emails from here as soon as your test email has passed and somebody posts here. So send that email on the day you switch. If you did it before, switch **Tell subscribers** off when you try something out.

## 5. Connect the rest

1. [Let your team sign in](../guides/status-page-sign-in.md), and add a second owner.
2. [Set up emails](../guides/status-page-email.md), but send the test email on the day you switch.
3. [Set up backups](../guides/status-page-care.md#set-up-backups). They keep a restored backup from writing to people who have left.
4. [Get alerts for the team](../guides/status-page-hosting.md#hear-of-trouble-yourself), and [connect your monitor](../guides/status-page-monitor.md).
5. Change your scripts to [the API](../guides/status-page-api.md). It has other shapes than that of Instatus.
6. [Rehearse an outage](../guides/status-page-outage.md) once.
7. Run [`status doctor`](../commands/status-doctor.md), and do what it says.

## 6. Switch

**The day before,** set the lifetime (TTL) of the DNS record of your domain to five minutes. If your CDN needs a certificate for the name, get it now.

**On the day:**

1. **Import once more,** on the screen or with the same command. Do it before you change the DNS: it is faster then. It adds what is new at Instatus, refreshes what you have not changed here, and takes out who has left there since the last import. If new people signed up there, the question comes again, for them alone.

   ```sh
   $ docker compose exec -e INSTATUS_API_KEY status stainlex status import instatus --old-subscribers ask
   ```

2. Write the real address into `publicUrl` of `status.yml`, and into `monitors/status-page.monitor.yml`. If the page is in a folder on the server, write it into `compose.yml` too. Then start the containers again:

   ```sh
   $ docker compose up -d --force-recreate
   ```

3. Point your domain at the new page, as you did with the test name: [Host your status page](../guides/status-page-hosting.md#choose-a-store) has the steps for each store. Take the old record, which points at Instatus, out of the DNS.
4. Open the page at the real address, and an old link to an incident. Run [`status doctor`](../commands/status-doctor.md).
5. [Send the test email](../guides/status-page-email.md#4-send-the-test-email-first). From then on your subscribers get what you publish here.
6. For planned downtime to come, switch the emails on here and off at Instatus. Otherwise people hear from the wrong page, or from both.

From now on, write incidents here only.

**To go back,** point the domain at Instatus again. Whatever you wrote here since then you have to write there too.

### The old addresses

| Old address | After the switch |
|---|---|
| `/<id>`, `/incident/<id>` and `/maintenance/<id>` at your own domain | They lead to the incident here. That needs JavaScript in the browser, and a store or CDN that answers with `404.html` for an unknown address |
| `/history.rss` and `/history.atom` | The same address. A reader can show old entries once more |
| `/history/1`, `/summary.json`, `/v2/summary.json`, `/v3/summary.json` and `/components.json` | They are gone. Give your tools `/api/v2/summary.json`, which has another shape |
| Everything at `<your name>.instatus.com` | It belongs to Instatus. Leave the old page up with a last notice that says where the new one is |

## Who is taken out later

An import after the first one compares the list at Instatus with the people whom earlier imports brought from that page.

- **An address that is missing there is taken out here.** Before that the list is read a second time. Only a code made from the address stays, so that nobody writes to it again.
- **Not taken out:** whoever confirmed or chose something here themselves, and whoever came from a CSV file, from Statuspage or by your own form.
- **Whoever changed their address at Instatus** counts as two: the old address is taken out, and the new one is a new arrival, about whom you are asked the one question.

**Any doubt keeps everybody.** Nobody is taken out, and the report says why, when:

- the key may not read the list, Instatus fails again and again when it is asked for it, or the list has no end or a form that this release does not know;
- the list is empty, was not read twice to its end, or its order changed while it was read;
- the people here came from another page at Instatus;
- more than three people are missing, and they are more than a quarter of those who came from there.

Then look at the subscribers at Instatus. Import again, or delete whoever really left under **Subscribers** in the admin.

## 7. Close Instatus after two weeks

People may still leave by a link in an old email from Instatus. So after two weeks:

1. Import once more. If the import says that it cannot read your public page, look whether `<your name>.instatus.com` still shows the old one. Your own domain leads to the new page by now, which the import notices, and then it reads there. How Instatus answers there after a switch is UNCONFIRMED.

   ```sh
   $ docker compose exec -e INSTATUS_API_KEY status stainlex status import instatus --old-subscribers ask
   ```

2. Look for tools that still read `<your name>.instatus.com`, and give them your own address.
3. Delete the API key at Instatus, and close the page there.

## What you have to do yourself

- **Your privacy notice.** Name your new email provider and your host, and say how long backups are kept. [Privacy](../guides/status-page-privacy.md) helps you with it.
- **Tell the people in Slack, Discord, Google Chat and Teams** where the new page is.
- **Whether an old list may be used at all** depends on how people agreed. This page is not legal advice.

## Next steps

- [What to type when something is down](../guides/status-page-outage.md)
- [Look after your status page](../guides/status-page-care.md)
- [`stainlex status import instatus`](../commands/status-import-instatus.md) has every option
