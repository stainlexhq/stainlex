---
title: What's new in stainlex 0.6
description: "stainlex 0.6: the status page sends status updates by email, comes over from Atlassian Statuspage with its history and subscribers, and can list the status pages of all your products."
order: 11
group: Reference
---

# What's new in stainlex 0.6

The status page can now do what kept most teams at Atlassian Statuspage: it sends status updates by email, and it takes over a page from there with its history and its subscribers.

**Coming from 0.5?** Your `stainlex.yml` and `status.yml` are read as before, and no command or flag was removed. If you run a status page, read [what to do](#upgrade-your-status-page) first. It takes two steps.

## Read this first

- **No outside person has reviewed the security of the status page yet.** AI agents wrote it, and automated tests check it. The review follows this release, as it did with 0.5.
- **From this version on, the server stores the email addresses of your subscribers,** if you set up emails or import them. Its backups hold them too, for up to 14 days after somebody has left.
- Until the review, let only your team reach the admin, through a VPN or an identity proxy. The port where subscribers confirm and leave must be public. [What to do](guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet), and [what is kept of whom](guides/status-page-privacy.md).

If you find a security problem, [report it in private](https://github.com/stainlexhq/stainlex/security).

## Status updates by email

- **Readers sign up on your page,** for all of it or for some components. They confirm by a button behind a link in an email. In the same way they change what they get, download what you keep about them, or leave.
- **The emails go out from your own address,** through your own mail server or email provider.
- **A test email comes first.** Until it has shown that people can leave with one click in their mail program, nobody can sign up and nothing is sent.
- **Before you publish,** the form says how many people will be told. Afterwards the incident shows how many were.
- **When your provider takes nothing,** the emails wait and your team is told. When it takes them again, the newest update goes out.
- **Owners** find, download and delete a subscriber in the admin, on the server and by the API.

[Status updates by email](guides/status-page-email.md) has every step.

## Move from Atlassian Statuspage

Give the admin an API key of your Statuspage account, or run `stainlex status import statuspage` on the server. It shows first what comes over, what waits for a later version and what stays there, and changes nothing. Then it brings over:

- settings, logo, components and groups, and the uptime of each past day;
- incidents with all updates, planned maintenance, postmortems and templates, at the same addresses;
- email subscribers with what they chose. Whoever left stays out.

**Nobody is sent anything by it.** Import again on the day of the switch: it brings what is new, leaves alone what you changed here, and says what it did. The key is used in memory and never stored.

A list from any other program comes in as a [CSV file](commands/status-subscribers-import.md). Whoever has no proof that they agreed is asked once.

[Move from Atlassian Statuspage](quickstarts/migrate-from-statuspage.md) has the steps, from the key to closing the old page.

## One page for all your products

The **Status hub** lists other status pages on yours, each with its state: your own products, or the services you depend on. Paste the addresses, and the admin reads each page once a minute. A page that gives no answer for five minutes says "No information", and never "Operational". [List other status pages on yours](guides/status-page-hub.md).

## More for the status page

- **Templates** fill in the form of an incident or of planned downtime.
- **Postmortems:** write one on a resolved incident. It stands on the page, in the feeds and in the JSON, and you can take it back.
- **One colour of your own.** Links, buttons and emails follow it, in shades that can be read.
- **The line "Powered by stainlex"** can be hidden in the settings.
- **The API** lists, adds, changes and deletes subscribers, and does the same for the pages of the status hub.
- **`status doctor`** also checks your mail server, the SPF and DMARC records, the daily limit and the test email.

## Upgrade your status page

1. Make a backup, write `0.6` at both stainlex images in `compose.yml`, and run `docker compose pull` and `docker compose up -d`. The first start keeps a copy of the database and adds tables to it.
2. On the same day, upgrade every computer that writes to the page with `--without-admin`. An older command refuses a page that 0.6 has published, with `Status/ModelTooNew`, and writes nothing.

[From 0.5 to 0.6](guides/status-page-care.md#from-05-to-06) says more, also how to go back. That has one more step than before.

**The uptime figures can change a little.** Today now counts as a whole day in every figure, as at Statuspage, and no longer only up to now. The figure of a component that is some days old can jump at midnight. The page `/uptime` leaves today out.

## SDKs in Go

- **`param_model`** now gives an SDK that compiles, and the params model keeps the name you gave it.
- **The generated tests** of a Go SDK also send objects, lists, enums and dates. A method is no longer left without a test because of its values.
- **`skip_test_reason`** now skips the generated test of a Go method and of a CLI command too.

Build again and read the diff before you publish, as always.

## Known limits

- **What nobody has tried yet:** a move with real subscribers, status updates through a real email provider, and the page with a screen reader.
- **Not there yet, and planned:** text messages, webhooks, Slack and Microsoft Teams for subscribers; private pages; charts; several pages in one admin; more roles than viewer, editor and owner.
- **Emails that a provider reports as undelivered later** are not read. Look at your provider.
- **The MCP server's `execute` tool** has not had its security review yet. [Turn it off](../targets/mcp-server.md#turn-off-the-code-tool) until it has.
