---
title: List other status pages on yours
description: "Make a status hub with stainlex: one page that lists the status pages of your products, or of the services you depend on, each with its state, set up in the admin, from the terminal or by API."
order: 20
group: Guides
---

# List other status pages on yours

Your status page can list other status pages, each with its state. Use it to show one page for many products, or to show the services that you depend on. In the admin this is the **Status hub**.

If your page has no components of its own, its headline is about the list: "All systems operational", or "Larkmoor Payouts: partial outage". If it has components, the headline stays about them, and the line below it names a listed page that is in trouble.

## What can be listed

- **With its state:** a page that serves the file `/api/v2/summary.json` or `/api/v2/status.json`. The pages of Statuspage, incident.io, openstatus and stainlex do.
- **As a link:** any other page, and a page that only lists other pages.
- **Not at all:** your own page, your admin, and a host inside your network. Your server never calls a private address.

## Set it up in the admin

1. Open **Status hub**, and paste the addresses, one on each line and 30 at a time.
2. Press **Look them up**. The admin finds the name and the state of each page.
3. Change the names, and give the pages a group if you like. For a page without a state, tick **Add it as a link only**.
4. Press **Add**. Readers see them in about a minute.

**If you moved from Atlassian Statuspage or Instatus** and your key there opens more pages, the last screen of the import ([Statuspage](../quickstarts/migrate-from-statuspage.md), [Instatus](../quickstarts/migrate-from-instatus.md)) offers to look them up for you.

Under **Title of the list** you say what readers see above it, such as Products. Until then it says "Status pages". Open a line to give it a logo, another name or another address, or to remove it. **Change the order** moves pages and groups.

## Set it up from the terminal

The commands work through your admin, with an API key that may write, in `STAINLEX_STATUS_TOKEN`. An owner makes one under **People and keys**. The admin is `adminUrl` of your `status.yml`, or `--admin`.

Look first. This changes nothing:

```sh
$ stainlex status hub add payouts-status.larkmoor.example ledger-status.larkmoor.example --group "Move money" --dry-run
Nothing was written. These would be added:
  Larkmoor Payouts: Operational
    https://payouts-status.larkmoor.example, in Move money
  Larkmoor Ledger: Degraded performance
    https://ledger-status.larkmoor.example, in Move money
```

Then add them:

```sh
$ stainlex status hub add payouts-status.larkmoor.example ledger-status.larkmoor.example --group "Move money"
Added. Readers see it on the page in about a minute.
  x2k9v4m7q1ab  Larkmoor Payouts: Operational
    https://payouts-status.larkmoor.example, in Move money
  h8t3w6z0c5de  Larkmoor Ledger: Degraded performance
    https://ledger-status.larkmoor.example, in Move money
```

If one address cannot be added, none is, and the command says why. An address that is on the list already is left out, so you can run the same command again.

List a page that has no state as a link:

```sh
$ stainlex status hub add health.tidewater.example --name "Tidewater Cloud" --link-only
Added. Readers see it on the page in about a minute.
  r5n1y8p2f7gh  Tidewater Cloud: Link only
    https://health.tidewater.example
```

See what is on the list, with the ids:

```sh
$ stainlex status hub list
x2k9v4m7q1ab  Larkmoor Payouts: Operational
  https://payouts-status.larkmoor.example, in Move money
h8t3w6z0c5de  Larkmoor Ledger: Degraded performance
  https://ledger-status.larkmoor.example, in Move money
r5n1y8p2f7gh  Tidewater Cloud: Link only
  https://health.tidewater.example
```

Remove a page by its id:

```sh
$ stainlex status hub remove r5n1y8p2f7gh
Removed: Tidewater Cloud. It leaves the page in about a minute.
```

With `--format json` each command prints one document for a script. The [API](status-page-api.md) has the same calls, and can also change a name, a group and the order.

## What readers see

Your admin reads each page once a minute and repeats the state it gives. It copies no other text: the name is yours, and an incident of another page is told there.

| What happens | Readers see |
|---|---|
| A page does not answer for a minute | Nothing changes |
| It does not answer for five minutes | **No information**, since when, and what it said before |
| It answers again | Its state |
| Your admin is down | After ten minutes an open page shows **No information** for every listed page. The links still work |

If a listed page gives no state for 30 minutes, your [`teamAlerts`](status-page-hosting.md#hear-of-trouble-yourself) hear of it once, and Home in the admin shows it.

People who [sign up for emails](status-page-email.md) get the news of your page only, and the form says so. For news of one product they sign up on its page. Status updates about the listed pages are planned, and not there yet.

## Limits

- 100 pages on the list. From 31 on, groups start closed, but for those with news.
- A listed page is a whole host, such as `status.example.com`. A path after it is dropped.
- A page behind a login gives no state. List it as a link.
- **Every admin is one page.** Each page has a server, a database and people of its own. Several pages in one admin are planned, and not there yet.
- An API key may make 60 calls a minute, so add 50 addresses at a time at most from the terminal.

## See also

- [Host your status page](status-page-hosting.md): also what holds until an outside person has reviewed the security
- [`status hub add`](../commands/status-hub-add.md), [`status hub list`](../commands/status-hub-list.md) and [`status hub remove`](../commands/status-hub-remove.md): every rule
- [The status page API](status-page-api.md)
