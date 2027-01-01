---
title: Host your status page
description: "Where to put a self-hosted stainlex status page: the bucket at Cloudflare R2, Amazon S3 or Google Cloud Storage, the domain and CDN in front, the store's keys and your alerts."
order: 14
group: Guides
---

# Host your status page

A status page has two parts. The **page** is a set of plain files in a store, which readers open directly. The **admin** is a small server where your team writes. Readers never touch the admin, so the page stays up when the admin is down.

This guide covers where to put both, how to make the store, and what to connect. If you have not seen the page yet, start with the [quickstart](../quickstarts/status-page.md).

**What was run for real.** The commands of stainlex and Docker on this page were run on 2026-12-29, the ones for an `s3://` store against a stand-in for S3 on the same machine. The steps for Cloudflare R2 were done for real on 2026-12-30, on a server with 1 GB of memory. Nothing was made at Amazon or in Google Cloud Storage: those steps follow their documentation, read on 2026-12-29.

## The one rule

**Keep the page and its store away from your product.** Use another provider than the one your product runs on, and better another DNS zone too. If they share one, the outage that you want to tell people about can take the page down with it.

The same goes for the admin, so that you can write during an outage.

| If your product runs on | Put the page on | Put the admin on |
|---|---|---|
| Amazon Web Services | Cloudflare R2 | a virtual machine at a third provider |
| Google Cloud | Cloudflare R2, or Amazon S3 with CloudFront | a virtual machine at a third provider |
| Cloudflare, also as the CDN or DNS of your product | Amazon S3 with CloudFront | any virtual machine |

## Before you put the admin on the internet

AI agents wrote the code of the status page, automated tests check it, and **no outside person has reviewed its security yet**. Until somebody has, let only your team reach the admin, through a VPN or an identity proxy; your readers never need it.

**From version 0.6 on, the server also stores the addresses of your subscribers,** if you [set up emails](status-page-email.md) or import your page from [Statuspage](../quickstarts/migrate-from-statuspage.md) or [Instatus](../quickstarts/migrate-from-instatus.md). Its backups hold them too, for up to 14 days after somebody has left. The port where people confirm and leave must be open to the internet, also when the admin is not. If you do not want that before a review, leave `subscriberUrl` out and import nothing: readers can follow the page by RSS and Atom. [What is kept of whom](status-page-privacy.md).

If you find a security problem, [report it in private](https://github.com/stainlexhq/stainlex/security).

## Choose a store

| Store | `--store` and `publishTo` | Good to know |
|---|---|---|
| Cloudflare R2 | `s3://acme-status`, with an endpoint | The CDN and the certificate come with it |
| Amazon S3 | `s3://acme-status` | Needs CloudFront in front, for `https` at your own name |
| Another store with the S3 interface | `s3://acme-status`, with an endpoint | It must support conditional writes. `status init` tests that, and refuses a store that does not |
| Google Cloud Storage | `gs://acme-status` | Opens only on Google's machines, so the admin must run there too |
| A folder | `./page` | The page is on the same server as the admin, and goes down with it. Good for a try |

Use a bucket for the page alone. **Everything in it is public.** Never put your backups, your monitor's history or anything else in it.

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
4. Cloudflare does not cache pages and JSON [by itself](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Add a [cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/) for the hostname: **Eligible for cache**, with two [settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/):

   - **Edge TTL:** use the cache-control header if present, and bypass the cache if not. Otherwise Cloudflare keeps "not found" for three minutes, and somebody who opens a new incident too early does not see it.
   - **Browser TTL:** respect the origin. Otherwise Cloudflare tells browsers to keep the page for four hours, unless you changed that for the domain, and readers see old news.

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
$ docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init --page status.example.com --admin status-admin.example.net --store ./page
```

In PowerShell:

```powershell
docker run --rm -v "${PWD}:/work" ghcr.io/stainlexhq/stainlex-status init --page status.example.com --admin status-admin.example.net --store ./page
```

One server is then all there is. When it is down, so is the page.

## The server and the admin's name

Any small Linux server with Docker Compose 2.23.1 or newer will do. The admin needs 256 MB of memory; the monitor and the proxy come on top.

- Point the admin's name at the server before you start. The proxy gets its certificate by itself, and for that ports 80 and 443 must be open to the internet. If the admin is behind a VPN, give the proxy [a certificate of your own](https://caddyserver.com/docs/caddyfile/directives/tls) in `compose.yml`.
- Browsers keep a session only over `https`. The one exception is `localhost`, where Safari does not do it either.
- If you put a CDN, an identity proxy or another proxy in front of the one in `compose.yml`, [two settings change](#behind-a-cdn-or-another-proxy).
- The database is in the volume `status-state` on this server. `docker compose down --volumes` deletes it.

### Behind a CDN or another proxy

The server limits how often one address can try to sign in or sign up. Behind proxies it reads the address in the header `X-Forwarded-For`. The proxy in `compose.yml` is Caddy, and Caddy [ignores that header when it comes in](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults), because anybody can write it. So behind a CDN everybody seems to have the address of the CDN, until you do both of these:

1. In `compose.yml`, tell Caddy the addresses of your CDN with [`trusted_proxies`](https://caddyserver.com/docs/caddyfile/options#trusted-proxies). The lines stand first in the `content` of `caddyfile`, before the sites, and hold for all of them. `status init` writes them there as a comment:

   ```text
   {
     servers {
       trusted_proxies static 192.0.2.0/24 2001:db8::/32
     }
   }
   ```

   Put the ranges that your CDN publishes in place of these two: [Cloudflare](https://www.cloudflare.com/ips/), [CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/LocationsOfEdgeServers.html). For a proxy of your own, its address. Look at the list again now and then, because it changes.

2. In `status.yml`, raise `trustedProxies` by one. It counts the proxies in front, and `status init` writes `1` for its own.

Then start both again, and let [`status doctor`](../commands/status-doctor.md) look. It warns when fewer addresses arrive than `trustedProxies` counts:

```sh
$ docker compose up -d --force-recreate proxy status
$ docker compose exec status stainlex status doctor
```

**Never trust every address,** such as `0.0.0.0/0`. Then anybody can make up an address for each try, and no limit holds.

[`status init`](../commands/status-init.md) writes the files, as the [quickstart](../quickstarts/status-page.md#put-it-online) shows.

## The store's keys

The keys are never in `status.yml`. They are in `.env` beside `compose.yml`, and each store has variables of its own:

| Store | Setting | Its variables begin with |
|---|---|---|
| The page's | `publishTo` | `STAINLEX_STATUS_S3_` |
| The backups' | `backupTo` | `STAINLEX_STATUS_BACKUP_S3_` |
| The monitor's history | `monitorHistory` | `STAINLEX_MONITOR_S3_` |

Each set has an `ENDPOINT`, an `ACCESS_KEY_ID`, a `SECRET_ACCESS_KEY` and a `REGION`.

- The endpoint is empty for Amazon S3.
- Set the ID and the secret of a key both, or neither. With neither, the standard AWS credentials are used.
- The key of the monitor's history counts only together with an endpoint. For Amazon S3, that is the address of the bucket's region, such as `https://s3.eu-west-1.amazonaws.com`.
- You seldom need the region. [Environment](../environment.md#status-page) says when.

Give each store a key of its own, and let each key do only its own work.

Keep a copy of the page's key where you can reach it when this server and your company's sign-in are down.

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

- `email` says how mail is sent: to your team, and for [sign-in links](status-page-sign-in.md#a-link-by-email). `SMTP_URL` looks like `smtps://user:password@smtp.example.com`. The server must offer TLS.
- `email` also takes `replyTo`, where the answer to a message goes, and two limits for mail to subscribers: `perSecond`, the most messages in one second (10 without it), and `perDay`, how many your provider takes in a day. Half of `perDay` is the most sign-ups in a day. Ask your provider for both.
- `subscriberUrl` lets readers [sign up for status updates](#let-readers-sign-up-for-status-updates). It needs `email`.
- `heartbeatUrl` is called after each minute in which nothing failed. Use a service that tells you when the calls stop, because a server that is down cannot tell you itself.
- Your team also hears when somebody else changes the files of the page, when a second server publishes it, and when a change [without the admin](status-page-outage.md) gets on the page. If nobody of your team did it, give the store of `publishTo` a new key.
- `status init` also wrote a check that opens the page once a minute. Add an [alert channel](monitor-alert-channels.md) in `monitors/config.yml` to hear of it.

Planned downtime starts and ends by itself at its planned times, unless you switch that off for it. Your team is told three hours before it starts. If its checks still fail at the planned end, it stays in progress and your team is asked. Your team is also reminded of an incident that stays open.

## Let readers sign up for status updates

[Status updates by email](status-page-email.md) has all the steps, from the records in your DNS to what happens when an address refuses. This part is about the server.

The page is only files, so the form on it posts to your server, at an address of its own. Give `subscriberUrl` a host that is neither the page's nor the admin's:

```yaml
subscriberUrl: https://status-mail.example.net
```

Then let that host reach port 8081 of the server. With the proxy in `compose.yml`, point the name at the server and add this beside the admin's lines:

```text
https://status-mail.example.net {
  reverse_proxy status:8081
}
```

- This port must be public, also when the admin is behind a VPN. It has no sign-in and nothing of the admin.
- The form is under **Get updates** while both `subscriberUrl` and `email` are set and [a test email has passed](#switch-the-emails-on). A reader chooses the whole page or some components.
- Everybody gets the same answer, "Check your email", whether the address is on your list or not. The mail has a link to a page with a button, and nobody is on the list before that button is pressed. A sign-up that nobody confirms is deleted after 7 days.
- Whoever has confirmed and signs up again gets a mail with the link to their own page. There they change what they hear of, see and download what you keep about them, and leave.
- Leaving takes one click, in the mail program or on a page. It deletes the address, and only a keyed hash stays, so that no old list brings the person back. Your backups still have the address for up to 14 days: say so in [your privacy notice](status-page-privacy.md#for-your-privacy-notice).
- **Keep `subscriberUrl` and its proxy lines, even when you switch email off.** The links in old emails lead there, and people must always be able to leave.
- With each subscriber you keep when, where and to which words they agreed. No IP address is kept with them.
- Nobody can use the form to flood strangers. One address gets at most one such mail in 10 minutes and three in 24 hours; what stands behind a `+` in it makes no difference to the count. One network can send ten forms an hour. After 500 sign-ups in an hour the form pauses until the hour is over, and your team is told by its [alert channels](#hear-of-trouble-yourself).
- **In one day the form takes half as many sign-ups as `perDay` in `email` says, and 50 without it.** So there are emails left for your incidents. Then the form pauses until 24 hours after the first of them, and your team is told once. If more readers sign up, write `perDay` into `status.yml`. Once half of these sign-ups are used, news of an incident goes out before the emails that ask to confirm.
- **Set `trustedProxies` to the number of proxies in front of the server.** With 0 behind a proxy, all readers share the ten forms of one network, and so they do [behind a CDN](#behind-a-cdn-or-another-proxy) that your own proxy does not know.
- When the server is down, the form says so and names the RSS and Atom feeds, which need no server.

### Switch the emails on

Until one test email has passed, no status updates go out by email, and the page has no sign-up: **Get updates** shows the feeds alone. An owner does it once, in the admin under **Subscribers**, **The test email**:

1. Send a test email to your own address. Gmail and Outlook show what is needed.
2. Copy the headers of the email that arrives. The screen says where your mail program has them.
3. Paste them, and press **Check it**. If something is wrong, the screen says what, and what to do.

The test shows that your provider signs the two headers by which people leave with one click. Gmail and other mail programs ignore them without that signature (DKIM). When you change `from` or the mail server, send another test: until it has passed the form is gone again. Whoever is signed up stays so, and the links to confirm, change and leave always work.

### See who is signed up

The admin has them under **Subscribers**. Everybody on your team sees how many there are and how many emails wait. Only an owner sees who they are, and can:

- find one by a part of the address, see what you keep about them, download it, and delete them;
- put back an address that refused an email, once it works again;
- download everybody as CSV or JSON.

For all of this an owner must have signed in within the last hour. When your email provider takes nothing, the screen says since when, why, and when the server tries again. On the server, [`status subscribers`](../commands/status-subscribers.md) exports and deletes too, and [imports a list](../commands/status-subscribers-import.md) from another program. A whole page comes over from Atlassian Statuspage under **Import** in the admin, or with [`status import statuspage`](../commands/status-import-statuspage.md); from Instatus with [`status import instatus`](../commands/status-import-instatus.md). The [API](status-page-api.md) lists, adds, changes and deletes subscribers, for a key with the scope Admin; whoever it adds is asked to confirm.

## When something is wrong

Run [`status doctor`](../commands/status-doctor.md) on the server. It checks the settings, the stores, the page's address, the admin and the monitor, and gives you one next step for each thing that is wrong:

```sh
$ docker compose exec status stainlex status doctor
```

[Look after your status page](status-page-care.md) has the rest: what each failure means for readers, backups, upgrades, and moving the page to another store.

## See also

- [Status updates by email](status-page-email.md), and [what your status page keeps about people](status-page-privacy.md)
- [Move from Atlassian Statuspage](../quickstarts/migrate-from-statuspage.md), or [from Instatus](../quickstarts/migrate-from-instatus.md)
- [List other status pages on yours](status-page-hub.md): one page for many products
- [From a failing check to an incident](status-page-monitor.md): connect your monitor
- [Sign in to the status page admin](status-page-sign-in.md)
- [`status serve`](../commands/status-serve.md): what the server does by itself
- [The status page API](status-page-api.md), and [stainlex status, a guide for AI agents](../../agents/status.md)
