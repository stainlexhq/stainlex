---
title: Host your status page
description: "Where to put a self-hosted stainlex status page: the bucket at Cloudflare R2, Amazon S3 or Google Cloud Storage, the domain and CDN in front, the store's keys, your monitor and your alerts."
order: 14
group: Status page guides
---

# Host your status page

A status page has two parts. The **page** is a set of plain files in a store, which readers open directly. The **admin** is a small server where your team writes. Readers never touch the admin, so the page stays up when the admin is down.

This guide covers where to put both, how to make the store, and what to connect. If you have not seen the page yet, start with the [quickstart](../quickstarts/status-page.md).

**What was run for real.** The commands of stainlex and Docker on this page were run on 2026-12-29, the ones for an `s3://` store against a stand-in for S3 on the same machine. Nothing was made at Cloudflare, Amazon or Google: those steps follow their documentation, read on the same day.

## The one rule

**Keep the page and its store away from your product.** Use another provider than the one your product runs on, and better another DNS zone too. If they share one, the outage that you want to tell people about can take the page down with it.

The same goes for the admin, so that you can write during an outage.

| If your product runs on | Put the page on | Put the admin on |
|---|---|---|
| Amazon Web Services | Cloudflare R2 | a virtual machine at a third provider |
| Google Cloud | Cloudflare R2, or Amazon S3 with CloudFront | a virtual machine at a third provider |
| Cloudflare, also as the CDN or DNS of your product | Amazon S3 with CloudFront | any virtual machine |

## Choose a store

| Store | `--store` and `publishTo` | Good to know |
|---|---|---|
| Cloudflare R2 | `s3://acme-status`, with an endpoint | The CDN and the certificate come with it |
| Amazon S3 | `s3://acme-status` | Needs CloudFront in front, for `https` at your own name |
| Another store with the S3 interface | `s3://acme-status`, with an endpoint | It must support conditional writes. `status init` tests that, and refuses a store that does not |
| Google Cloud Storage | `gs://acme-status` | Opens only on Google's machines, so the admin must run there too |
| A folder | `./page` | The page is on the same server as the admin, and goes down with it. Good for a try |

Use a bucket for the page alone. **Everything in it is public.** Never put your monitor's history or anything else in it.

The store must do four things. `status init` opens the page's address and says which of them is missing.

1. Let everybody read the files.
2. Show `index.html` at `/`. No other address needs a rule.
3. Pass on the `Cache-Control` header of each file. A change then reaches readers in about a minute, and a CDN can show the last copy for a day while the store is down.
4. Send `Access-Control-Allow-Origin: *`, so that your own site can read the status.

### Cloudflare R2

1. Make a bucket. In its **Settings**, under **Custom Domains**, add `status.example.com`. The domain must be [a zone in the same account](https://developers.cloudflare.com/r2/buckets/public-buckets/). Do not use the `r2.dev` address: Cloudflare limits its traffic and means it for development only.
2. In the same **Settings**, under **CORS Policy**, [add this](https://developers.cloudflare.com/r2/buckets/cors/):

   ```json
   [{ "AllowedOrigins": ["*"], "AllowedMethods": ["GET"] }]
   ```

3. Show `index.html` at `/` with a [URL rewrite rule](https://developers.cloudflare.com/rules/transform/url-rewrite/create-dashboard/). The request URL is `https://status.example.com/`, the target path is `/`, and it is rewritten to `/index.html`.
4. Cloudflare does not cache pages and JSON [by itself](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Add a [cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/) for the hostname: **Eligible for cache**, with the [edge TTL](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/) that uses the cache-control header if present.
5. Switch **Always Online** off for the domain. While it is on, Cloudflare [ignores the part of the header](https://developers.cloudflare.com/cache/concepts/cache-control/) that keeps the last copy when the store is down.
6. Make an [API token](https://developers.cloudflare.com/r2/api/tokens/) with **Object Read & Write** for this bucket alone. You get an access key ID, a secret access key and an endpoint such as `https://<account id>.r2.cloudflarestorage.com`. `status init` asks for all three.

### Amazon S3 with CloudFront

1. Make a bucket, and leave it private.
2. Make a CloudFront distribution with the bucket as its origin. Let it read the bucket through [origin access control](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html), which includes a bucket policy.
3. Set the [default root object](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DefaultRootObject.html) to `index.html`, without a slash.
4. Choose the managed cache policy [`CachingOptimized`](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html), which keeps to the `Cache-Control` of each file, and the managed response headers policy [`SimpleCORS`](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-response-headers-policies.html).
5. Add `status.example.com` as an alternate domain name, with a certificate from AWS Certificate Manager in [`us-east-1`](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html). Then point the name at the distribution.
6. Make a user with a key that may do this and nothing more:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::acme-status" },
       {
         "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::acme-status/*"
       }
     ]
   }
   ```

When `status init` asks for the endpoint, press Enter.

### Google Cloud Storage

There is no key for Cloud Storage. The admin uses the credentials that Google gives to its own machines, so it must run on a virtual machine at Google, and you cannot publish from a laptop. If that does not suit you, take R2 or S3.

1. Make a bucket, let `allUsers` read it, and set its main page to `index.html` and its error page to `404.html`.
2. Put an external Application Load Balancer with a certificate in front, and point `status.example.com` at it. [Google's guide](https://docs.cloud.google.com/storage/docs/hosting-static-website) has the steps and commands for this and the step before.
3. Allow `GET` from every origin in the [CORS configuration](https://docs.cloud.google.com/storage/docs/using-cors) of the bucket.
4. Give the service account of the virtual machine the role [Storage Object User](https://docs.cloud.google.com/storage/docs/access-control/iam-roles) on the bucket.

`status init` asks for no key with a `gs://` store.

### A folder on your server

With `--store ./page` and your two names, the proxy in `compose.yml` serves both the page and the admin, and gets the certificates for both:

```sh
$ docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init \
    --page status.example.com --admin status-admin.example.net --store ./page
```

One server is then all there is. When it is down, so is the page.

## The server and the admin's name

Any small Linux server with Docker Compose 2.23.1 or newer will do. The admin needs 256 MB of memory; the monitor and the proxy come on top.

- Point the admin's name at the server before you start. The proxy gets its certificate by itself, and for that ports 80 and 443 must be open.
- Browsers keep a session only over `https`. The one exception is `localhost`, where Safari does not do it either.
- If you put a CDN or another proxy in front of the admin, raise `trustedProxies` in `status.yml` by one. It counts the proxies in front, and `status init` writes `1` for its own.
- The database is in the volume `status-state` on this server. `docker compose down --volumes` deletes it.

[`status init`](../commands/status-init.md) writes the files, as the [quickstart](../quickstarts/status-page.md#put-it-online) shows.

## The store's keys

The keys are never in `status.yml`. They are in `.env` beside `compose.yml`, and each store has variables of its own:

| Store | Variables |
|---|---|
| The page's: `publishTo` | `STAINLEX_STATUS_S3_ENDPOINT`, `STAINLEX_STATUS_S3_ACCESS_KEY_ID`, `STAINLEX_STATUS_S3_SECRET_ACCESS_KEY` |
| The monitor's: `monitorHistory` | `STAINLEX_MONITOR_S3_ENDPOINT`, `STAINLEX_MONITOR_S3_ACCESS_KEY_ID`, `STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY` |

- The endpoint of the page's store is empty for Amazon S3. Set the ID and the secret of a key both, or neither. With neither, the standard AWS credentials are used.
- The monitor's key counts only together with an endpoint. For Amazon S3, that is the address of the bucket's region, such as `https://s3.eu-west-1.amazonaws.com`.
- `AWS_REGION` serves both stores. A monitor's history in an `s3://` store cannot be read without it. Write the region of the bucket if it is Amazon's, else `us-east-1`.

Keep a copy of the page's key where you can reach it when your company's sign-in is down.

## Change a setting

`status.yml` holds the settings of the host, and [`status schema`](../commands/status-schema.md) describes all of them. A secret is never written there. Write `"{{env.NAME}}"`, with the quotes, and put `NAME=…` into `.env`.

Then start the admin again:

```sh
$ docker compose up -d --force-recreate status
```

If a setting is wrong or its secret is missing, only that part is switched off. Home shows it, and the log says why:

```sh
$ docker compose logs status
error Status/SecretMissing /work/status.yml:11:50 signIn.github.clientSecret
  signIn.github.clientSecret reads the environment variable GITHUB_CLIENT_SECRET, which is not set. This switches off sign-in with GitHub, and nothing else. Set GITHUB_CLIENT_SECRET, or remove the setting.
The admin listens on port 8080. Open it at https://status-admin.example.net
```

**When you change `publicUrl`,** feed readers show the old entries as new once. The address of an incident is also its name in the feeds, and it begins with `publicUrl`.

## Connect your monitor

[`stainlex monitor`](../quickstarts/monitor.md) can tell the admin which checks fail. The admin reads the monitor's [history](monitor-history-and-dashboard.md) once a minute, and shows how each check is doing beside the component that it watches. It changes nothing on the page by itself.

**The monitor's history is never public.** It holds a file, the status feed, that names your checks and your hosts. Keep it in a private folder or bucket of its own, and never in the page's. The admin refuses a history that is inside the page's store.

### The monitor in your compose file

`compose.yml` runs a monitor already. Let it keep a history, and let the admin read it. Add this to `status.yml`:

```yaml
monitorHistory: /monitor
```

Add the marked lines to `compose.yml`:

```yaml
services:
  status:
    volumes:
      - ./status.yml:/work/status.yml:ro
      - status-state:/state
      - monitor-state:/monitor:ro # add this
  monitor:
    environment: # add this
      STAINLEX_MONITOR_HISTORY: /state # and this
```

Then start both again:

```sh
$ docker compose up -d
```

### A monitor that runs somewhere else

Name the store that its `--history` names, and give the admin a key that may only read it:

```yaml
monitorHistory: s3://acme-monitor
```

Several monitors make a list. The history can be in an S3 store, a store like it, Cloud Storage or a folder. **A history in Cloudflare D1 has no feed to read.** On Cloudflare Workers, [keep it in an R2 bucket](monitor-history-and-dashboard.md#choose-a-store) instead.

### Say which check watches what

In the admin, open a component. Under **Checks that watch this**, tick its checks and press **Save the checks**. If no checks are listed, wait a minute: the feed is written by the next run of the monitor and read once a minute. A monitor before stainlex 0.4.3 writes no feed.

## Hear of trouble yourself

Tell your team when a part of the status page stops working, by Slack, by email or both:

```yaml
teamAlerts:
  slackWebhook: "{{env.STATUS_SLACK_WEBHOOK_URL}}"
  email: [on-call@example.com]
email:
  smtpUrl: "{{env.SMTP_URL}}"
  from: Acme status <status@example.com>
heartbeatUrl: "{{env.STATUS_HEARTBEAT_URL}}"
```

- `email` says how mail is sent: to your team, and for [sign-in links](status-page-sign-in.md#a-link-by-email). `SMTP_URL` looks like `smtps://user:password@smtp.example.com`. The server must offer TLS. **No email goes to readers yet.**
- `heartbeatUrl` is called after each minute in which nothing failed. Use a service that tells you when the calls stop, because a server that is down cannot tell you itself.
- `status init` also wrote a check that opens the page once a minute. Add an [alert channel](monitor-alert-channels.md) in `monitors/config.yml` to hear of it.

Planned downtime starts and ends by itself at its planned times, unless you switch that off for it. Your team is told three hours before it starts. If its checks still fail at the planned end, it stays in progress and your team is asked. Your team is also reminded of an incident that stays open.

## When something fails

| What fails | What readers see | What you do |
|---|---|---|
| Your product | The page | Write an incident in the admin |
| The admin's server | The last page. After ten minutes it says that it may be out of date | Start the server again. The admin publishes when it starts |
| Your sign-in provider or your mail | No change | [Print a sign-in link on the server](status-page-sign-in.md#when-nothing-else-works) |
| The store takes no changes | The last page | Read the reason on Home. The admin tries again every minute |
| The store is down | The last copy of your CDN, if it has one, for up to a day | Wait, or move the page to another store, as below |
| The monitor | No change | Home says that its feed is missing or silent |

### Look at the page, or take everything out

Two of the [status commands](../commands/status.md) help here. Run them on the server:

- `status preview` writes the whole page to a folder and publishes nothing.
- `status export` prints everything that the database holds as JSON, without secrets.

### Move the page to another store

1. Make the new store, as above.
2. On the server, run `status publish` with the address and the key of the new store. Its page among the [status commands](../commands/status.md) has the line to type. It writes the whole page there. Old pages and images that the database cannot draw are copied from the page's present address. If that does not answer, the page is published all the same, and you can run the command again later.
3. Point the page's name at the new store.
4. Write the new store into `publishTo` and its key into `.env`, and [start the admin again](#change-a-setting).

## See also

- [Sign in to the status page admin](status-page-sign-in.md)
- [`status serve`](../commands/status-serve.md): what the server does by itself
- [stainlex status, a guide for AI agents](../../agents/status.md): the API
