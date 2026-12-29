---
title: stainlex status init
description: "Set up a status page in this folder, never over a file."
order: 2
group: Status
---

# stainlex status init

<!-- generated:start -->
Set up a status page. Run it in an empty folder on the server that will run the admin. It asks for the store's key, tries the store and the page's address, and says what is wrong. Then it writes `status.yml`, `compose.yml`, `.env` and a monitor check for the page, and prints the one line that starts them. To try it on a laptop, run it with `--store ./page` alone. It never overwrites a file.

**Usage**

```sh
stainlex status init [flags]
```

**Flags**

- `--store <store>`

  where the page is published: s3://<bucket>, gs://<bucket>, or a folder in this one such as ./page

  Required

- `--page <host>`

  the host name of the page, such as status.example.com; may be left out with a folder

- `--admin <host>`

  the host name of the admin, such as status-admin.example.net; may be left out with a folder

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it asks for the key of your store. Run it in a terminal.
<!-- generated:end -->

## Before you start

You need three things, and none of them should be with a provider that your product uses:

1. A store: a bucket that people can read at the page's address, and a key that can write to it.
2. A small server with Docker Compose 2.23.1 or newer. Ports 80 and 443 are open.
3. A name for the admin that points at the server.

To try it on a laptop you need only Docker.

## Rules

- `--store` is always needed. `--page` and `--admin` are needed too, unless the store is a folder. A name is a host name alone, and the two must differ.
- With an `s3://` store it asks for the endpoint, the access key ID and the secret access key. The endpoint is empty for Amazon S3; Cloudflare R2 and others show it beside the key. The secret is not shown while you type.
- It asks nothing when `STAINLEX_STATUS_S3_ACCESS_KEY_ID` or `STAINLEX_STATUS_S3_SECRET_ACCESS_KEY` is set, or when there is no terminal. It then uses the variables, or else the standard AWS credentials.
- It tries the store before it writes anything. It creates, replaces, lists and deletes a test file. When the store cannot be used, nothing is written and you can run the same command again.
- It opens the page's address and looks for the store's `index.html` there. When there is none, it puts a test page there and deletes it again. A wrong address is a warning, because a new name can take a while to work. [`status doctor`](status-doctor.md) tests it again.
- A `gs://` store opens only on Google's machines, so it warns: you cannot publish from a laptop when the admin is down. An S3 or Cloudflare R2 store works from everywhere.
- A folder must be inside the current one, such as `./page`. Its address is not tried, because nothing serves it before the containers run.
- With a folder on Linux, `compose.yml` runs the admin as the user who ran `init`, who owns the folder. Nothing is written when that is user 1000, the one the image has already.
- It never overwrites a file. When one is there, nothing is asked and nothing is written.

It writes four files:

| File | Holds |
|---|---|
| `status.yml` | The two addresses, the store and `trustedProxies: 1`, for the proxy in `compose.yml`. No key. |
| `compose.yml` | The admin, the monitor and the proxy that gets the certificates. |
| `.env` | The keys and regions of the stores ([all variables](../environment.md#status-page)). The set of the page's store is filled in. The sets for the backups and for the monitor's history are empty until you need them. Never commit this file. |
| `monitors/status-page.monitor.yml` | A check that opens the page once a minute. Add an [alert channel](../guides/monitor-alert-channels.md) to be told when it fails. |

## Examples

Set up a page on a server, in an empty folder:

```sh
$ stainlex status init --page status.example.com --admin status-admin.example.net --store s3://acme-status
Endpoint of the store (press Enter for Amazon S3):
Access key ID (press Enter to use the standard AWS credentials of this server): AKIDEXAMPLE
Secret access key (it is not shown while you type):
Wrote status.yml
Wrote compose.yml
Wrote .env
Wrote monitors/status-page.monitor.yml

Now start it. Put your own email address in place of <your address>:

  docker compose up -d --wait && docker compose exec status stainlex status sign-in-link --email ada@example.com

It prints a link. Open it, name your page and its components, and press Publish. The page is then at https://status.example.com
```

The same with Docker alone, when the server has no Node:

```sh
docker run --rm -it --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init   --page status.example.com --admin status-admin.example.net --store s3://acme-status
```

Try it on a laptop. The admin is at `http://localhost:8480` and the page at `http://localhost:8490`:

```sh
$ stainlex status init --store ./page
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The files were written. There may be warnings. |
| 1 | The store cannot be used, half a key is set, a file is in the way, or you stopped at a question. Nothing was written. |
| 2 | Invalid usage: `--store` is missing, or an option cannot be used. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{plannedPaths, writtenPaths, diagnostics, isFailing, publicUrl, nextCommand}`. `nextCommand` is the line that starts the page, or `null` when nothing was written. No key is in it. The questions go to stderr.

## See also

- [`stainlex status`](status.md)
- [`stainlex status doctor`](status-doctor.md)
- [`stainlex status schema`](status-schema.md)
- [`monitor daemon`](monitor-daemon.md), which `compose.yml` runs
