---
title: Status updates by email
description: "Send status updates from a self-hosted stainlex status page by email: your own mail server or a provider, SPF, DKIM and DMARC, the test email, sign-up, leaving, refused addresses, and what happens when the provider takes nothing."
order: 21
group: Guides
---

# Status updates by email

Readers sign up on your status page, confirm by email, and get status updates about your company. The emails go out through your own mail server or email provider, from your own address.

**Before you begin:** no outside person has reviewed the security of the status page yet. From version 0.6 on, the server stores the addresses of your subscribers. Its backups hold them too, for up to 14 days after somebody has left. Read [what to do until the review](status-page-hosting.md#before-you-put-the-admin-on-the-internet), and [what is kept of whom](status-page-privacy.md).

**What was tried.** Automated tests send these emails to a mail server that is a part of the test. Nobody has sent status updates to real subscribers through a real provider yet, so the test email in step 4 matters. What this page says about providers comes from their documentation, read on 2026-12-31.

## 1. Choose who sends

You need an SMTP server that offers TLS, and an account there. That is an email provider, or a mail server of your own.

- **Take another provider than the one your product runs on,** as with [the page and the admin](status-page-hosting.md#the-one-rule). Otherwise an outage can stop the status updates about it.
- **The provider must sign two headers with DKIM:** `List-Unsubscribe` and `List-Unsubscribe-Post`. By them people leave with one click in their mail program. The test email in step 4 shows whether it does. If you run your own mail server, set its DKIM program to sign both.
- **Look at the daily limit now.** One update is one email for each subscriber. A new account at Amazon SES may send [200 emails in 24 hours](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html), and only to addresses that you have verified. Ask for more before you need it.

## 2. Three records in your DNS

They show mailboxes that the emails are really from you. Your provider gives you the values of the first two.

| Record | What it says |
|---|---|
| **SPF** | Which servers may send for your domain. A domain has one SPF record: if you have one already, add your provider to it |
| **DKIM** | The key that shows that your provider signed the email, and that nobody changed it on the way |
| **DMARC** | What a mailbox does with an email that passes neither. Begin with a TXT record named `_dmarc.example.com` and the text `v=DMARC1; p=none`: it asks for nothing, and it is there |

The steps are different at each provider:

- [Amazon SES](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dkim.html)
- [Google Workspace](https://knowledge.workspace.google.com/admin/security/set-up-dkim)
- [Mailgun](https://documentation.mailgun.com/docs/mailgun/user-manual/domains/domains-verify)
- [Microsoft 365](https://learn.microsoft.com/en-us/defender-office-365/email-authentication-dkim-configure)
- [Postmark](https://postmarkapp.com/support/article/1091-how-do-i-set-up-dkim-for-postmark)
- [Twilio SendGrid](https://www.twilio.com/docs/sendgrid/ui/account-and-settings/how-to-set-up-domain-authentication)

The list is no recommendation: we have tried none of them with the status page. If your provider adds unsubscribe links or headers of its own, or counts opens and clicks, switch that off.

Gmail asks every sender for SPF or DKIM. Whoever sends it more than 5,000 emails a day needs all three, and leaving with one click ([Google's rules for senders](https://support.google.com/a/answer/81126)).

## 3. Write the settings

In `status.yml`:

```yaml
subscriberUrl: https://status-mail.example.net
email:
  smtpUrl: "{{env.SMTP_URL}}"
  from: Acme status <status@example.com>
  replyTo: help@example.com
  perSecond: 10
  perDay: 50000
```

| Setting | Meaning |
|---|---|
| `subscriberUrl` | Where people confirm, change and leave. It is a name of its own, neither the page's nor the admin's, and everybody must be able to open it: [how to let it through the proxy](status-page-hosting.md#let-readers-sign-up-for-status-updates) |
| `smtpUrl` | The mail server, from a variable in `.env`: `SMTP_URL=smtps://user:password@smtp.example.com`. With `smtp://` the connection switches to TLS before anything is sent, on port 587 if you name none. If the password has a sign such as `@` or `/`, write it as in a web address: `%40`, `%2F` |
| `from` | The sender. Its domain is the one with the three records |
| `replyTo` | Where an answer goes. You can leave it out |
| `perSecond` | The most emails in one second: 10 if you leave it out. Ask your provider |
| `perDay` | How many emails your provider takes in a day. The doctor compares it with the number of your subscribers, and at most half of it is for [sign-ups](status-page-hosting.md#let-readers-sign-up-for-status-updates): without it, 50 a day. It does not limit the status updates |

Then start the admin again:

```sh
$ docker compose up -d --force-recreate status
```

## 4. Send the test email first

**Until one test email has passed, nobody can sign up, and no status update goes out by email.** In the admin, an owner opens **Subscribers**, then **The test email**:

1. Send it to your own address. Gmail and Outlook show what is needed.
2. Open it, and copy its headers. The screen says where your mail program has them.
3. Paste them, and press **Check it**. If something is wrong, the screen says what, and what to do.

It looks for a DKIM signature that is right and that covers both headers. In about a minute after that, your page has the form.

Send another test when you change `from` or the mail server. Until it has passed, sending is off again. Your subscribers stay.

If you use [`teamAlerts`](status-page-hosting.md#hear-of-trouble-yourself) by email, those messages and sign-in links do not wait for the test.

## 5. What a reader does

1. **Signs up** under **Get updates** on your page, for the whole page or for some components.
2. **Confirms.** An email has a link to a page with a button. Nobody is on your list before that button is pressed. A sign-up that nobody confirms is deleted after 7 days.
3. **Changes** what they get, sees what you keep about them, or downloads it. Each email has a link for that.
4. **Leaves,** with one click in the mail program, or with the link in each email. That deletes the address at once. Only a code made from it stays, so that no old list brings the person back. They can sign up again themselves.

You can also [bring a list](../commands/status-subscribers-import.md), move from [Statuspage](../quickstarts/migrate-from-statuspage.md) or [Instatus](../quickstarts/migrate-from-instatus.md), or add people [by the API](status-page-api.md), which asks each of them to confirm.

## 6. Who is told what

| What happens | Who gets an email |
|---|---|
| An incident is opened, updated or resolved | Whoever follows the whole page, or one of its components |
| An incident spreads to another component | Whoever follows that component, once, with the newest update |
| Planned downtime is published | The same people: now, 1 hour before, at the start and at the end. Each has a switch of its own |
| An incident of the past is added, a component's status is set without an incident, or a postmortem is published | Nobody |
| Something is written [without the admin](status-page-outage.md#without-the-admin) | Nobody at first. When the admin is back, Home asks whether to tell them |
| The state of a page on your [status hub](status-page-hub.md) changes | Nobody |

- **Before you publish,** the form says how many people will be told. Switch **Tell subscribers** off to tell nobody. In the terminal that is `--tell none`, and in the API `"deliver_notifications": false`.
- **A component that publishes incidents by itself** has a switch of its own for emails: **Tell subscribers too**.
- **If a second update comes while the first is still going out,** whoever has not got the first gets the second alone, with the earlier text below it.
- **The page goes first.** If its store takes nothing, the emails go out after two minutes all the same.
- **A server that is killed while it sends** goes on afterwards. Up to 5 people can then get the same email twice.

## 7. When an address refuses

If a mail server refuses an address for good, nothing more is sent there. Under **Subscribers** it stands as **Address refused**, with the reason. After 90 days it is deleted. If the address works again before that, an owner presses **Put back**.

If it is refused for now, the server tries again after 1, 5, 15 and 60 minutes.

**What the server does not see:** some providers accept an email first and report later that it did not arrive. The status page does not read such reports. Look for them at your provider.

## 8. When your provider takes nothing

When the provider refuses the login, cannot be reached, or says that a limit is reached, **all emails pause.** Nobody is lost by that:

- The server tries again after 1, 2 and 5 minutes, and then every 10 minutes.
- Home and **Subscribers** say since when, and what the provider said. Your `teamAlerts` hear of it. Have one that does not go through the same provider, such as Slack.
- As soon as the provider takes one email, the others follow.
- What has waited for four hours is not sent any more, because it is old news. The incident shows how many people were not told.

## 9. What the doctor says

```sh
$ docker compose exec status stainlex status doctor
```

It signs in to your mail server and sends nothing. With `subscriberUrl` in `status.yml` it also checks the rest:

| It says | Do this |
|---|---|
| No email can be sent | Correct `smtpUrl`, or its variable in `.env` |
| No SPF record, or more than one | Add the one of your provider, or join them into one |
| No DMARC record | Add the one from step 2 |
| One update goes to more people than your provider takes in a day | Ask your provider for more, and write it into `perDay` |
| Nobody has written down how many emails your provider takes in a day | Write it into `perDay` |
| No test email has passed yet | [Send it](#4-send-the-test-email-first) |

It cannot see DKIM from outside. For that there is the test email.

## 10. After a backup was brought back

[Bringing a backup back](status-page-care.md#bring-a-backup-back) puts yesterday's list, or that of an hour ago, in place. So the server is careful:

- **No status update goes out by email until an owner has looked at Home** and pressed **I have looked. Go on**.
- **Whoever left after the backup is taken out first.** The store of `backupTo` has a note of each. Without `backupTo` nobody can know, and Home says so.
- **What waited in the backup is not sent,** since the lost server has probably sent it. The same holds for the reminder, the start and the end of downtime that were due before you brought the backup back. The page shows them all the same. If the server was off by then, nobody has had that email: post an update if people need to know.
- **Downtime that was planned after the backup** comes back from the page with its emails off. Home names it.
- **Whoever signed up after the backup** is not on the list. They have to sign up again.

## Switch it off

Take `email` out of `status.yml`, and start the admin again. **Keep `subscriberUrl` and its lines in the proxy:** old emails have links to it, and people must always be able to leave.

## What is not there yet

Text messages, webhooks, Slack and Microsoft Teams for subscribers are planned. So are a footer and a look of your own for the emails. Until then the emails have the name, the logo and the colour of your page.

## See also

- [What your status page keeps about people](status-page-privacy.md)
- [Host your status page](status-page-hosting.md)
- [`status subscribers`](../commands/status-subscribers.md): export, import and delete on the server
