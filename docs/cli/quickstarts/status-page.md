---
title: Status page quickstart
description: "Set up a self-hosted status page with stainlex: try it on your laptop with Docker, then put the page in your own bucket and the admin on a small server."
order: 6
group: Quickstarts
---

# Status page quickstart

This quickstart has two parts. In the first you try a status page on your laptop, in about five minutes. In the second you put one online.

You need Docker with Compose 2.23.1 or newer. You do not need Node, and there is no account to make.

## Try it on your laptop

### 1. Write the files

Make an empty folder:

```sh
$ mkdir status-page
$ cd status-page
```

Run this in it:

```sh
$ docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
Wrote status.yml
Wrote compose.yml
Wrote .env
Wrote monitors/status-page.monitor.yml
```

In PowerShell:

```powershell
docker run --rm -v "${PWD}:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
```

### 2. Start it

Put your own email address in place of `ada@example.com`:

```sh
$ docker compose up -d --wait
$ docker compose exec status stainlex status sign-in-link --email ada@example.com
Open this address in a browser to sign in. Role: owner. It works once, for 15 minutes.
http://localhost:8480/sign-in/link/V6nB2nyOQT3R6qUFS9cUblqHOiucrd3uZle_T21KZlM
```

The first start also downloads the images. That can take a few minutes.

### 3. Publish the page

1. Open the link that you got, and press **Sign in**. **Do not use Safari for this.** It does not keep you signed in over plain `http`, not even on `localhost`. Your real admin has `https`, and works in Safari too.
2. Write the name of the page, and its components: what can fail in your service, one on each line, such as Website, API and Payments.
3. Press **Publish**.

Your page is at `http://localhost:8490`. If it is not there yet, wait a few seconds and reload.

To see what readers see when something breaks, press **Report a problem** in the admin, mark a component, write a message and press **Publish**. The page shows it in about a minute.

### 4. Remove it

This also deletes the page's database:

```sh
$ docker compose down --volumes
```

Then delete the folder.

## Put it online

**Read this first:** AI agents wrote the status page, automated tests check it, and no outside person has reviewed its security yet. [What to do until then](../guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet).

### 1. Get three things

Take none of them from a provider that your product runs on. Otherwise the page can fail together with the product.

| What | Such as |
|---|---|
| A bucket that people can read at the page's address, and a key that can write to it | `acme-status`, read at `status.example.com` |
| A small server with Docker, with ports 80 and 443 open | any virtual machine |
| A name for the admin that points at the server | `status-admin.example.net` |

[Host your status page](../guides/status-page-hosting.md) shows how to make the bucket at Cloudflare R2, Amazon S3 or Google Cloud Storage.

### 2. Write the files

On the server, in an empty folder:

```sh
$ docker run --rm -it --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init --page status.example.com --admin status-admin.example.net --store s3://acme-status
Endpoint of the store (press Enter for Amazon S3):
Access key ID (press Enter to use the standard AWS credentials of this server): AKIDEXAMPLE
Secret access key (it is not shown while you type):
Wrote status.yml
Wrote compose.yml
Wrote .env
Wrote monitors/status-page.monitor.yml
```

In PowerShell:

```powershell
docker run --rm -it -v "${PWD}:/work" ghcr.io/stainlexhq/stainlex-status init --page status.example.com --admin status-admin.example.net --store s3://acme-status
```

It asks for the store's key and tries the store. If the store cannot be used, it says why and writes nothing, so you can run it again. A warning about the page's address does not stop you: a new name can take an hour to work.

The key is in `.env`. Never commit that file.

### 3. Start it and publish

This is the same as on the laptop:

```sh
$ docker compose up -d --wait
$ docker compose exec status stainlex status sign-in-link --email ada@example.com
```

Open the link, name the page and its components, and press **Publish**. In about a minute the page is at your page's address.

## Next steps

- [Let your team sign in](../guides/status-page-sign-in.md) with Google, GitHub, Microsoft, Okta or a link by email.
- [Move from Atlassian Statuspage](migrate-from-statuspage.md) or [from Instatus](migrate-from-instatus.md), if your page is there today.
- Add a second owner under **People and keys**, so that you are not the only one who can let people in.
- Add your logo under **Look and settings**. It takes PNG, JPEG and WebP. If your logo is an SVG, open it in your drawing program and export a PNG at twice the size. There is also a place for your own CSS, header and footer.
- [Connect your monitor](../guides/status-page-monitor.md), so that a failing check prepares an incident.
- [Get alerts for the team](../guides/status-page-hosting.md#hear-of-trouble-yourself).
- [Set up backups](../guides/status-page-care.md#set-up-backups). There are none until you do.
- Write incidents from a script with [the API](../guides/status-page-api.md), or let [an agent](../../agents/status.md) do it.
- Read [the runbook for an outage](../guides/status-page-outage.md) before you need it, and print it.
- When something is wrong, run [`status doctor`](../commands/status-doctor.md) first.
- [`status init`](../commands/status-init.md) and [`status serve`](../commands/status-serve.md): every option and rule.

Readers can follow the page by RSS or Atom, under **Get updates**. They get no emails until you [set that up](../guides/status-page-email.md).
