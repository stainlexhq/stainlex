---
title: "Status page runbook: during an outage"
description: "What to type when something is down: put an incident on your stainlex status page through the admin, or without it from any computer with the store's key, and how to practise it."
order: 19
group: Guides
---

# Status page runbook: during an outage

Keep this page where you can read it when your own systems are down. Print it, or save it on two laptops.

## Which way is open?

| What works | What you do |
|---|---|
| The admin | Use it in the browser: [with the admin](#with-the-admin) |
| Not the admin, but the page's store | Type on any computer: [without the admin](#without-the-admin) |
| The admin, but not your sign-in | [Print a sign-in link on the server](status-page-sign-in.md#when-nothing-else-works) |
| Neither the admin nor the store | [Publish to another store](#the-pages-store-is-down-too) |

If you do not know, run [`stainlex status doctor`](../commands/status-doctor.md) on the server. Do not let it hold you up: the first message to your readers comes first.

## With the admin

1. Press **Report a problem**.
2. Write what readers notice, such as "Card payments are failing".
3. Mark the components, and press **Publish**. Readers see it in about a minute.

If a draft waits on Home, open it and publish that one.

Then post an update whenever you know more. When it is over, press **Resolve incident**.

You can do the same from a terminal. It needs [a key of the API](status-page-api.md#start) with the scope **Write**:

```sh
$ export STAINLEX_STATUS_TOKEN=the-key-you-were-given
```

In PowerShell:

```powershell
$env:STAINLEX_STATUS_TOKEN = "the-key-you-were-given"
```

Then, in either of them:

```sh
$ stainlex status incident open "Card payments are failing" --component payments=major --admin https://status-admin.example.net
```

If the admin does not answer, the command says so after 20 seconds at most, and prints the line that does the same without it.

To tell readers later why it happened, open the resolved incident and press **Write a postmortem**. It stands on the incident's page and in the feeds. Nobody gets a status update about it. If it says too much, open **Take the postmortem back** under it: about a minute later it is in no public file any more.

## Without the admin

This writes to the page's store directly. It works on any computer, needs no server and no sign-in, and works while the admin is down.

**You need two things:** Node 24.18 or newer, and the key of the page's store. If the store is `gs://`, it works only on a machine at Google.

### 1. Say which store it is

Use the values from the `.env` of your server. Leave the endpoint out for Amazon S3:

```sh
$ export STAINLEX_STATUS_S3_ENDPOINT=https://your-endpoint.example.com
$ export STAINLEX_STATUS_S3_ACCESS_KEY_ID=AKIDEXAMPLE
$ export STAINLEX_STATUS_S3_SECRET_ACCESS_KEY=the-secret-you-keep
```

In PowerShell:

```powershell
$env:STAINLEX_STATUS_S3_ENDPOINT = "https://your-endpoint.example.com"
$env:STAINLEX_STATUS_S3_ACCESS_KEY_ID = "AKIDEXAMPLE"
$env:STAINLEX_STATUS_S3_SECRET_ACCESS_KEY = "the-secret-you-keep"
```

### 2. See what is on the page

This lists your components by name, and shows that the key works:

```sh
$ npx @stainlex/cli status component list --without-admin --store s3://acme-status
```

### 3. Open the incident

```sh
$ npx @stainlex/cli status incident open "Card payments are failing" --component payments=major --without-admin --store s3://acme-status
```

Everything you write is public at once. The command prints what readers see, the address of the incident, and the next two lines to type.

- After `=` comes `degraded`, `partial` or `major`. Repeat `--component` for more components.
- Add `--message "What readers should know"` for a text of your own.
- Add `--dry-run` to look first and write nothing.

### 4. Post updates, and resolve it

While only one incident is open, you need not name it:

```sh
$ npx @stainlex/cli status incident update --state identified --message "Our bank is down. We are switching to another one." --without-admin --store s3://acme-status
$ npx @stainlex/cli status incident resolve --message "Card payments work again." --without-admin --store s3://acme-status
```

### Planned downtime

While the admin is down, planned downtime neither starts nor ends by itself. Do it by hand, or call it off:

```sh
$ npx @stainlex/cli status downtime start --without-admin --store s3://acme-status
$ npx @stainlex/cli status downtime finish --without-admin --store s3://acme-status
$ npx @stainlex/cli status downtime cancel --without-admin --store s3://acme-status
```

If there is more than one, the command lists them. Add the id after `start`, `finish` or `cancel`.

### If the command says no

| It says | Do |
|---|---|
| The page in the store could not be read | Check the address and the key, and try again in a minute. If it stays so, [publish to another store](#the-pages-store-is-down-too) |
| The change is on record, but readers do not see it yet | Do not make it again. Run the line that it prints |
| A newer stainlex published this page | Use that version: write `npx @stainlex/cli@<version>` in place of `npx @stainlex/cli` |
| The page has no such component | Take one of the names that it lists |
| The clock of this machine is more than a day behind, or ahead | Nothing was saved. Set the clock right, and run the command again |
| Name the incident by its id | Several are open. Put the id from its list after `update` or `resolve` |

## When the admin is back

**You need not do anything first.** Start the server, and open Home after a minute or two.

- **By itself,** the server reads what you did without it, adds it to its database, and publishes the page again. Readers see no difference. Nobody is emailed. Until it has read all of it, planned downtime neither starts nor ends.
- **A change that did not fit waits on Home** as a conflict, with what it says and why. This happens when two people did different things at the same moment, or when a computer's clock was wrong. Nothing is lost, and nothing else waits for it.
- **For each conflict,** press **Look at it**. If the change is still needed, make it in the admin. Then press **I did it by hand**. If it is not needed, press **Discard**.
- **Home says "What you save now is not published":** somebody has put an old copy of the database in place. Stop the server, and run [`stainlex status restore`](../commands/status-restore.md) on that file. Then start the server, and do what Home says. **If nobody of your team replaced the database,** somebody else may have the key of the page's store. Make a new key first, give it to the server, and put an earlier version of `publish.json` back.

## The page's store is down too

Move the page to a second store. It is best to have that store and its key before you need them.

- **The admin's server works:** follow [Move the page to another store](status-page-care.md#move-the-page-to-another-store).
- **Nothing of yours works:** set the three variables of step 1 to the **new** store, and copy the page there from its public address:

  ```sh
  $ npx @stainlex/cli status publish --without-admin --to s3://acme-status-2 --config ./status.yml
  ```

  `status.yml` needs only the line with your `publicUrl`. This works while the page's address still answers, for example from the copies of your CDN.
- **Not even the page's address answers:** publish from a [backup](status-page-care.md#bring-a-backup-back), on any computer:

  ```sh
  $ npx @stainlex/cli status publish --to s3://acme-status-2 --state ./backup.sqlite --config ./status.yml --allow-older
  ```

  `--allow-older` says that you know: what was published after this backup is not on the page.

Then point the page's name at the new store.

## What to write

- **Say what readers notice,** not what broke inside: "Card payments are failing", and not "the queue is stuck".
- **Be quick and short.** "We are looking into it" is a good first message.
- **Say only what you know.** Give no cause that is a guess, and no time that you may not keep.
- **Say when you will write again,** and then do it, also when there is nothing new.

## Practise it

Do this on a quiet day, on the computer that you would use, and once every three months:

```sh
$ npx @stainlex/cli status incident open "Drill" --drill --without-admin --store s3://acme-status
```

It does everything but the change. It shows that the key works, and leaves one small file with the time of the drill in the store. Readers see nothing. [`status doctor`](../commands/status-doctor.md) reads that file, and reminds you when the last drill is more than 90 days ago.

Before you need it, check that each of these is true:

- Two people have the key of the page's store, in a place that does not need the company's sign-in.
- Two people can open a terminal on the admin's server.
- There is a [backup](status-page-care.md#set-up-backups) from today.
- You have this page.

## See also

- [`status incident open`](../commands/status-incident-open.md), [`update`](../commands/status-incident-update.md) and [`resolve`](../commands/status-incident-resolve.md): every option
- [Look after your status page](status-page-care.md)
