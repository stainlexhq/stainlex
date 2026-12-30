---
title: The outage drill for Preview, its preparation (v1)
version: 1
status: written 2026-12-30, not yet done
milestone: M24
---

# The outage drill for Preview, its preparation (v1)

This page is for **the agent** that prepares the [outage drill](preview-drill-v1.md) (task 1778) of the **stainlex status page**
([F50](../../02-spec/f50-status-page.md)). Stainlex is an open-source SDK generator, and the status page tells the readers of a team what is broken.
The person has made the accounts of the drill's §1, and their keys are in `drill.env`. `example.com` stands for their domain. Print no key.

## 1. What to do

It takes about an hour, most of it waiting. **It must be done the day before,** because
step 9 of the drill puts back "yesterday's backup".

All files are in a folder `drill` on the server, and nothing of it is in the repository.

1. **Build what is released later.** Neither the npm package nor the image with the status page is public yet. On the commit to
   be proved, `pnpm install --frozen-lockfile && pnpm build && pnpm pack:cli`. Then build both images as `docker/status/Dockerfile`
   and `docker/monitor/Dockerfile` say, as `stainlex-status:drill` and `stainlex-monitor:drill`, for `linux/amd64`. Bring them over
   with `docker save … | ssh … docker load`.
2. **Install the tarball on the laptop,** in a folder of its own beside `drill.env`, so that a stainlex that is there stays as it is:
   `npm install --prefix ./cli ./stainlex-cli-<version>.tgz`. In these pages `stainlex` stands for what `npx @stainlex/cli` will be. Here it is
   `cli/node_modules/.bin/stainlex`: put that folder first in the `PATH` of each terminal of the drill.
3. **Try the store with many writers at once,** once for `drill-page` and once for `drill-spare`, each with its own key:
   `node tools/try-status-store.mjs drill-page`. All three lines must say `ok`. **If one says FAILED, there is no drill**: publishing
   rests on this. Write a task.
4. **Write the files on the server** with `docker run --rm -it … stainlex-status:drill init --page drill-status.example.com --admin
   drill-admin.example.com --store s3://drill-page`, as the [quickstart](../../../docs/cli/quickstarts/status-page.md) does.
   It must print no warning. A warning about `/` means that rule A5 does not work: note it, since the guide rests on it.
5. **Add the settings and the test shop** ([§2](#2-the-files)), then `docker compose up -d --wait`.
6. **Make the page:** a sign-in link for the person's address, the one that is **primary and verified on GitHub**, so that step 1 of the drill finds them by it. Then the set-up. The name is `Drill`,
   the components are `Website`, `Payments API` and `Webhooks`. On the component `Website`, tick the check `shop`.
7. **Make an API key** with the scope "Write" under "People and keys", for the agent.
8. **Run the doctor:** `docker compose exec status stainlex status doctor`. No error may be left. Three remarks are fine: Always Online, no
   drill yet, and a DNS provider that the page and the admin share with what the monitor calls.
9. **Make the backup of yesterday:** `docker compose exec status stainlex status backup`. Note its name, **fetch it at once and keep it**,
   since a newer one of the same hour takes its place. It must be in `drill-backup`, and
   `curl https://drill-status.example.com/<its name>` must answer 404.
10. **After the backup,** add an incident through the API and resolve it, with the title `Written after the backup`. Step 9 of the drill looks for it.
11. **Move a page while the old one is down.** In an empty folder on the laptop, with the backup and the key of `drill-spare`:

    ```sh
    printf 'publicUrl: https://not-there.example.com\npublishTo: s3://drill-page\n' > status.yml
    stainlex status publish --to s3://drill-spare --state ./backup.sqlite
    stainlex status publish --to s3://drill-spare --state ./backup.sqlite --allow-older
    ```

    The address answers nobody, and this key cannot read `drill-page`: so to the command the old page is down. The first line
    must refuse and name `--allow-older`. The second must publish, and warn with `Status/OldPagesMissing`.
    **If one key reaches all buckets,** as on 2026-12-30, the command can read `drill-page` after all. Then block every call to that bucket for
    this one process, with a file that `node --import` loads and that ends such a request with `ECONNREFUSED`.
12. **Start the clock** on the laptop, and leave it running: `node tools/watch-status-page.mjs https://drill-status.example.com | tee
    drill.log`. It prints a line with the time whenever readers see something new. So nobody needs a stopwatch.

**A machine with 1 GB of memory is enough,** if it has swap. Measured on 2026-12-30 on a Google Cloud e2-micro (1 GB, Ubuntu 24.04, Docker 29, with
2 GB of swap), with a page of three components in a folder: the peaks of the containers, what they read from the disk included, were 194 MB for
the admin, 164 MB for the monitor and 36 MB for the proxy. All in all 390 to 430 MB stayed free, and with swap off and the doctor running beside them at
least 310 MB. Nothing was killed. After a restart of the machine the admin was healthy 49 seconds after the boot.

| What the agent measured | Time | Result |
|---|---|---|
| 3. Many writers at once, `drill-page` | | |
| 3. The same, `drill-spare` | | |
| 4. `/` shows the page on R2 | | |
| 8. The doctor | | |
| 9. A backup in a real store, and nobody else can read it | | |
| 11. Moved while the old page was down | | |
| From "Post update" to the page behind the CDN, three times | | |

## 2. The files

`compose.override.yml`, beside the `compose.yml` that `init` wrote. Compose reads it by itself:

```yaml
services:
  status:
    image: stainlex-status:drill
    pull_policy: never
    volumes:
      - monitor-state:/monitor:ro
  monitor:
    image: stainlex-monitor:drill
    pull_policy: never
    environment:
      STAINLEX_MONITOR_HISTORY: /state
  shop: # The small service that fails in step 2.
    image: caddy:2
    command: caddy respond --listen :80 "The shop is open"
    restart: unless-stopped
```

`block-github.yml`. With it the admin cannot reach GitHub, while your phone still can:

```yaml
services:
  status:
    extra_hosts:
      - 'github.com:127.0.0.1'
      - 'api.github.com:127.0.0.1'
```

`monitors/shop.monitor.yml`:

```yaml
name: shop
description: The test shop of the drill answers.
schedule: { every: 1m }
steps:
  - name: open the shop
    request: { method: GET, url: 'http://shop/' }
    assert: [{ source: status, is: equals, value: 200 }]
```

At the end of `status.yml`, with the secrets of `drill.env` in `.env` under these names, and the key of `drill-backup` in the three
`STAINLEX_STATUS_BACKUP_S3_` variables:

```yaml
monitorHistory: /monitor
backupTo: s3://drill-backup/status
teamAlerts:
  email: [you@example.com]
email:
  smtpUrl: '{{env.SMTP_URL}}'
  from: Drill <you@example.com>
signIn:
  github:
    organisation: your-organisation
    clientId: '…'
    clientSecret: '{{env.GITHUB_CLIENT_SECRET}}'
```
