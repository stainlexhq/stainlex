---
title: What your status page keeps about people
description: "Privacy for the owner of a self-hosted stainlex status page: what is kept of subscribers, readers and your team, where and for how long, who can see it, how to give somebody their data, and how to delete it."
order: 22
group: Guides
---

# What your status page keeps about people

This page is for the owner of a status page. It helps you to answer when a subscriber asks "What do you have about me?", and to write your privacy notice.

**It is not legal advice.** It says what the software does. What the law asks of you depends on where you and your readers are. Ask somebody who knows that law.

**You run the page, so the data is with you.** It is on your server, in your stores and at your email provider. Stainlex, the project, gets none of it: no account, no copy, no counting.

**No outside person has reviewed the security of the status page yet.** From version 0.6 on, the server stores the addresses of subscribers. [What to do until the review](status-page-hosting.md#before-you-put-the-admin-on-the-internet).

## What is kept

### Subscribers

| What | Where | How long |
|---|---|---|
| The address, what they chose, and the days on which they signed up and confirmed | The database on your server | Until they leave, or you delete them |
| When, where and to which words they agreed | The same | The same |
| Which emails went to them | The same | 30 days. After that only how many went out |
| A sign-up that nobody confirmed | The same | 7 days |
| An address that refuses email, with what its mail server said | The same | 90 days |
| Phone numbers and webhook addresses that an import brought | The same. Nothing is sent there yet | Until you delete them |
| What an import has read at Statuspage or Instatus | The same | Until the import ends, 7 days at most |
| Of somebody who left, was deleted, or was taken out by an import: a code made from the address | The database, and the folder `leaves` in the store of your backups | For good. It keeps old lists and old backups from bringing them back |

There is no name, no password, and no record of who opened an email or clicked in it. The emails load your logo from your page, so the log of your CDN can show that somebody opened one. The network address of somebody who signs up is not kept with them.

**What an import keeps of somebody from Instatus:** the address or number, what they chose, which page there they came from, and since when they are on the list there. Instatus does not say when or how they agreed. So the proof has the day of the reading, since when they were on the list and, if so, that your team chose to keep them. The names and addresses of your team there are not kept.

**A later import takes out whoever is missing at Instatus,** and keeps only the code. [When it does, and when a doubt keeps everybody](../quickstarts/migrate-from-instatus.md#who-is-taken-out-later).

The code is a keyed hash. Nobody can read the address from it. Whoever has your database and an address can work out whether the two belong together, so treat the code as personal data too.

### Readers of the page

The page sets no cookie, counts nobody and loads nothing from another company, unless your own CSS or HTML does. Your CDN, your store or your web server may keep a log of visitors. Look there.

For the limits against abuse the server keeps the network address of whoever uses the sign-up form or the admin, only as a hash, for 24 hours.

### Your team

| What | How long |
|---|---|
| Name, email address, role, the day they were added and their last sign-in, and the id that the sign-in provider gives them | Until you delete the page. You can switch a person off and change their name, but not delete them yet |
| Sessions | 7 days from the sign-in |
| The change log: who changed what, and when. It has no address of a subscriber | 400 days |

### Copies

| Copy | How long |
|---|---|
| Backups in the store of `backupTo` | The newest of each of the last 24 hours and of each of the last 14 days. **Somebody who left today is in them for up to 14 more days** |
| Backups in a store whose key may not delete | Until you delete them |
| `status.sqlite.schema-…` and `status.sqlite.before-restore-…`, beside the database after an upgrade or after a backup was brought back | Until you delete them |
| Files that you downloaded or wrote with `status export` and `status subscribers export` | Until you delete them |
| What your email provider keeps of each email | Ask your provider |

## Who can see it

| Who | What |
|---|---|
| Everybody | Nothing about a subscriber. No address is in a public file |
| Viewers and editors in the admin | How many subscribers there are, and never who |
| Owners, for an hour after they signed in | Everybody, with all of the above |
| A key of the API with the scope Admin | The same |
| Whoever can use the server | Everything in the database |
| Whoever can read the store of the backups | The same |
| Your email provider | The addresses, and the emails |

So make few people owners, give few people the server and the backups, and give scripts and agents a key with **Write**, never **Admin**. Switch on the encryption of the disk and of the store of the backups.

The log of the server has no address of a subscriber.

## Give somebody their data

**They can do it themselves.** Each email has the link **Change what you get**. The page behind it shows all that you keep about them, and **Download all of it** gives them a file. Without an old email they sign up on your status page once more: an address that is on the list already gets the link to its own page.

**You can do it for them.** First make sure that it is their address, for example by answering only to it. Then:

1. In the admin, open **Subscribers**, and find a part of the address.
2. Open the person, and press **Download**. The file has all that is kept, and the emails of the last 30 days.
3. Send it to them, and delete your copy.

Somebody of your team who asks finds their name, address and ways to sign in under their own name in the admin.

## Delete somebody

**They can do it themselves:** the link in each email deletes them at once.

**You can do it for them,** in the admin under **Subscribers** with **Delete this person**, or on the server:

```sh
$ docker compose exec status stainlex status subscribers delete ada@example.com --dry-run
$ docker compose exec status stainlex status subscribers delete ada@example.com
```

They get no more status updates, and the address, the choice and the list of emails are gone from the database.

**One kind of email can still reach them.** Anybody can type their address into the sign-up form, and they can do it themselves to come back. The address then gets a mail that asks whether they want the updates, at most three in 24 hours. Nothing else follows unless they press the button in it, and a sign-up that nobody confirms is deleted after 7 days.

What stays:

- **The code made from the address.** Without it, the next import or a restored backup could bring them back.
- **Your backups,** for up to 14 more days. If you bring one back, the person is taken out again before any email goes out, as long as `backupTo` names the same store.
- **The copies that you made yourself.** Look for them.
- **What your email provider has.** Ask there.

To take out a person of your team, switch them off under **People and keys**, and change the name if you must. What they wrote on the page stays, without their name.

## For your privacy notice

Put these into your own words. Leave out what is not so for you.

- Who you are, and whom to write to.
- What you keep: the email address, what the person chose, and when and how they agreed.
- What for: status updates about your company, and nothing else.
- Who has it: your host, your store for the backups, and your email provider, each by name.
- How long: until the person leaves, and in backups for up to 14 days more. After that only a code made from the address, so that no old list and no backup brings them back.
- How to leave, and how to see or delete the data: by the link in each email, or by writing to you.
- If the list came from Atlassian Statuspage or Instatus: that you moved it, and when.

Many laws ask for a contract with each company that handles the data for you. Your email provider and your host usually have one ready.

## What you cannot promise

- **That a backup forgets somebody at once.** It takes up to 14 days.
- **That nobody can get in.** No outside person has looked yet.
- **That a list from before 29 February 2024 has only people who said yes,** if it came from Statuspage and your team added people there. The import [asks you about them](../quickstarts/migrate-from-statuspage.md#the-one-question).
- **That everybody from Instatus said yes.** A team can add people there without asking them, and Instatus does not say who was. The import [asks you about all of them](../quickstarts/migrate-from-instatus.md#the-one-question).
- **That nobody from Instatus had left before your first import.** Instatus does not say who has left. If somebody writes to you about it, delete them here.

## See also

- [Status updates by email](status-page-email.md)
- [What is kept, and for how long](status-page-care.md#what-is-kept-and-for-how-long): the page itself too
- [`status subscribers export`](../commands/status-subscribers-export.md) and [`status subscribers delete`](../commands/status-subscribers-delete.md)
