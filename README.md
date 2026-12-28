<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.png">
    <img alt="stainlex: every SDK, from one spec. TypeScript, Python and Go, open source." src="docs/assets/readme-banner-light.png" width="100%">
  </picture>
</p>

# stainlex: the open-source Stainless alternative

**An open-source SDK generator, compatible with Stainless. Point it at your OpenAPI spec and your existing
`stainless.yml`, and get idiomatic, publish-ready TypeScript, Python and Go SDKs.**

[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)
![Node 24](https://img.shields.io/badge/node-24-339933.svg)
![pnpm 11](https://img.shields.io/badge/pnpm-11-F69220.svg)
[![npm: @stainlex/cli](https://img.shields.io/npm/v/@stainlex/cli.svg)](https://www.npmjs.com/package/@stainlex/cli)

Stainless wound down its hosted SDK generator on 2026-05-18. Stainlex lets its customers keep generating,
regenerating and releasing their SDKs with no breaking change for their users. It runs locally and in
your own CI. It needs no account and sends no telemetry.

- **Your config carries over.** `stainlex init` renames `stainless.yml` to `stainlex.yml` and keeps every key.
  A key stainlex does not honour yet raises a diagnostic; nothing is silently ignored.
- **Your users see no break.** The generated public surface matches the last Stainless build, and the
  parity suite checks it against pinned Stainless-generated SDKs.
- **Your custom code survives.** `stainlex adopt` takes over an existing Stainless-generated repository,
  and every regeneration keeps the code you wrote by hand.
- **Your releases keep flowing.** Release PRs, changelogs and publishing run through your own CI, carrying
  on from your current version.

---

## Contents

- [Why stainlex](#why-stainlex)
- [How complete it is](#how-complete-it-is)
- [Compared with alternatives](#compared-with-alternatives)
- [Targets](#targets)
- [Quick start](#quick-start)
- [Docker](#docker)
- [Commands](#commands)
- [Migrating from Stainless](#migrating-from-stainless)
- [Migrating from Runscope](#migrating-from-runscope)
- [What every SDK includes](#what-every-sdk-includes)
- [Principles](#principles)
- [Project status](#project-status)
- [Verify a release](#verify-a-release)
- [Contributing](#contributing)
- [Licence](#licence)

## Why stainlex

Where stainlex excels. The detail, with evidence and limits, is in
[Where stainlex excels](wiki/00-orientation/where-stainlex-excels.md).

1. **Your `stainless.yml` becomes `stainlex.yml`, key for key.** The format is the same, so nothing is translated and
   the names, shapes and packaging your users depend on stay fixed. Every documented Stainless key is mapped, and a key
   stainlex can't honour yet is reported, never dropped.
2. **It adopts the repository you already have.** `stainlex adopt` takes over a Stainless-generated SDK repo, and
   `build --integrate` keeps your hand-written code through every regeneration. A conflict becomes one pull request.
   In ten regenerations each on three real SDKs, all 30 built and 0 lines of custom code were lost.
3. **Parity is measured, not claimed.** A parity suite compiles each pinned Stainless SDK's own tests against
   stainlex's output and diffs the public surface. 122 language-neutral conformance scenarios run against every
   runtime, on Node 20–24, Python 3.9–3.14 with Pydantic v1 and v2, and Go 1.22–1.27.
4. **The SDKs you generate are yours.** Stainlex is AGPL-3.0, but its
   [generated-output exception](LICENSE-EXCEPTION) licenses every SDK under your config's licence, or Apache-2.0.
   No copyleft on your SDK, and no licence token.
5. **Local-first.** It runs on your machine and in your CI, with your tokens. No account, no hosted service, no
   telemetry, no paid tier. Releases publish to npm (OIDC), PyPI (trusted publishing) and the Go module proxy.
6. **Deterministic and loud.** The same inputs give the same bytes. A problem is a diagnostic with a code, a
   location and usually a fix. A shape it can't generate is refused, never written broken.

## How complete it is

As of December 2026, counted from the 49 features in the [specification](wiki/02-spec/index.md):

| Measure | Done |
|---|---|
| Features built (every acceptance criterion passes) | **61%** (30 of 49) |
| Features working, including 8 with named phase 3 follow-ups | **78%** (38 of 49) |
| SDK languages | **3 of 8**: TypeScript, Python, Go |
| Roadmap phases | **2 of 6** |

**Next:**
- **Phase 3, in progress:** the command-line tool, the docs site, code samples, the published OpenAPI spec and Postman
  collections are built. The MCP servers and the API monitor are not finished.
- **Phase 4:** a self-hosted Studio and a VS Code language server.
- **Phase 5:** Java, Kotlin, Ruby, PHP and C#.
- **Phase 6:** Terraform and SQL.

## Compared with alternatives

The generators a Stainless customer most often weighs, against what a migration needs. These facts come from each
project's own material where available, as researched in the
[build-vs-buy record](wiki/06-decisions/build-vs-buy.md) and re-checked in November 2026. "Not documented" means
we found no statement either way. Corrections are welcome as an issue with a link to the vendor's page.

| Tool | Reads `stainless.yml` | Adopts repos, keeps custom code | Licence and hosting | Languages |
|---|---|---|---|---|
| **stainlex** | **Yes, unchanged** | **Yes** | AGPL-3.0, self-hosted; SDKs under your licence | TypeScript, Python, Go and a CLI; more planned |
| Stainless | The original format | Yes | Hosted; wound down 2026-05-18 | Many |
| Speakeasy | No (its own `gen.yaml`) | Not documented | Generator AGPL-3.0 since 2026-09; output AGPL-3.0 or a commercial licence | Many, including Terraform, CLI, MCP |
| Fern (Postman) | No | Not documented | Apache-2.0 repo, open core | TypeScript, Python, Go, Java, Ruby, C#, PHP |
| Scalar | Imports it | Not documented | Closed, hosted | TypeScript, Python, Go, Java, Kotlin, Ruby, CLI |
| liblab (Postman) | No | Not documented | Commercial, hosted | Many |
| APIMatic | Manual translation | Claimed; mechanism not documented | Commercial, hosted | Many |
| OpenAPI Generator | No | No | Apache-2.0 | 50+ |
| Cloudflare Forge | No | Not described | Apache-2.0 | CLI, docs, MCP; SDKs announced |
| stainful | Yes | No adoption flow | MIT | Python, TypeScript |

**Where others lead today:**
- **Language count:** OpenAPI Generator and the commercial tools support far more languages.
- **Terraform and MCP output:** Speakeasy ships both, and Forge ships MCP.
- **Hosted dashboards and docs portals:** the hosted tools have them.
- **Paid support:** the commercial vendors offer it.

Stainlex closes the first three in phases 3 to 6.

## Targets

| Target | Status |
|---|---|
| TypeScript | Built ([F21](wiki/02-spec/f21-typescript.md)) |
| Python | Built ([F22](wiki/02-spec/f22-python.md)) |
| Go (v1 and v2 surfaces) | Built ([F23](wiki/02-spec/f23-go.md)) |
| Command-line tool, on the Go SDK | Built ([guide](docs/targets/cli.md)) |
| MCP server | Built; its code tool has not had a security review yet ([guide](docs/targets/mcp-server.md)) |
| API docs site | Built ([guide](docs/guides/docs-site/index.md)) |
| Java, Kotlin, Ruby, PHP, C#, Terraform | Specified, planned for later phases ([spec index](wiki/02-spec/index.md)) |

## Quick start

Install the CLI from npm, or run it without installing:

```sh
npm i -g @stainlex/cli
npx @stainlex/cli --version
```

**Requirements:** Node 24. Building the Python or Go targets also needs Python with
[uv](https://docs.astral.sh/uv/), or Go. To work on stainlex itself, see [Contributing](#contributing).

A project is a directory with a `.stainlex/workspace.json`. That file names the spec, the config and where
each target is written:

```json
{
  "openapi_spec": "../openapi.yml",
  "stainless_config": "../stainlex.yml",
  "targets": { "typescript": { "output_path": "../out/typescript" } }
}
```

The config, `stainlex.yml`, has the format of a `stainless.yml`:

```yaml
organization: { name: acme, docs: https://docs.acme.example, contact: dev@acme.example }
environments: { production: https://api.acme.example }
client_settings:
  opts:
    api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  accounts:
    models: { account: Account }
    methods:
      retrieve: get /accounts/{account_id}
      create: post /accounts
targets:
  typescript: { package_name: acme }
```

Then, from that directory:

```sh
stainlex lint    # check the spec and config, write nothing
stainlex build   # generate every enabled target and run its checks
```

[`test/fixtures/acme/m0`](test/fixtures/acme/m0) is this example, ready to run. With no config yet,
`stainlex init` writes a first one guessed from your spec, or imports the Stainless, Fern, Speakeasy or Mintlify
project it finds.

`build` writes only to an `output_path` that holds nothing else ([F42](wiki/02-spec/f42-stainlex-cli.md)).
To regenerate into an SDK repository that has custom code in it, use `build --integrate`
([F37](wiki/02-spec/f37-custom-code-preservation.md)).

## Docker

The API monitor also ships as a container image that runs `stainlex monitor daemon`, with Deno for imported scripts
already inside:

```sh
docker pull ghcr.io/stainlexhq/stainlex-monitor:latest
docker run -d --env-file .env -v "$PWD/monitors:/work/monitors:ro" -v monitor-state:/state   ghcr.io/stainlexhq/stainlex-monitor:latest
```

The `.env` file holds the Slack webhook URL and the tokens your checks name. Never commit it. The
[monitor guide](docs/agents/monitor.md) covers the checks, and `docker/monitor/compose.example.yml` is the same run as
a Compose file. Check the image signature first with [Verify a release](#verify-a-release).

## Commands

| Command | What it does |
|---|---|
| `build` | Generate every enabled target and run its checks. `--integrate` regenerates into your SDK repository and keeps custom code; `--target` picks one target |
| `lint` | Load the config and spec and print diagnostics only |
| `init` | Write a first config guessed from the spec, never over an existing file ([F9](wiki/02-spec/f09-config-bootstrap.md)) |
| `migrate` | Report how every key of an existing `stainless.yml` and every spec extension is handled ([F46](wiki/02-spec/f46-stainless-migration.md)) |
| `adopt <repo>` | Take over a Stainless-generated SDK repository: regenerate its baseline, classify the drift, verify, and with `--push` publish it ([F46](wiki/02-spec/f46-stainless-migration.md)) |
| `diff <base> [head]` | Diff the SDK public surface between two revisions of the spec and config, flagging breaking changes ([F41](wiki/02-spec/f41-breaking-change-detection.md)) |
| `preview` | Show what the working tree changes against a base: diagnostics, SDK diff, breaking changes ([F40](wiki/02-spec/f40-preview-builds-and-ci.md)) |
| `release` | Show the release state of the repository ([F38](wiki/02-spec/f38-versioning-and-release.md)) |
| `conformance` | Run the runtime conformance scenarios against a target |
| `explain <subject>` | Explain a diagnostic code or a config key |
| `docs` | Write an API docs site and serve it while you write ([guide](docs/guides/docs-site/index.md)) |
| `mcp` | Serve these commands to a coding agent as MCP tools, read-only and offline by default ([guide](docs/agents/stainlex-mcp.md)) |
| `schema`, `spec`, `workspace` | Print the config JSON schema, print the transformed spec, create or show the workspace file |

Global options include `--format pretty|json|jsonl` and `--fail-on <severity>`. Run
`stainlex <command> --help` for the rest.

**In CI:** [`apps/action`](apps/action) is a GitHub Action with `build`, `preview` and `merge` modes. It
builds preview SDKs on pull requests, comments with the diff, and merges into your SDK repositories
([F40](wiki/02-spec/f40-preview-builds-and-ci.md)). It runs in your CI with your tokens.

## Migrating from Stainless

1. Run `stainlex migrate` beside your existing `stainless.yml` to see what moves and how each key is handled. It
   changes nothing.
2. Run `stainlex init`. It renames `stainless.yml` to `stainlex.yml`, the one config stainlex reads, and prints the
   commands that undo it. Commit the result.
3. Run `stainlex adopt <repo>` on each SDK repository. It regenerates the Stainless baseline, checks that
   the result matches, and commits the adoption with your custom code intact.
4. Swap Stainless's GitHub workflow for stainlex's action. The next release continues from your current
   version.

The full guide is in [Migration](wiki/04-migration/index.md). Already on stainlex 0.3 with a `stainless.yml`? See
[Upgrade to stainlex 0.4](docs/cli/upgrade-to-0.4.md).

## Migrating from Runscope

Moving Runscope API monitors to stainlex takes about ten minutes. Export your tests, run
`stainlex monitor import runscope export/*.json`, read the import report, set the environment variables it names,
and `stainlex monitor init --ci github` schedules the checks and posts failures to Slack. Secrets stay in
environment variables, never in files.

The step-by-step guide is in [Migrate from Runscope in 10 minutes](wiki/04-migration/runscope-migration-guide.md).

## What every SDK includes

- Retries, timeouts, pagination, streaming, file uploads and typed errors.
- Webhook verification and authentication from your security schemes.
- Generated tests and a mock server.
- A README, an `api.md` reference and a changelog.
- Automated release PRs and publishing workflows (npm, PyPI, the Go module proxy).

Coverage per target is tracked on each feature page. A few runtime features, such as Go's webhooks and
WebSockets, are planned for phase 3.

## Principles

Stainless compatibility is a contract · the public surface belongs to your users · deterministic output ·
idiomatic code per language · custom code is never lost · loud diagnostics with fixes · one runtime
contract for every target · local-first with no telemetry · editions, not surprises · no paywalls.
[Details](wiki/01-principles/principles.md).

## Project status

**Phase 2 is complete and signed off** ([D127](wiki/06-decisions/decision-log-phase-2-close.md),
signed 2026-12-09).

- **Phase 1:** the TypeScript target, the CLI and the conformance suite. Signed off with D96.
- **Phase 2:** the Python and Go targets, custom-code preservation, versioning and release, publishing,
  preview builds, breaking-change detection, `init`, `migrate` and `adopt`.

Items moved to phase 3 are listed on each feature page. The [roadmap](wiki/05-roadmap/build-order.md) gives
the build order.

## Verify a release

Every release is built by the `release.yml` workflow in GitHub Actions. Check what you download before you run it.

**The npm package.** In a project that has installed `@stainlex/cli`, check the registry signatures and the
provenance attestation:

```sh
npm audit signatures
```

**The monitor image.** It is signed keyless with cosign. Verify the signature of the release you pulled:

```sh
cosign verify ghcr.io/stainlexhq/stainlex-monitor:<version> \
  --certificate-identity "https://github.com/stainlexhq/stainlex/.github/workflows/release.yml@refs/tags/v<version>" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

**The release files.** Download `SHA256SUMS` and the files it lists from the GitHub Release, then check them:

```sh
sha256sum -c SHA256SUMS        # Linux
shasum -a 256 -c SHA256SUMS    # macOS
```

To report a vulnerability, see the [security policy](SECURITY.md).

## Contributing

Everything about the project lives in the [wiki](wiki/README.md): the specification, the Stainless reference
material, the decisions, and the implementation plans. Read these first:

1. [What we are building](wiki/00-orientation/what-we-are-building.md)
2. [Principles](wiki/01-principles/principles.md)
3. [Code conventions](wiki/07-implementation/conventions/code-conventions-v1.md) and
   [naming conventions](wiki/07-implementation/conventions/naming-conventions-v1.md)

**Which branch to open a pull request into:**

- Features and fixes go to **`develop`**. Branch from `develop` and open the PR there; `CI` must pass.
- Releases are cut from `develop` as `release/x.y`, which opens a PR into **`main`**. An urgent fix to a released
  version is a `hotfix/*` branch from `main` with a PR into `main`.
- `main` accepts pull requests only from `release/*`, `hotfix/*` and release-please's own branch. A PR into `main` from
  anywhere else fails the `Source branch` check. The decision is [D141](wiki/06-decisions/decision-log-phase-3.md).

**Development commands:**

| Command | What it runs |
|---|---|
| `pnpm check` | The full local gate: harness, lint, typecheck, build, toolchain check, unit and end-to-end tests |
| `pnpm seed:release-install` | Once per machine, online, before `pnpm check`: fetches the tarball install tests' npm packages and the pinned Deno archives, each by pinned hash |
| `pnpm test:parity` | The parity suite against pinned Stainless-generated SDKs |
| `pnpm check:matrix` | The runtime matrices (Node, Python × Pydantic, Go versions) |
| `pnpm wiki:serve` | The wiki as a browsable site at http://localhost:3100 |
| `python tools/verify-wiki.py` | Wiki links, indexes, page budgets and front-matter |

**Rules that never bend:**
- Every Stainless behaviour stainlex honours traces to a cited source. Anything unverified is marked
  UNCONFIRMED.
- Output is byte-for-byte deterministic.
- Custom code is never overwritten.
- No hosted service and no telemetry.

## Licence

Stainlex is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE).

**The SDKs it generates are yours.** Under the [generated-output exception](LICENSE-EXCEPTION), every file
stainlex writes into an SDK, including the runtime files it copies in, is licensed under the licence your
config names, or Apache-2.0 if it names none. The AGPL covers stainlex itself, not the SDKs you generate
with it or the programs that use them.

*Stainlex is an independent project. It is not affiliated with Stainless or Anthropic. "Stainless" is used
only to describe compatibility.*
