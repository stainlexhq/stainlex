---
title: Look after your status page
description: "Keep a self-hosted stainlex status page healthy: what to run first when something is wrong, backups and how to bring one back, upgrades and going back, moving to another store, and what is kept for how long."
order: 18
group: Guides
---

# Look after your status page

On most days there is nothing to do. This guide is for the other days, and for one hour of preparation before them.

Run every command on the server, in the folder of your `compose.yml`.

## Something is wrong: run the doctor first

```sh
$ docker compose exec status stainlex status doctor
```

If the admin is down, this does the same:

```sh
$ docker compose run --rm status doctor
```

It checks the settings, the database, the admin, the stores, the page's address, the monitor, your emails, the clock and the last drill, among others. For each thing that is wrong it says what to do next. If there are several, begin at the top. It changes nothing but a small test file in your stores, which it deletes again.

If you run the server without Docker and on a port of your own, tell the doctor: add `--admin-port` with that port.

It signs in to your mail server and sends nothing. It does not try Slack or your sign-in providers. For these, and for everything else that happened, look at the log:

```sh
$ docker compose logs --tail 50 status
```

| What fails | What readers see | What you do |
|---|---|---|
| Your product | The page | Write an incident: [the runbook](status-page-outage.md) |
| The admin's server | The last page. After ten minutes it says that it may be out of date | Start the server again. The admin publishes when it starts. Until then, [write without it](status-page-outage.md#without-the-admin) |
| The admin's server, for good | The same | [Bring back a backup](#bring-a-backup-back) on a new one |
| Your sign-in provider or your mail | No change | [Print a sign-in link on the server](status-page-sign-in.md#when-nothing-else-works) |
| Your email provider takes nothing | The page. Subscribers get their emails late, or not after four hours | Read what it says under **Subscribers**: [when your provider takes nothing](status-page-email.md#8-when-your-provider-takes-nothing) |
| The store takes no changes | The last page | Look at Home for the reason. The admin tries again every minute |
| The store is down | The last copy of your CDN, if it has one, for up to a day | Wait, or [move the page](#move-the-page-to-another-store) |
| The monitor | No change | Start it again. Home says that its feed is missing or silent |
| Your own CSS, header or footer hides the news | A broken page | Clear these fields in **Look and settings**, under **Your own CSS and HTML**. If you cannot, use [`status publish --plain`](../commands/status-publish.md) |

## Set up backups

**There are no backups until you do this.** The page itself is in its store, but your drafts, your people and your settings are only in the database on the server.

1. Make a **private** bucket, best with another provider than the server's. Block public access and switch on encryption.
2. Make a key that can list and write in that bucket and nowhere else. If it may delete too, old backups are cleared away for you.
3. Name the bucket in `status.yml`:

   ```yaml
   backupTo: s3://acme-private/status
   ```

4. Put the key into `.env`. The endpoint is empty for Amazon S3:

   ```text
   STAINLEX_STATUS_BACKUP_S3_ENDPOINT=
   STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID=AKIDEXAMPLE
   STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY=the-secret-you-got
   ```

5. Start the admin again, and make the first backup yourself to see that it works:

   ```sh
   $ docker compose up -d --force-recreate status
   $ docker compose exec status stainlex status backup
   The backup is k3j9x2m1q8zp/2026-12-29T14-05-33Z.sqlite in s3://acme-private/status.
   Backups of this page in the store: 1.
   ```

From then on the admin makes one in every hour in which something changed, and one a day in any case. It keeps the newest of each of the last 24 hours and of each of the last 14 days. Home shows when the last one was made, and your `teamAlerts` hear of it when one fails.

**Whoever can read a backup can read everything in the admin:** names, email addresses, those of your subscribers too, and unpublished drafts. So give few people access to that bucket.

**Who left your emails is written there at once,** and not only with the next backup: a small file in the folder `leaves`, with no address in it, only a hash that nobody can read without your database. It keeps a restored backup from writing to somebody who has left. So keep that folder for good. If your store deletes old files by a rule, leave `leaves/` out of the rule. The folder `asked` is the same for people of an imported list who were asked to confirm: it keeps a restored backup from asking them twice.

A backup does not hold `status.yml`, `compose.yml` and `.env`. Keep a copy of these three where you keep other secrets.

## Bring a backup back

Do this when the database is damaged or the server is lost. Try it once on another machine before you need it.

1. **On a new server,** install Docker, put `status.yml`, `compose.yml`, `.env` and the folder `monitors` into a folder, and point the admin's name at the server. On the old server, skip this step.
2. **Get the newest backup** with the tool of your store and a key that may read it. For Amazon S3:

   ```sh
   $ aws s3 cp s3://acme-private/status/k3j9x2m1q8zp/2026-12-29T14-05-33Z.sqlite backup.sqlite
   ```

3. **Stop the admin and put the backup in place:**

   ```sh
   $ docker compose stop status
   $ docker compose run --rm -v ./backup.sqlite:/work/backup.sqlite:ro status restore backup.sqlite
   ```

   It checks the backup first. If the backup cannot be used, nothing changes. A database that was there is kept beside the new one.

4. **Start it, and sign in again:**

   ```sh
   $ docker compose up -d --wait
   $ docker compose exec status stainlex status sign-in-link --email ada@example.com
   ```

5. **Look at Home.** It says that the page was restored. Until an owner presses **I have looked. Go on**, only owners can sign in, no API key works, and planned downtime neither starts nor ends by itself. Commands with `--without-admin` work all the same. Look at these first:

   - **People and keys.** Home lists them as the backup has them. Somebody whom you removed after the backup is back, and so is a key that you ended. Switch off and end them again before you press.
   - **Downtime.** It may have been cancelled since.
   - **Subscribers.** Whoever left after the backup is taken out by itself, before any email goes out. For that, `backupTo` must name the store that the backup is from. If it names a store that has none of the notes the backup knows of, no email goes out, and the log and your team's alerts say so. If the right store is gone for good, take `backupTo` out of `status.yml`, start the server, and confirm on Home if you have not yet: the emails go on within a minute, also to whoever left after the backup. Then write a new `backupTo`.
   - **Components whose outages could not be taken back,** if Home lists any. Outages since the backup come back from the page, also those that you set by hand. Of a component whose uptime the page does not show, nobody can tell. If an outage is missing, add it as a past incident.
   - **Incidents that the page no longer shows,** if Home lists any. Somebody may have deleted them after the backup. Delete what should be gone. Until you press the button, nothing is published.

Readers do not see the page go back in time. What was public and is not in the backup is taken back from the page's store. Drafts, notes, people and keys from after the backup are lost.

## Upgrade

The images in `compose.yml` have a version such as `0.5`. This brings the newest fixes of that version:

```sh
$ docker compose pull
$ docker compose up -d
```

For the next version, such as `0.6`, first write it at both stainlex images in `compose.yml`. Read what changed in the [changelog](../../../CHANGELOG.md), and make a [backup](#set-up-backups) before. For this one, read also [from 0.5 to 0.6](#from-05-to-06).

If the new version has to change the database, it first keeps a copy beside it, such as `status.sqlite.schema-1`. If the change fails, nothing of it stays, the admin does not start, and readers keep the page as it was. The log names the version to go back to.

**From 0.5.0:** that version left what was deleted readable inside the database file, and so in its backups. The first start of a newer version clears the file, in about 4 seconds for 200 MB. Older backups stay as they are. Those that the admin made are gone after 14 days. Delete the copies that you made yourself.

### From 0.5 to 0.6

- **What happens to the database.** The first start keeps a copy, `status.sqlite.schema-1`, and then adds the tables for subscribers, listed pages, templates and imports. It deletes nothing of yours. The copy needs as much free space as the database has. On 2026-12-31 a new, small page was back in about 5 seconds with it. If you come from 0.5.0, add the time to clear the file, as above.
- **Upgrade every computer that writes without the admin, on the same day.** Version 0.6 writes the page in a newer form, which an older command does not know. With `--without-admin` an older one then refuses with `Status/ModelTooNew`, writes nothing, and prints the line to use. Upgrade the server first, and then each laptop and script:

  ```sh
  $ npm i -g @stainlex/cli@latest
  ```

- **The uptime figures can change a little.** Today now counts as a whole day in every figure, as at Statuspage. Before, it counted only up to now. The figure of a component that is only some days old can jump at midnight, because one more day counts from then on. The page `/uptime` leaves today out.
- **While something is down, its uptime moves every quarter of an hour.** An outage that goes on is counted up to the last full quarter, so its last minutes are not in the figure yet. When it is over, the figure is right to the second.
- **Nobody gets an email by this.** Emails to subscribers stay off until you [set them up](status-page-email.md). From then on the server stores the addresses of your subscribers, and so do its backups: [what is kept of whom](status-page-privacy.md).

### Go back

**The admin did not start after the upgrade.** Write the version that the log names at the images in `compose.yml`, and run `docker compose up -d`. The database is as it was.

**It started, and you want to go back all the same.** The older version cannot read the changed database, so it needs the copy:

1. Write the older version at both stainlex images in `compose.yml`.
2. Put the copy in place, and start:

   ```sh
   $ docker compose stop status
   $ docker compose run --rm status restore /state/status.sqlite.schema-1
   $ docker compose up -d
   ```

3. Look at Home, as after [any restore](#bring-a-backup-back).

**From 0.6 to 0.5, one more step is needed.** Version 0.5 cannot read the page that 0.6 has published. Without this step it publishes nothing, and Home has no button to go on. So after `docker compose stop status`, delete the file `publish.json` in the store of the page, with a key that may do it. For Amazon S3:

```sh
$ aws s3 rm s3://acme-status/publish.json
```

The admin then publishes the page as it was at the upgrade. Everything after that is gone from the page and from the database: incidents, updates, subscribers. Write again what readers still need. Before you do this, keep a list of your subscribers with [`status subscribers export`](../commands/status-subscribers-export.md), if you have any.

If there is no such copy, the upgrade did not change the database. Then write the older version into `compose.yml` and run `docker compose up -d`.

The copy holds everything that the database holds. Delete it when you no longer want to go back:

```sh
$ docker compose exec status rm /state/status.sqlite.schema-1
```

## Move the page to another store

Do this when you change the provider, or when the store stays down.

1. [Make the new store](status-page-hosting.md#choose-a-store).
2. Publish the whole page there, with the new store's key for this one command:

   ```sh
   $ export STAINLEX_STATUS_S3_ENDPOINT=https://the-new-endpoint.example.com
   $ export STAINLEX_STATUS_S3_ACCESS_KEY_ID=AKIDEXAMPLE
   $ export STAINLEX_STATUS_S3_SECRET_ACCESS_KEY=the-secret-you-got
   ```

   In PowerShell:

   ```powershell
   $env:STAINLEX_STATUS_S3_ENDPOINT = "https://the-new-endpoint.example.com"
   $env:STAINLEX_STATUS_S3_ACCESS_KEY_ID = "AKIDEXAMPLE"
   $env:STAINLEX_STATUS_S3_SECRET_ACCESS_KEY = "the-secret-you-got"
   ```

   Then, in either of them:

   ```sh
   $ docker compose exec -e STAINLEX_STATUS_S3_ENDPOINT -e STAINLEX_STATUS_S3_ACCESS_KEY_ID -e STAINLEX_STATUS_S3_SECRET_ACCESS_KEY status stainlex status publish --to s3://acme-status-2
   ```

   Your logo and very old pages are copied from the page's present address. If that does not answer, the page is published without them, and the command says how many are missing. Run it again later.

   The command refuses an old copy of the database, because its page would lack what readers have. [Restore](#bring-a-backup-back) that copy first. It also refuses when it can read the page of today nowhere, since it cannot tell then. If you know that your database is the newest one, add `--allow-older`.
3. Point the page's name at the new store.
4. Write the new store into `publishTo` in `status.yml` and its key into `.env`. Then start the admin again:

   ```sh
   $ docker compose up -d --force-recreate status
   ```

## Look before you publish, and take everything out

[`status preview`](../commands/status-preview.md) writes the page to a folder and publishes nothing. [`status export`](../commands/status-export.md) prints everything as one JSON document:

```sh
$ docker compose exec -T status stainlex status export > status-export.json
```

In PowerShell, where `>` can change the letters of names:

```powershell
cmd /c "docker compose exec -T status stainlex status export > status-export.json"
```

It holds the names and email addresses of your team and of your subscribers, so keep it as you keep other personal data. `--without-subscribers` leaves the subscribers out. It is not a backup: no command reads it back.

## What is kept, and for how long

| What | Kept |
|---|---|
| Incidents, downtime, their updates, and uptime | For good, until you delete them |
| The change log: who changed what | 400 days. For longer, run `status export` now and then |
| Sessions | 7 days from the sign-in |
| Subscribers | Until they leave, or you delete them. Of somebody who is gone, only a keyed hash stays, so that neither an old import nor an old backup can bring them back |
| Sign-ups that nobody confirmed | 7 days |
| Addresses that refuse mail for good | 90 days |
| What was sent to whom | 30 days, and then only how many |
| Sign-in links | 15 minutes |
| Addresses of visitors to the admin, for the request limits | 24 hours, and only as a hash |
| API keys | Until the day that you chose, a year at most |
| Backups | The newest of each of the last 24 hours and of each of the last 14 days |
| Copies that `restore` or an upgrade left beside the database | Until you delete them |

For your privacy notice, and for a subscriber who asks, there is [what your status page keeps about people](status-page-privacy.md).

The public page sets no cookie and counts no readers. Your CDN or web server may keep a log of its own.

## See also

- [`status doctor`](../commands/status-doctor.md), [`status backup`](../commands/status-backup.md), [`status restore`](../commands/status-restore.md) and [`status publish`](../commands/status-publish.md)
- [Host your status page](status-page-hosting.md)
