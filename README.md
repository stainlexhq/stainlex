<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.svg">
    <img alt="stainlex: your API, ready for AI agents and developers." src="docs/assets/readme-banner-light.svg" width="100%">
  </picture>
</p>

# stainlex: the open-source OpenAPI toolkit

**From one OpenAPI spec, stainlex writes SDKs for TypeScript, Python and Go, an MCP server, a CLI and a docs site. It
monitors your API, and it publishes your status page.** It runs on your machine and in your CI, with no account and no
telemetry.

[![npm version](https://img.shields.io/npm/v/@stainlex/cli.svg)](https://www.npmjs.com/package/@stainlex/cli)
[![CI](https://github.com/stainlexhq/stainlex/actions/workflows/ci.yml/badge.svg?branch=main&event=workflow_dispatch)](https://github.com/stainlexhq/stainlex/actions/workflows/ci.yml)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](#licence)

[Website](https://stainlex.dev) · [Docs](https://stainlex.dev/docs) · [Quick start](#quick-start) · [Changelog](CHANGELOG.md) · [Discussions](https://github.com/stainlexhq/stainlex/discussions)

```sh
npx @stainlex/cli init    # beside your openapi.yml
```

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/one-spec-dark.svg">
    <img alt="On the left an OpenAPI spec with the endpoint GET /books/{id}. Lines lead from it to five products, each with the same endpoint: SDKs, client.books.retrieve; MCP server, the tool retrieve_books; CLI, bookshop books retrieve b1; docs site, the page Get a book; monitoring, a check that calls books.retrieve." src="docs/assets/one-spec-light.svg" width="100%">
  </picture>
</p>

## What you get

Real output, made from the small Bookshop spec of the [CLI guide](docs/targets/cli.md) with `GET /books/{id}` added. The
status page at the end is of an invented company.

**[SDKs](docs/targets/support-matrix.md) for TypeScript, Python and Go.** Typed clients with retries, paging, streaming, file
uploads, typed errors and webhook checks, each with tests and a README.

```ts
const client = new Bookshop();
for await (const book of client.books.list()) {
  console.log(book.title);
}
```

**[An MCP server](docs/targets/mcp-server.md).** An AI assistant such as Claude or Cursor can look your API up and call it. It
runs with Node, in Docker or as a Cloudflare Worker. With `--tools=all` it has one tool for each method:

```text
search_docs      Searches the API documentation
list_books       List the books
create_books     Add a book
retrieve_books   Get a book
```

> [!WARNING]
> The server's `execute` tool, which runs code that the assistant writes, **has not had its security review yet**. Until then,
> we recommend that you [turn it off](docs/targets/mcp-server.md#turn-off-the-code-tool).

**[A CLI](docs/targets/cli.md).** A Go program with one command for each method, for people, scripts and agents.

```console
$ bookshop books retrieve b1
{
  "id": "b1",
  "title": "Dune",
  "price": 9.5
}
```

**[A docs site](docs/guides/docs-site/index.md).** A page for each method, in every SDK language and in HTTP, beside your own
guides, with search and `llms.txt`. It is an Astro project that you own.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/docs-site-dark.webp">
    <img alt="A generated docs page, Get a book, with tabs for TypeScript, Python, Go and HTTP, the endpoint GET /books/{id} and the signature of client.books.retrieve." src="docs/assets/docs-site-light.webp" width="100%">
  </picture>
</p>

**[API monitoring](docs/cli/quickstarts/monitor.md).** Checks from the same spec, on a schedule in your CI, in Docker or
serverless, with alerts to Slack, email, PagerDuty or a webhook. This one caught a price that came back as text:

```console
$ stainlex monitor run
FAIL books (47 ms)
  books failed at step 1 of 2: books.list (attempt 1 of 1)
  • matchesSchema: at /data/0/price: expected number, got "9.50"
```

**[A status page](docs/cli/quickstarts/status-page.md).** It tells your users what works, what is broken and what is
planned. The page is plain files in your own storage, so it can stay up when your product is down. When checks keep
failing, the monitor prepares the text, and a person publishes it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/status-page-dark.webp">
    <img alt="A status page with the headline: Bank transfers and one more component are affected. Under it stand the incident Bank transfers are slow to confirm, the state of its two components, and three updates with their times." src="docs/assets/status-page-light.webp" width="100%">
  </picture>
</p>

Try it on your laptop, in an empty folder. You need Docker. The [quickstart](docs/cli/quickstarts/status-page.md) has the
command for Windows, and goes on from here:

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" \
  ghcr.io/stainlexhq/stainlex-status init --store ./page
```

Your users can get [status updates by email](docs/cli/guides/status-page-email.md), and one page can
[list the status pages of all your products](docs/cli/guides/status-page-hub.md). It sends no text messages, and it does not post to
Slack for your users yet.

AI agents wrote the status page, automated tests check it, and **no outside person has reviewed its security yet**. Read
[what to do until then](docs/cli/guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet) before you put its admin on the
internet. From version 0.6 on, its server stores the email addresses of your subscribers, and its backups keep them for up to 14 days
after somebody has left ([what is kept of whom](docs/cli/guides/status-page-privacy.md)).

## Quick start

You need [Node](https://nodejs.org) 24.18 or later and an OpenAPI spec. No spec at hand? Take this one:

```sh
curl -fsSLO https://raw.githubusercontent.com/stainlexhq/stainlex/main/test/fixtures/acme/m0/openapi.yml
```

Then, in the same folder:

```sh
npx @stainlex/cli init     # reads the spec and writes stainlex.yml
npx @stainlex/cli build    # writes a tested TypeScript SDK to sdks/typescript
```

For more than TypeScript, name each target the first time:

```sh
npx @stainlex/cli init --target typescript --target python --target go --target docs
```

Python needs [uv](https://docs.astral.sh/uv/), and Go needs [Go](https://go.dev/dl/). The guides above turn on the MCP server and
the CLI. To install the command, run `npm i -g @stainlex/cli`. [All commands](docs/cli/index.md) · [FAQ](docs/cli/faq.md)

## Why stainlex

- **One source.** SDKs, MCP server, CLI, docs site and API checks come from one spec and one config, so they change together.
- **Your code stays.** `build --integrate` keeps what you wrote by hand in an SDK. In ten regenerations of each of three real
  SDKs, all 30 built and no line of custom code was lost ([evidence](wiki/00-orientation/where-stainlex-excels.md)).
- **What it writes is yours,** under the licence you choose. The [output exception](LICENSE-EXCEPTION) says so.
- **It runs where you do.** Your own CI builds and publishes, to npm, PyPI and the Go module proxy.
- **It tells you what is wrong.** A problem has a code, a place and usually a fix. What stainlex cannot write, it refuses.
- **It is tested by behaviour.** Over 150 [scenarios](packages/conformance/scenarios) check what the generated code does.

## For coding agents

```sh
claude mcp add stainlex -- npx -y @stainlex/cli mcp
```

Claude Code can now check your spec, explain an error and compare two versions of your SDK. The tools change nothing and stay
offline unless you allow more. [Other clients and all tools](docs/cli/commands/mcp.md)

## Coming from Stainless, Fern, Speakeasy or Mintlify

```sh
npx @stainlex/cli migrate    # shows what would change, and changes nothing
npx @stainlex/cli init       # imports the project into stainlex.yml
```

`init` lists what it could not carry over, and prints the commands that undo it.

**A Stainless alternative that knows your config.** Stainless said in May 2026 that it is
[closing its hosted products](wiki/00-orientation/why-now.md). `init` renames `stainless.yml` to `stainlex.yml` and keeps its
keys, and `stainlex adopt` takes over your SDK repositories with their custom code.
[Move from Stainless](docs/cli/quickstarts/migrate-from-stainless.md). API tests in Runscope?
[Move those too](docs/cli/quickstarts/migrate-from-runscope.md).

**On Atlassian Statuspage?** [Move your page](docs/cli/quickstarts/migrate-from-statuspage.md) with its components, uptime,
incidents, templates and email subscribers. Nobody is sent anything by the move. Our page writes the same public JSON files, so tools
that read them at your own domain keep working. See [what is missing](https://stainlex.dev/statuspage-alternative) first.

**On Instatus?** [Move your page](docs/cli/quickstarts/migrate-from-instatus.md). Only what your public page shows comes over. Instatus does
not say who was added without being asked, so you decide whether your subscribers are kept or asked first.

## Comparison

From each tool's own pages, read on 28 December 2026. "Not listed" means that we did not find it there.

| | SDKs | MCP server for the API | CLI | Docs site | API monitoring | The generator |
|---|---|---|---|---|---|---|
| **stainlex** | 3 languages | Yes | Yes | Yes | Yes | Open source (AGPL-3.0), runs on your machine |
| [Speakeasy](https://www.speakeasy.com/docs) | 7 languages | Yes | Alpha | Not listed | [Contract tests](https://www.speakeasy.com/docs/sdks/sdk-contract-testing) | [Open source (AGPL-3.0)](https://github.com/speakeasy-api/openapi-generation); output AGPL-3.0 or with a commercial token |
| [Fern](https://buildwithfern.com/learn/home) | 9 languages | Yes, hosted | Early access | Yes | Not listed | [Apache-2.0 repository](https://github.com/fern-api/fern), marked as no longer maintained |
| [Scalar](https://scalar.com/products/sdk-generator) | 10 languages | [Yes, hosted](https://scalar.com/products/agent) | Yes | [Yes](https://scalar.com/products/docs) | Not listed | Licence not stated; the API reference is MIT |
| [OpenAPI Generator](https://openapi-generator.tech/docs/generators) | 82 client generators | Not listed | Bash client | HTML and Markdown | Not listed | Open source (Apache-2.0), runs on your machine |

**Choose another tool** when you need a language that stainlex does not write yet, a Terraform provider, a hosted dashboard or
paid support. [Correct a cell](https://github.com/stainlexhq/stainlex/issues/new).

## How complete it is

stainlex is young, and we count in the open. In version 0.6, of the 50 features in the [specification](wiki/02-spec/index.md):

| | Features | What they are |
|---|---:|---|
| **Done** | **30** | Every acceptance test passes. The core, the SDK runtime, Python, Go, the CLI, the docs site, `stainlex mcp`, code samples, Postman collections |
| **In use, not finished** | **11** | The TypeScript SDK, the MCP server, the monitor, the shared test suite, custom code, releases, publishing, previews, breaking changes, the move from Stainless, the status page. Each has open items on its page |
| **Not started** | **9** | SDKs in Java, Kotlin, Ruby, PHP and C#, a Terraform provider, a SQL extension, a self-hosted web app, an editor language server |

**Next:** security reviews by outside people, of `execute` and of the status page; then the web app and the language
server. [Roadmap](wiki/02-spec/index.md#by-build-phase)

## Verify a release

GitHub Actions builds every release. `npm audit signatures` checks the npm package in a project that has it installed, and
`sha256sum -c SHA256SUMS` checks the files of a [GitHub Release](https://github.com/stainlexhq/stainlex/releases). The images
`ghcr.io/stainlexhq/stainlex-monitor:latest` and `ghcr.io/stainlexhq/stainlex-status:latest` are signed.

<details>
<summary>Check an image with cosign 3 or later</summary>

```sh
cosign verify ghcr.io/stainlexhq/stainlex-monitor:<version> \
  --certificate-identity "https://github.com/stainlexhq/stainlex/.github/workflows/release.yml@refs/tags/v<version>" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

For the status page, write `stainlex-status` in place of `stainlex-monitor`.

</details>

## Contributing

Bug reports, specs that break stainlex and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), or ask in
[Discussions](https://github.com/stainlexhq/stainlex/discussions). To report a vulnerability, see the
[security policy](SECURITY.md). The full specification is in the [wiki](wiki/README.md).

## Licence

[GNU AGPL v3.0 or later](LICENSE). **What stainlex generates is yours:** it has the licence that your config names, or Apache-2.0
([output exception](LICENSE-EXCEPTION)).

*stainlex is an independent project. It is not affiliated with Stainless, Anthropic or any other company named here.*
