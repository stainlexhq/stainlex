---
title: The M9 MCP server proof (v2)
version: 2
status: complete 2026-12-27 but for the open sandbox review
milestone: M9
---

# The M9 MCP server proof (v2)

This page says what proves each acceptance criterion of [F31](../../02-spec/f31-mcp-server.md), the MCP server that stainlex
writes beside the TypeScript SDK, and what is **not** proven. It is version 2 because it follows version 2 of the plan and the
design, which are on the planning branch `docs/p3-plans-v2`. There is no version 1.

> **The code tool's sandbox and its request gate have NOT been reviewed.** Tasks 749 and 779, decision D195 on requests that
> code sends, and the scenario `mcp-second-host` await a review by a person. On 2026-12-27 the maintainer decided to release
0.4.0 with the tool `execute` before that review. The docs say so, and recommend turning the tool off until then.
> Nothing on this page is evidence that the sandbox or the gate holds.

**The runs:**
- **Linux:** CI run 52027289501 on `11ce96dcf`, 2026-12-26, green 18 of 18. "Rest" is its job `E2E rest`, with every MCP
  end-to-end suite there was. It does not have tasks 757, 758, 760, 761 and 764.
- **The final runs,** with all of M9, both on `2945bd9b0`, 2026-12-27: Linux, CI
  [52128231028](https://github.com/stainlexhq/stainlex/actions/runs/52128231028), green in every job, and the same jobs on Windows,
  [52128219445](https://github.com/stainlexhq/stainlex/actions/runs/52128219445), green but for a time limit that
  stopped one test of `release-tarball` ([the M8 page](m8-common-proof-v2.md) has the details).
- **Windows 11:** this branch, `m9/proof`, on 2026-12-27, for sections 2 to 4, with `m9/release` merged where a section says
  so. Older runs are in the lanes' reports.

## 1. Acceptance

A scenario is a file in `packages/conformance/scenarios/mcp/`. `test/e2e/mcp-conformance.e2e.spec.ts` runs each over stdio and
over HTTP (`mcp-http-callers`, `mcp-http-health` and `mcp-oauth-metadata` over HTTP only), with the MCP SDK's own client,
against the compiled server. It passed on Linux (Rest: 3 of 3).

| # | Criterion | What proves it | State |
|---|---|---|---|
| 1 | A client lists exactly two tools | `mcp-list-tools` | proven |
| 1 | Code that calls `client.accounts.list()` gets the answer | `mcp-execute-list` | proven |
| 1 | A documentation search gives a result | `mcp-docs-hit`: the method searched for comes first | proven |
| 1 | "With networking disabled except to the API" | nothing: `mcp-second-host` is not written | **open: the review** |
| 2 | Code that names a method in `blocked_methods` is refused before it runs | `mcp-blocked-by-config`, for the config; `mcp-blocked-method`, for the flag. No program is started | proven |
| 2 | A request that reaches a blocked method without naming it is refused (D195) | specs exist and were written with the code; nobody has reviewed them | **open: the review** |
| 3 | Both tools off fails the build with `MCP/NoToolsEnabled` | `mcp-conformance.e2e`, `mcp-no-tools`; `mcp-build-check.e2e`: it is the only Error, and the SDK is written (R93) | proven |
| 4 | The server works over stdio and over HTTP | the scenarios above, on both but for the three named there; `mcp-http-health`, `mcp-http-callers`; `mcp-server.e2e` (21 tests), `mcp-http.e2e` (28) | proven |
| 4 | `/.well-known/oauth-protected-resource` gives the configured metadata | `mcp-oauth-metadata`; `mcp-http-oauth.e2e` (22 tests) | proven |
| 5 | No generated file names a hosted Stainless service | `mcp-golden.spec.ts`, "names no hosted Stainless service": the whole SDK of each fixture of section 2, by the one list of banned names; `mcp-determinism.spec.ts`: the same for four more configurations, and a planted name is found (task 761) | proven |

Two scenarios each for petstore-v3, Spotify and Honcho (code that calls a method, and one endpoint tool) pass in the same suite.
There Honcho's target is renamed to `typescript`; the fixture of section 2 has it as published, `node`.

**Release, Docker, refusals and guard** (`m9/release`). The older Linux run had none of it; the final runs have all of it but
Docker on Windows:

| Task | What proves it | State |
|---|---|---|
| 757: the server is released with the SDK | `m6-f39-publishing-mcp.e2e`: `bin/publish-npm` with the real npm and two stand-in registries, 45 of 45 with the F39 suite, by the build ledger. The golden of `honcho`: the workflow, its second job and the scripts | proven on both. Nothing was published to npm |
| 758: the Docker image | `mcp-docker-files.service.spec.ts`. `mcp-docker.e2e` builds both images and calls them over stdio and HTTP: 8 of 8 on Linux, in the final run. The golden of `spotify-full`. `mcp-readme.service.spec`: "gives a Docker command over HTTP only when the server starts with it" | proven on Linux, by `E2E mcp-docker`. GitHub's Windows machines cannot build it, so there the job skips. No image was pushed |
| 760: what cannot be built is refused | `mcp-shape-finder.service.spec.ts`: two methods with one tool name, a credential that no variable fills, an image without a name. Each leaves out the server or the part, and the SDK is written (R93) | proven on both |
| 761: no hosted name, the same bytes twice | `mcp-determinism.spec.ts`, four configurations | proven on both |

## 2. The pinned output

`test/fixtures/mcp/` has four projects, over the specs of `test/fixtures/openapi/`:

| Fixture | What it is for |
|---|---|
| `petstore-v3` | `mcp_server: true`; a key in a header, or OAuth |
| `spotify` | `mcp_server: true`; an OAuth token |
| `spotify-full` | the same with the Cloudflare Worker, the Docker image and the OAuth metadata and sign-in |
| `honcho` | Plastic Labs' configuration byte for byte: the target `node`, the name `@honcho-ai/mcp`, and `enable_all_resources`, which gives one Note |

Each `golden/` holds the files that are made from the API as text, the files that are copied from a template by hash
(`template-files.txt`), and the lines that the server adds or removes in the rest of the SDK (`sdk-changes.txt`).
`packages/core/src/services/mcp-golden.spec.ts` compares them. To rewrite them, run that file with `-u`, and read the diff.

**Each golden can fail.** One place was broken at a time (Windows):

| What was broken | What failed |
|---|---|
| A template of the server | all four |
| The order of the words in an endpoint tool's name | all four |
| One method is missing in the documentation index | all four |
| The heading of the server's section in the SDK's README | all four |
| The OAuth metadata is not written | `spotify-full` |
| The Worker is not written | `spotify-full` |
| A field of the MCP Registry's file | `honcho`, the only one with a production repository |
| A random value in one file | all four, and "is byte-identical in a second build" |
| A banned host in one file | all four, and "names no hosted Stainless service" |
| The release files do not know the server | `honcho`, the only one that is published to npm |
| The Docker image listens on its own address only | `spotify-full` |

**The servers compile and start.** `mcp-build-check.e2e.spec.ts`, "compiles the server of the %s fixture and starts it", runs
`stainlex build` on each: all four passed
(Windows, 2026-12-27, with `m9/release`, 8 of 8 in the file, offline on a seeded npm cache). The Worker's own package is not compiled there.

**The same bytes twice.** The golden spec builds each fixture twice. `tools/hash-build-output.mjs` lists the four, so CI's job
`Determinism manifest` hashes them on Linux and on Windows. **The two lists are the same,** by the Windows run's job
`Determinism, Windows against Linux`. The goldens compare the server's part:
they were written on Windows, and CI's `Build and unit` reads them on Linux.

**`m9/release` is in the goldens.** `publish.docker` raises no error any more: `spotify-full` builds with exit 0, and the test above
asserts it for all four.

## 3. MCP Inspector

A run by hand on Windows, 2026-12-27, of `@modelcontextprotocol/inspector` 2.20.0 (published 2026-12-18), installed in a scratch
folder with `--ignore-scripts`. The server is the one of the fixture `spotify`, written by `stainlex build` and compiled, before `m9/release` was merged.
That branch changed how the server stops on a signal, and its build scripts; no tool.
`<inspector>` is `inspector --cli node dist/index.js`.

| Command | Answer |
|---|---|
| `<inspector> --method tools/list` | `execute`, `search_docs`; exit 0 |
| `<inspector> --method tools/call --tool-name search_docs --tool-arg "query=list the tracks of an album" language=typescript` | ten results, `client.albums.tracks.list` first; exit 0 |
| `<inspector> --tools=all --method tools/list` | the two, and one tool for each of the 12 methods, `retrieve_albums` to `list_me_top_artists` |
| `<inspector> --tools=all --method tools/call --tool-name retrieve_albums --tool-arg id=4aawyAB9vmqN3uQ7FjRGTy` | the album's JSON, quoted with `> `; exit 0 |

The last call went to a small stand-in for the API on this machine (`SPOTIFY_BASE_URL`), with a made-up token. The stand-in got one
request, `GET /albums/4aawyAB9vmqN3uQ7FjRGTy`, with that token. The server's log showed `[redacted]` in its place. `execute` was
listed and not called.

## 4. An SDK without an MCP server

The TypeScript output of the published CLI 0.3.0 and of this branch with `m9/release`, file by file, on Windows, 2026-12-27:
55 fixtures without `mcp_server`, which are all of the determinism list's TypeScript fixtures but the one that `stainlex init`
sets up, and petstore-v3, Spotify and Honcho with the key taken out. No file was added or removed. The first four
files below changed in each, and the last two in Honcho, the one that is published to npm. Every other file is the same, byte for byte.

| File | The change | Why |
|---|---|---|
| `src/internal/utils/log.ts` | More spellings of a secret are written as `***`: in headers, addresses, forms and nested bodies | The log-secrets fixes (`3f0d53886`, `495709c43`), for every SDK. Not of M9 |
| `src/client.ts` | The names to hide are kept apart for headers and queries, and the comment on `logLevel` says what is hidden | The same |
| `src/internal/parse.ts` | Calls the new function | The same |
| `.github/workflows/ci.yml` | Node 24 in place of 20, three times | R81 |
| `.github/workflows/publish-npm.yml` | The same, once | R81 |
| `bin/publish-npm` | It decides who may see a new package, and fills in a missing `repository` | R81, R89 |

These are the intended changes. The last is also in 0.3.1, which was tagged and not on npm yet, and was not compared.

## 5. The rulings

The rulings R74 to R93 that touch the server. The suites are in `test/e2e/` and passed on Linux (Rest), unless a row says otherwise.

| Ruling | What holds it |
|---|---|
| R74: HTTP listens on this machine only; a caller's headers never change where requests go | `mcp-http`: "listens on this machine only, and says so", "never sends a request to an address that a caller names". `mcp-worker`: "refuses the headers that would change its settings (R74)" |
| R77: a caller's OAuth token is passed on to the API, and the server says so | `mcp-http-oauth`: "says at start that the API must check the token, and starts with the command of its README" |
| R78: a limited number of programs and calls at once | `mcp-http-limits`: "leaves one caller a place while another has more to do than there are places", "refuses at once when too many wait". `mcp-endpoint-tools`: "limits how many calls run at once, and leaves another caller a place (R78)" |
| R79: a token the API refuses is answered with 401 | `mcp-http-oauth`: "is answered with 401, so that the client signs in again", "never has a call repeated that may have changed something". `mcp-worker`: "asks the user again when the API refuses the credential (R79)" |
| R83: a filter leaves the code tool out unless it is named | `mcp-endpoint-tools`: "offers no code tool beside a filter, unless it is named (R83)". `mcp-options` and `mcp-worker` have their own |
| R87: the conformance driver does not test the sandbox | section 1, the open rows |
| R91: the Worker has no `agents` package and no Durable Object; `/mcp` and `/sse` speak Streamable HTTP | `mcp-worker`: "answers one message at a time, at /mcp and at /sse". The golden of `spotify-full` holds the Worker's `package.json` and `wrangler.jsonc` |
| R92, R93: a problem of the server never stops the SDK | `mcp-build-check`: a cold cache, a cache folder that cannot be made, both tools off. `mcp-shape-finder.service.spec.ts` has the refusals |
| R81, R85, R89, R94: who may see the packages, and where they go | `m6-f39-publishing-mcp.e2e` (task 757) |

## 6. What stays open

| What | Why | Who closes it |
|---|---|---|
| **The sandbox and the request gate** (749, 779, D195, `mcp-second-host`) | No person has reviewed them | A reviewer the maintainer names, after 0.4.0 |
| A real publish to npm, a pushed Docker image, an arm64 image | Only stand-ins were used | The first release |
| A deployed Worker with claude.ai, VS Code and Cursor | On 2026-12-27 a Worker of `petstore-v3` was deployed to Cloudflare and tried by hand. Claude Code 2.1.337 signed in through a real browser, and an agent used `search_docs` and a method's tool; with `?operation=read` it had no tool that writes. A client that registers itself: refused and allowed consent, `/mcp` and `/sse`, the filters, renewal and revocation. It found two faults, both fixed: the advice after an empty credential, and a build that refused the files `wrangler` leaves | The maintainer, in those apps |
| macOS; a real OAuth provider | No test has run there | nobody yet |
| `build` does not check the Worker's own package | Only `mcp-worker.e2e` compiles it | accepted, and said in F31 |

**Not confirmed against Stainless.** The design's appendix lists these; none has new evidence:
- U-1: `scopes_supported` in the metadata. U-2: what `oauth_authorization_flow` does. U-3: where `instructions` goes.
- U-4: what `mcp: false` does to the code tool. U-6: the Worker's list of files. U-7: the time limit of a run.
- U-8: the section in the SDK's README. U-9: the default package name. U-10: when a caller must sign in.
- U-5 and U-13: which commit of a published server Stainless wrote. They change a citation, not the output.
- U-11, the code tool on Windows, belongs to the review; U-12, the Docker tag for Deno, belongs to 758.

## 7. The gate (task 776)

Passed on 2026-12-27, but for the sandbox. "The final runs" are the two at the top of this page.

| Line | Command or CI job | State |
|---|---|---|
| Harness, the support matrix check included | `pnpm harness`; CI `Harness, formatting and wiki` | green in the final runs |
| TypeScript target, unit and process specs | `pnpm test`; CI `Build and unit` 1 to 3 | green in the final runs |
| TypeScript end to end | CI `E2E typescript-target` | green in the final runs |
| Conformance of the SDK | CI `E2E conformance` | green in the final runs |
| Conformance of the MCP server, and every `mcp-*` suite | CI `E2E rest` | green in the final runs |
| Determinism, Linux | CI `Determinism manifest` | green in the final runs |
| Determinism, Linux against Windows | The Windows run, `Determinism, Windows against Linux` | green, no difference |
| No MCP, no change | section 4 | done on Windows |
| **The sandbox suite of the design, part 2, section 7, on Windows and Linux, and its review** | tasks 749 and 779 | **open, after 0.4.0 by the maintainer's decision** |
| The Docker images | CI `E2E mcp-docker` | green on Linux, in the final run |
| `m9/release` merged, goldens written again | `vitest run --project unit packages/core/src/services/mcp-golden.spec.ts -u` | done, 2026-12-27 |
| This page complete | | done, but for the sandbox |
