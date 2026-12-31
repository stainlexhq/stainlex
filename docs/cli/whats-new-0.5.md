---
title: What's new in stainlex 0.5
description: "stainlex 0.5.0: a self-hosted status page that stays up when its admin is down, a CLI that starts in under half a second, init that shares models correctly and starts new Go SDKs on version 2, and more API shapes for Python and Go."
order: 10
group: Reference
---

# What's new in stainlex 0.5

The main news is a **status page** that you run yourself. The rest is a faster CLI, a better `init`, and more API shapes that the Python and Go SDKs can write.

**Coming from 0.4?** You do not have to change anything to upgrade. Your `stainlex.yml` is read as before, and no command or flag was removed. There is no upgrade page, because no step is required. [What changes in your SDKs](#what-changes-in-your-generated-sdks) says what you will see the next time you build.

## A status page that you host yourself

A status page tells your readers what works, what does not and what is planned. Stainlex now writes one, and it replaces a service such as Atlassian Statuspage.

- **The page is plain files in a bucket.** It sits at Cloudflare R2, Amazon S3 or Google Cloud Storage, behind a CDN. Your readers never reach the admin.
- **The page stays up when the admin is down.** The admin is a small server that you run with Docker. If it stops, the page stays as it was, and an open page tells the reader after ten minutes that it may be out of date.
- **You can still post without the admin.** Any computer with the key of the store can open an incident, update it, and call off planned downtime with `--without-admin`. When the admin is back, it takes those changes in once.
- **The monitor drafts, you publish.** When a check of [`stainlex monitor`](guides/status-page-monitor.md) fails, the admin makes a draft and tells your team. One click publishes it with the true start time. A component can also be set to publish and resolve by itself.
- **Your team signs in with** Google, GitHub, Microsoft, Okta, any OpenID Connect provider, or a one-time link from the server when nothing else works.
- **There is an API** in the shapes of the Statuspage API, and a command for every call, so scripts and AI agents can use it.
- **Backups and restore** are commands, and so is a check of the whole set-up (`stainlex status doctor`). The care guide covers upgrades and the clean-up of old data.

Try it on your laptop in about five minutes. You need Docker and nothing else:

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
docker compose up -d --wait
```

In PowerShell:

```powershell
docker run --rm -v "${PWD}:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
docker compose up -d --wait
```

Guides: [Status page quickstart](quickstarts/status-page.md), [Host your status page](guides/status-page-hosting.md), [Sign in to the admin](guides/status-page-sign-in.md), [Connect the monitor](guides/status-page-monitor.md), [What to type when something is down](guides/status-page-outage.md), [Care and backups](guides/status-page-care.md) and [The API](guides/status-page-api.md). The commands start at [`stainlex status`](commands/status.md).

### What we tried, and what we did not

- **AI agents wrote the status page.** Automated tests check it.
- **No outside person has reviewed its security yet.** The review follows this release. Until it is done, let only your team reach the admin, through a VPN or an identity proxy. [How](guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet).
- **The page was checked by automated tests against WCAG 2.2 AA.** No person has tried it with a screen reader.
- **A real outage drill was held on 2026-12-30** with real providers: Google Cloud, Cloudflare R2, GitHub and Gmail. While the server was off, the page answered 340 of 340 requests. A server that was lost was back from its backup in 95 seconds. It was one drill, in a short version, and an agent did most of it.
- **It sends no email to subscribers yet.** Readers can read the page and its feeds, but they cannot subscribe by email.
- **It imports nothing from Statuspage yet.** You write your components and history again by hand.

Both gaps come with the next release. If you find a security problem, [report it in private](https://github.com/stainlexhq/stainlex/security).

## A CLI that starts faster

Every command used to load one 17 MB file. Now a command loads only what it needs. `stainlex --version` takes 0.4 seconds and 50 MB of memory, where it took 2.8 seconds and 290 MB. Builds and the monitor load their parts when they first need them.

One more change: if you upgrade stainlex while `stainlex mcp` or another long-running command is up, it now says "stainlex was replaced while it was running. Restart it." and exits with code 3. Before, it ended with "internal error: Cannot find module".

## `init` is better at your spec

- **Shared models.** `init` used to put a model that several resources use into `$shared`, but leave the models that one uses under a single resource. The next build then refused the config with `Model/SharedUsesUnshared`. It now moves those models to `$shared` too.
- **New Go SDKs start on version 2.** `init` writes `enable_v2: true` and prints a note about it. An SDK that starts on version 1 can leave it only by breaking its users. The same holds for a project that `init` or `migrate` imports from Fern or Speakeasy. An import from Stainless keeps what its config says.
- **No model is named like something the Go SDK uses.** A schema called `Error`, `File` or `Client` clashed with the Go SDK's own names, so neither the Go SDK nor the CLI built. With a Go target, `init` now names such a model `error_model`, `file_model` and so on.

A config that already exists is never changed by any of this. Run `init` again only on a new project.

## What changes in your generated SDKs

Nothing changes until you build again. Then you may see these. Review the diff before you publish, as always.

**Python**

| Your spec has | 0.4 | 0.5 |
|---|---|---|
| A string of the `date` format in a model, a response or a body field | The build refused the shape | A `date`, or `datetime.date` where a field is itself called `date` |
| A nullable `date` or `date-time` in a request | `None` could fall outside the annotation, and the date could not be sent | `None` stays inside the annotation, and a date is sent as its day |
| An optional header whose name has a hyphen, such as `Idempotency-Key` | The build refused the method | A method argument in snake_case (`idempotency_key`), sent under its own name |
| A field of `type: object` with nothing else | The build refused the shape | A field that holds any value |
| A model with a field named `datetime`, or a list header that was renamed | The module did not import, or the header was lost | Written correctly |

**Go**

| Your spec has | 0.4 | 0.5 |
|---|---|---|
| A model that holds itself, or an object that contains itself inline | Code that did not compile, on version 1 and version 2 | Written behind a pointer, and it compiles |
| An answer that combines a model with fields of its own; `float` and `uuid` formats; optional byte fields; an object with no described fields | Refused | Written |
| On version 2: a `date` string, a map of maps, a list of maps, a nullable enum, or a map of enum values in a JSON body | Refused | Written |
| A request model that holds an object, a list of objects or an enum of its own | Refused or not compiling | Written |
| Two models whose names clash | One model was left out | Both are written |

The [support matrix](../targets/support-matrix.md) now lists 57 refused shapes, not 58. One shape, `method.paramForm`, is gone from it, and `type.dateFormat` now applies only inside a map or a union.

**What to do**

- **Python:** build, read the diff of your models and of any request with a nullable date, and run your tests.
- **Go on version 1:** build and compile. Code that did not compile before now does.
- **Go, if you want version 2:** set `targets.go.options.enable_v2: true`. Code that uses the SDK then has to change, and users of a published SDK break. Do it only on a new major version of your SDK. New projects made by `init` start there already.
- **A generated CLI** is built on the Go SDK. It gets the same shapes. A command that uploads a file as `multipart/form-data` needs version 2, as before.

## Known limits

- **The status page** has no email to subscribers and no import from Statuspage yet. Its security has not been reviewed by a person, and nobody has tried it with a screen reader.
- **The MCP server's `execute` tool** has not had its security review yet. [Turn it off](../targets/mcp-server.md#turn-off-the-code-tool) until it has.
- **SDKs** are written in TypeScript, Python and Go only. The [support matrix](../targets/support-matrix.md) lists the shapes each target still refuses.
