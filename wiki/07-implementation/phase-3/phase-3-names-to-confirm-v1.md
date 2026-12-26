---
title: Phase 3 names to confirm (v1)
version: 1
status: draft 2026-12-27, pending the maintainer
milestone: M8 to M20
---

# Phase 3 names to confirm (v1)

The new names of phase 3 of **stainlex**, the open-source SDK generator with the full functionality of Stainless, that a
user meets or that are hard to change after 0.4.0 is on npm. **How to answer:** "all as recommended", or the numbers you
want changed. Names that Stainless chose (`mcp_server`, `execute`, `search_docs`, `tap_repo` and so on) are not here: stainlex
keeps them on purpose.

**Look at these six first.** They are permanent for a user, or I recommend a change: 1, 9, 13, 17, 26, 30.

## Commands and flags of stainlex

| # | Name | What it is | Alternative | Recommendation |
|---|---|---|---|---|
| 1 | `stainlex docs` | Writes the docs site, serves it and writes it again on each change | `stainlex docs dev` | Keep. But `docs` alone then never gets a second meaning; take `docs dev` if you expect `docs build` later |
| 2 | `stainlex mcp`, with `--allow read\|write\|remote`, `--toolsets`, `--cwd` | Serves the stainlex commands to a coding agent | `stainlex serve-mcp` | Keep |
| 3 | `stainlex explain <subject>` | Explains a diagnostic code or a config key | `stainlex describe` | Keep |
| 4 | `init --from`, `--api`; the same on `migrate` | The kind of project to import, and which API of it | `--source` | Keep |
| 5 | `sdks/<target>` | The default output folder that `init` writes | none | Keep |
| 6 | `github.com/<org>/<org>-go`, `https://api.example.com` | What `init` guesses for the Go module and for a missing server URL, each with a note | none | Keep |

## Config

| # | Name | What it is | Alternative | Recommendation |
|---|---|---|---|---|
| 7 | `targets.docs` | Turns the docs site on. The only config key that is stainlex's own | `targets.docs_site` | Keep |
| 8 | `https://stainlex.dev/schema/stainlex.json` | The schema's address, on line 1 of every `stainlex.yml` that `init` writes. It answered 404 on 2026-12-27 and must serve on the day of 0.4.0 | none | Keep |
| 9 | `<x>-go` gives `<x>-cli` | The CLI's repository, and so its module path and program name, when you set none. Permanent once a user publishes | Refuse, and ask for the name | Keep: `CLI/DerivedName` says so on every run |

## The generated MCP server

| # | Name | What it is | Alternative | Recommendation |
|---|---|---|---|---|
| 10 | `--host`, `--public-url`, `--allowed-origins` | Where the server listens over HTTP, its public address, which web pages may call it | none | Keep |
| 11 | `--max-code-runs` | How many programs of agents run at once | `--code-max-runs`, like the other `--code-` flags | Keep |
| 12 | `MCP_SERVER_<FLAG>` | The variable of every flag, such as `MCP_SERVER_DOCS_DIR` | none | Keep |
| 13 | `x-stainless-mcp-client-permissions` | The header with which an HTTP client narrows its permissions. **UNCONFIRMED:** formed after another name, not read from a Stainless source | `x-<api>-mcp-permissions` | Check it against a pinned README first; without proof, take a name that does not claim to be Stainless's |
| 14 | `bin/upload-release-assets`, `bin/check-npm-packages`, `bin/docker-tags`, `scripts/install-package`, `build --no-bundle`, `.github/workflows/docker-mcp.yml` | Scripts and a workflow in the SDK repository, on `m9/release` | none | Keep |
| 15 | `DOCKERHUB_USERNAME` (variable), `DOCKERHUB_TOKEN` (secret) | The Docker login of the release workflow, on `m9/release` | `DOCKER_USERNAME`, `DOCKER_TOKEN` | Keep |
| 16 | `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET`, `OAUTH_KV` | The Worker's secrets and its store | none | Keep |

## The generated CLI

| # | Name | What it is | Alternative | Recommendation |
|---|---|---|---|---|
| 17 | `--body-api-key`, `--query-api-key` | An API parameter named like a credential gets its place in front. Public in every CLI | `--param-api-key` | Keep |
| 18 | `scripts/link`, `scripts/unlink`, `scripts/run` | Build the CLI against a local Go SDK, undo that, run it | none | Keep |
| 19 | `stainlex-release-go-cli.yml` | The workflow to copy into a Go SDK that has a CLI | `stainlex-release-go-with-cli.yml` | Keep |
| 20 | `cli_path` | The action's name for the folder of the CLI's clone | `cli_repo_path` | Keep |
| 21 | `STAINLEX_RELEASE_TOKEN`, now in the CLI's repository too | The token of the release workflows | none | Keep |

## The docs site and the published spec

| # | Name | What it is | Alternative | Recommendation |
|---|---|---|---|---|
| 22 | `src/stainlex/` | The one folder of the site that stainlex owns | `src/generated/` | Keep |
| 23 | `src/stainlex/stainlex-files.json` | The record of what stainlex wrote | `manifest.json` | Keep (N5) |
| 24 | `stainlexDocs({ basePath, llmsTxt })` | The plugin in the user's `astro.config.mjs` | none | Keep |
| 25 | `stainlex:api` | The sidebar label that stands for the reference | none | Keep |
| 26 | `openapi.yml`, `openapi.with-transforms.yml`, `openapi.with-code-samples.yml` | The published specs. People will link to these addresses | `openapi.transformed.yml`, `openapi.samples.yml` | Keep |
| 27 | "Default", "Sub-resources", "Limits" | Words on the reference pages | none | Keep |

## Diagnostic codes

A user writes these into `ignore` lists and searches for them, so a change after 0.4.0 breaks something. All 40 are explained in
the [diagnostic system](../../02-spec/f04-diagnostics.md).

| # | Codes | Alternative | Recommendation |
|---|---|---|---|
| 28 | `Migration/NotMigrated`, `Migration/LeftoverStainlessFile`, `Init/OptionNotApplied` | none | Keep |
| 29 | `Import/`: `AmbiguousSource`, `ForeignAnnotationsUnread`, `Guessed`, `MissingValue`, `MultipleApis`, `NoEquivalent`, `NotImported`, `PartialMapping`, `SpecNotLocal`, `UnsupportedSourceFormat`, `UntranslatableOverlay` | none | Keep |
| 30 | `MCP/HiddenMethodReachable` | `MCP/HiddenMethodExposed` | Keep (N9): the method is hidden, and code can still reach it |
| 31 | `MCP/OAuthFlowUnusable`, `MCP/OAuthWithoutBearer`, `MCP/ToolNameChanged` | none | Keep |
| 32 | `CLI/`: `BinaryNameNotAllowed`, `CommandNameCollision`, `DerivedName`, `GoModulePathNotAllowed`, `GoModuleUnresolved`, `GoSdkVersionMismatch`, `GoVersionTooLow`, `HomebrewNotSigned`, `HomebrewTapInvalid` | none | Keep |
| 33 | `Release/CliNotBumped`, `Release/CliNotInstallable` | `Release/CliNotRaised` for the first | Keep |
| 34 | `Docs/`: `CodeSamplesNotWritten`, `DependencyOutdated`, `IntegrationMissing`, `OpenApiTargetMissing`, `RouteMissing`, `ScaffoldKept`, `SiteBuildFailed`, `SnippetParseFailed`, `SpecBundled` | none | Keep |
| 35 | `Build/DependencyFailed`, `Snippet/TypeCheckFailed` | none | Keep |
| 36 | Error codes `configFileMoved`, `revisionConfigNotFound`, and those of `stainlex mcp`: `mcpCwdInvalid`, `mcpToolsetUnknown`, `mcpToolInputInvalid`, `mcpToolNotServed`, `explainSubjectNotFound` | none | Keep |

The site's own `Docs/RouteCollision` is a message of the Astro plugin and not one of stainlex's diagnostics.

## Already confirmed

- `--allow-dirty` on `init` and `migrate`, in place of `--force` (N1, answered "fine").
- `configKeys`, a name inside the code (N3).
- On 2026-12-26 you confirmed "the names listed in the question". The decision log does not hold that list, so a name above may be
  one of them. If so, your earlier answer stands.

## Internal names

They can change at any time, so no answer is needed. I would change two: `McpAccess` to `McpAccessLevel`, and `omittedEffect` to
`effectWhenOmitted`. The others worth a look: `ISdkTargetWriter`, `documentedSchemas`, `otherResponses`, `otherMediaTypes`,
`responseEnvelopePointer`, `IOutputFile.isVerbatim`, `untransformedDocument`, `toolFilters`, `CliReleaseBumpService`,
`DependencyReleaseService`, `stripUrlCredentials`. Every name of `stainlex mcp` is in the [M11 list](m11-stainlex-mcp-names-to-confirm-v1.md).
