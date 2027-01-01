---
title: Move from Atlassian Statuspage
description: "Move your status page from Atlassian Statuspage to stainlex: read the account, import components, uptime, incidents and subscribers, compare, switch the domain, and keep the old page for two weeks."
order: 7
group: Quickstarts
---

# Move from Atlassian Statuspage

You set up a new page beside the old one, import into it, compare the two, and point your domain at the new one. The old page stays as it is for two more weeks.

- **Your readers** keep the address, the feeds and the JSON files. A link to an incident at your own domain still opens.
- **Your subscribers** keep what they chose. The import sends nobody anything.
- **You can go back** at any time before you close Statuspage: point the domain at the old page again.

**Read this first:** AI agents wrote the status page, automated tests check it, and no outside person has reviewed its security yet. The import puts the addresses of your subscribers on your server. [What to do until then](../guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet), and [what is kept of whom](../guides/status-page-privacy.md).

**What was run for real.** The commands on this page run in a test, against a copy of the answers that a trial page of Statuspage gave on 2026-12-30. Nobody has moved a page with real subscribers with them yet.

## Can you move now?

| You use at Statuspage | Move now? |
|---|---|
| A public page with components, uptime, incidents, planned maintenance, templates and email subscribers | Yes |
| Several pages | Yes. Each becomes a page with an admin of its own, and a [status hub](../guides/status-page-hub.md) can list them all |
| Subscribers by text message or webhook | They come over and get nothing. That is planned, and not there yet |
| Subscribers in Slack or Microsoft Teams | Nothing goes to Slack or Teams yet. That is planned. Statuspage does not give the addresses of Slack, so those people must subscribe again. They can follow the RSS feed now |
| Charts of metrics, posts to X, PagerDuty or Opsgenie, components that follow another company | Without these. They are planned, and not there yet |
| The banner of Statuspage on your own website | Without it. Take its line out of your website, or read `summary.json` yourself |
| A private page, or a page on which each reader sees other parts | No. Everybody can read a page here, so the import refuses a private one |

The first step of the import says the same for your own account, and changes nothing.

## Before you start

- **Ask your email provider first.** Your domain needs three records in the DNS, and your account needs a daily limit above the number of your subscribers. This can take days. [Status updates by email](../guides/status-page-email.md) has the steps.
- **Make an API key at Statuspage.** Only an owner of the account can. In Statuspage, press your avatar at the bottom left, then **API info**, then **Create key**. Copy it: Statuspage shows it once. It can end after 1 to 365 days, so let it live until two weeks after the switch. [Atlassian's page](https://support.atlassian.com/statuspage/docs/create-and-manage-api-keys/) has the details.
- **Do not cancel Statuspage yet.** Atlassian says that a page can [become inactive at once](https://support.atlassian.com/statuspage/docs/cancel-your-subscription/).

**The key opens your whole Statuspage account.** Stainlex uses it in memory while it reads, and never stores it: it is in no file, no database and no log. Delete it at Statuspage when you are done.

## 1. Set up the new page

Follow [Put it online](status-page.md#put-it-online) in the quickstart, with a test name for the page, such as `status-new.example.com`. Stop when you have opened the sign-in link. The first screen asks for a name and components. Press **Import it from Statuspage** there instead.

You can also use a page that you have already. Then open **Import** in the menu of the admin. Only an owner sees it.

## 2. See what would come over

Paste the key into **API key of Statuspage**, and press **Read my page**. If your account has several pages, choose one within ten minutes: after that, or when you sign out, the key is dropped.

The reading takes a while, because Statuspage takes about one question a second. One question gives up to 100 subscribers or incidents, and a component's uptime takes at least one question. You can close the window: the reading goes on without it. If it stops, give the key again, and it goes on from there. What is older than an hour is read again.

The same from the terminal, on the server, in the folder of your `compose.yml`:

```sh
$ export STATUSPAGE_API_KEY=the-key-you-copied
```

In PowerShell:

```powershell
$env:STATUSPAGE_API_KEY = "the-key-you-copied"
```

Then, in either of them:

```sh
$ docker compose exec -e STATUSPAGE_API_KEY status stainlex status import statuspage --dry-run
```

If the account has several pages, the command lists them, and you add `--page` with the id of one.

You get one report with three parts, on the screen and in the terminal:

- **What comes over:** settings, logo, components and groups, the uptime of each past day, incidents with all updates, planned maintenance, postmortems, templates, and subscribers with the components they chose.
- **What waits for a later release,** such as subscribers by text message.
- **What stays at Statuspage,** such as your team, metrics, the activity log, custom CSS, and short links (`stspg.io`).

Nothing has changed yet.

### The one question

Before 29 February 2024 a team could add people without asking them, and Statuspage does not say who was added that way. If you have subscribers from before that day, the report asks what to do with them:

- **Keep them,** if they signed up on your page themselves.
- **Ask them first,** if your team added them. Each gets one email to confirm, and nothing else before they say yes. The emails go out as soon as your [test email](../guides/status-page-email.md#4-send-the-test-email-first) has passed, also if that is before the switch.

In the terminal, answer with `--old-subscribers keep` or `--old-subscribers ask`.

## 3. Import

Press **Import**, or run the command without `--dry-run`:

```sh
$ docker compose exec -e STATUSPAGE_API_KEY status stainlex status import statuspage
```

- **Nobody is told:** no status update about old incidents, and none about planned downtime that came over. For downtime to come, switch its emails on yourself.
- **The page is published once your incidents are here,** so that it does not look well during an outage. The first publishing writes a file for each incident. With years of history that can take some minutes.
- **If it stops in the middle,** nothing is lost. Press **Go on** on the screen, or run the command again. A server that starts again goes on by itself. Do not wait long: after ten minutes, or twenty while the import is at work again, the page is published as it is, and incidents may be missing. The admin's first screen says so.

At the end the report says what came over, and names what to look at, such as an image that could not be fetched. After a later import it says only what is new and what was refreshed.

What becomes of your subscribers:

| At Statuspage | Here |
|---|---|
| Active | They get status updates as before, for what they chose |
| Never confirmed | Not read. They never said yes |
| Address refuses email | Set aside here too, and nothing is sent there |
| Left | Only a code made from the address, so that nobody writes to them again |
| By text message or webhook | Kept, and nothing is sent until that is there |

## 4. Compare the two pages

Open both, and compare the components, the open incidents, the last month and the uptime. Uptime comes over as one total for each past day. Today is worked out here from the incidents of today.

Then change what you like. A later import never touches what you changed.

**Until you switch, write incidents at Statuspage only.** Whoever has come over gets emails from here as soon as your test email has passed and somebody posts here. So send that email on the day you switch. If you did it before, switch **Tell subscribers** off when you try something out.

## 5. Connect the rest

1. [Let your team sign in](../guides/status-page-sign-in.md), and add a second owner.
2. [Set up emails](../guides/status-page-email.md), but send the test email on the day you switch: once it has passed, your subscribers get what is published here.
3. [Set up backups](../guides/status-page-care.md#set-up-backups). They keep a restored backup from writing to people who have left.
4. [Get alerts for the team](../guides/status-page-hosting.md#hear-of-trouble-yourself), and [connect your monitor](../guides/status-page-monitor.md).
5. Change your scripts: [the API](../guides/status-page-api.md) has the shapes of Statuspage's, with another address and key.
6. [Rehearse an outage](../guides/status-page-outage.md) once.
7. Run [`status doctor`](../commands/status-doctor.md), and do what it says.

## 6. Bring a list of your own

You need this only for people who are not at Statuspage. Write a CSV file:

```csv
email,whole_page,components,confirmed_at,consent_source
grace@example.com,yes,,2024-05-01,The form on our website
linus@example.com,no,Card payments; Website,2024-05-01,The form on our website
ken@example.com,yes,,,
```

| Column | What stands in it |
|---|---|
| `email` | The address. Only this column is needed |
| `whole_page` | `yes` for everything, `no` for the components in the next column |
| `components` | The names of the components, with `; ` between them. Without the column `whole_page`, an empty cell means everything |
| `confirmed_at` | The day on which the person agreed |
| `consent_source` | Where or how they agreed |

Whoever has both a day and a source gets status updates from now on. Whoever has not, such as Ken, is asked once by email, and gets nothing else before they say yes.

```sh
$ docker compose cp list.csv status:/tmp/list.csv
$ docker compose exec status stainlex status subscribers import /tmp/list.csv --dry-run
$ docker compose exec status stainlex status subscribers import /tmp/list.csv
$ docker compose exec status rm /tmp/list.csv
```

**For a list that you can vouch for,** such as your own staff, an owner can stand for all rows without a proof. Your words and your id are kept as the proof:

```sh
$ docker compose cp staff.csv status:/tmp/staff.csv
$ docker compose exec status stainlex status subscribers import /tmp/staff.csv --owner ada@example.com --consent "Staff list, told on joining" --confirmed-at 2024-05-01
$ docker compose exec status rm /tmp/staff.csv
```

`--owner` is the email address of an owner in your admin. [`status subscribers import`](../commands/status-subscribers-import.md) has every rule.

## 7. Switch

**The day before,** set the lifetime (TTL) of the DNS record of your domain to five minutes. If your CDN needs a certificate for the name, get it now.

**On the day:**

1. Import once more, on the screen or with the same command. It adds what is new at Statuspage and refreshes what you have not changed here. The report names what it left alone.

   ```sh
   $ docker compose exec -e STATUSPAGE_API_KEY status stainlex status import statuspage
   ```

2. Write the real address into `publicUrl` of `status.yml`, and into `monitors/status-page.monitor.yml`. If the page is in a folder on the server, write it into `compose.yml` too. Then start the containers again:

   ```sh
   $ docker compose up -d --force-recreate
   ```

3. Point your domain at the new page, as you did with the test name: [Host your status page](../guides/status-page-hosting.md#choose-a-store) has the steps for each store. Take the old record, which points at Statuspage, out of the DNS.
4. Open the page at the real address, and run [`status doctor`](../commands/status-doctor.md).
5. [Send the test email](../guides/status-page-email.md#4-send-the-test-email-first). From then on your subscribers get what you publish here.
6. For planned downtime to come, switch the emails on here and off at Statuspage. Otherwise people hear from the wrong page, or from both.

From now on, write incidents here only.

**To go back,** point the domain at Statuspage again. Whatever you wrote here since then you have to write there too.

## 8. Keep Statuspage for two weeks

The old page still has the links in old emails by which people leave, and its own address at `statuspage.io`. After two weeks:

1. Import once more, so that nobody who left through an old email is written to:

   ```sh
   $ docker compose exec -e STATUSPAGE_API_KEY status stainlex status import statuspage
   ```

2. Look for tools that still read `<your name>.statuspage.io`, and give them your own address. The files have the same names and shapes.
3. Close the page at Statuspage, and delete the API key there.

## What you have to do yourself

- **Your privacy notice.** Name your new email provider and your host, and say how long backups are kept. [Privacy](../guides/status-page-privacy.md) helps you with it.
- **Your subscribers need no email about the move.** Whether an old list may be used at all depends on how people agreed. This page is not legal advice.

## Next steps

- [What to type when something is down](../guides/status-page-outage.md)
- [Look after your status page](../guides/status-page-care.md)
- `stainlex status import statuspage --help` has every option
