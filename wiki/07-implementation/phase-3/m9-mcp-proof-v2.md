---
title: The M9 MCP server proof (v2)
version: 2
status: draft 2026-12-27, sign-off pending; blocked by the open sandbox review
milestone: M9
---

# The M9 MCP server proof (v2)

This page says what proves each acceptance criterion of [F31](../../02-spec/f31-mcp-server.md), the MCP server that stainlex
writes beside the TypeScript SDK, and what is **not** proven. It is version 2 because it follows version 2 of the plan and the
design, which are on the planning branch `docs/p3-plans-v2`. There is no version 1.

> **The code tool's sandbox and its request gate have NOT been reviewed.** Tasks 749 and 779, decision D195 on requests that
> code sends, and the scenario `mcp-second-host` await a review by a person. The tool `execute` must not ship before it.
> Nothing on this page is evidence that the sandbox or the gate holds.

**The runs:**
- **Linux:** CI run 52018282927 on `12f8b7928`, 2026-12-26, before tasks 740, 764 and 765. "Rest" is its job `E2E rest`. That job
  **ended red**: one MCP suite failed there, `mcp-package` for pnpm, and three suites of other milestones. The failures that name a
  cause are `ERR_PNPM_MISSING_TIME`: two suites had stripped the publish times from pnpm's shared cache, which `11ce96dcf` corrects.
  No CI run has shown that yet. Every other MCP suite passed.
- **Windows 11:** this branch, `m9/proof`, on 2026-12-27, for sections 2 to 4. Older runs are in the lanes' reports.

## 1. Acceptance

A scenario is a file in `packages/conformance/scenarios/mcp/`. `test/e2e/mcp-conformance.e2e.spec.ts` runs each over stdio and
over HTTP, with the MCP SDK's own client, against the compiled server. It passed on Linux (Rest: 3 of 3).

| # | Criterion | What proves it | State |
|---|---|---|---|
| 1 | A client lists exactly two tools | `mcp-list-tools` | proven |
| 1 | Code that calls `client.accounts.list()` gets the answer | `mcp-execute-list` | proven |
| 1 | A documentation search gives a result | `mcp-docs-hit`: the method searched for comes first | proven |
| 1 | "With networking disabled except to the API" | nothing: `mcp-second-host` is not written | **open: the review** |
| 2 | Code that names a method in `blocked_methods` is refused before it runs | `mcp-blocked-by-config`, for the config; `mcp-blocked-method`, for the flag. No program is started | proven |
| 2 | A request that reaches a blocked method without naming it is refused (D195) | specs exist and were written with the code; nobody has reviewed them | **open: the review** |
| 3 | Both tools off fails the build with `MCP/NoToolsEnabled` | `mcp-conformance.e2e`, `mcp-no-tools`; `mcp-build-check.e2e`: it is the only Error, and the SDK is written (R93) | proven |
| 4 | The server works over stdio and over HTTP | every scenario above, on both; `mcp-http-health`, `mcp-http-callers`; `mcp-server.e2e` (21 tests), `mcp-http.e2e` (28) | proven |
| 4 | `/.well-known/oauth-protected-resource` gives the configured metadata | `mcp-oauth-metadata`; `mcp-http-oauth.e2e` (22 tests) | proven |
| 5 | No generated file names a hosted Stainless service | `mcp-golden.spec.ts`, "names no hosted Stainless service": the whole SDK of each fixture of section 2, by the one list of banned names | Windows only |

Two scenarios each for petstore-v3, Spotify and Honcho (code that calls a method, and one endpoint tool) pass in the same suite.
There Honcho's target is renamed to `typescript`; the fixture of section 2 has it as published, `node`.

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

**The servers compile and start.** `mcp-build-check.e2e.spec.ts`, "compiles the server of the %s fixture and starts it", runs
`stainlex build` on each: all four passed
(Windows, 2026-12-27, 8 of 8 in the file, offline on a seeded npm cache). The Worker's own package is not compiled there.

**The same bytes twice.** The golden spec builds each fixture twice. `tools/hash-build-output.mjs` lists the four, so CI's job
`Determinism manifest` hashes them on Linux. Linux has not been compared with Windows yet. The goldens compare the server's part:
they were written on Windows, and CI's `Build and unit` reads them on Linux.

**Until `m9/release` is merged,** `spotify-full` has no Docker file and its build raises `Config/NotYetHonoured` for
`publish.docker`. Then the goldens have to be written again.

## 3. MCP Inspector

A run by hand on Windows, 2026-12-27, of `@modelcontextprotocol/inspector` 2.20.0 (published 2026-12-18), installed in a scratch
folder with `--ignore-scripts`. The server is the one of the fixture `spotify`, written by `stainlex build` and compiled.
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

The TypeScript output of the published CLI 0.3.0 and of this branch, file by file, on Windows, 2026-12-27:
55 fixtures without `mcp_server`, which are all of the determinism list's TypeScript fixtures but the one that `stainlex init`
sets up, and petstore-v3, Spotify and Honcho with the key taken out. No file was added or removed, and the same three files
changed in each. Every other file is the same, byte for byte.

| File | The change | Why |
|---|---|---|
| `src/internal/utils/log.ts` | More spellings of a secret are written as `***`: in headers, addresses, forms and nested bodies | The log-secrets fixes (`3f0d53886`, `495709c43`), for every SDK. Not of M9 |
| `src/client.ts` | The names to hide are kept apart for headers and queries, and the comment on `logLevel` says what is hidden | The same |
| `src/internal/parse.ts` | Calls the new function | The same |

That is the only intended change. 0.3.1, tagged and not on npm then, was not compared. `m9/release` also changes the publishing files
of every TypeScript SDK (R81, R89), so this has to run again after it is merged.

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
| R92, R93: a problem of the server never stops the SDK | `mcp-build-check`: a cold cache, a cache folder that cannot be made, both tools off. Windows only, as task 765 came after the Linux run |
| R81, R85, R89: how the packages are published | not here: `m9/release` |

## 6. What stays open

| What | Why | Who closes it |
|---|---|---|
| **The sandbox and the request gate** (749, 779, D195, `mcp-second-host`) | No person has reviewed them | A reviewer the maintainer names. `execute` does not ship before |
| Release with the SDK, the Docker image, two refusals, the guard (757, 758, 760, 761) | On `m9/release`, not merged | That branch; then the goldens and this page |
| Tasks 740, 764 and 765 on Linux | Written after the Linux run | The next CI run |
| `mcp-package` for pnpm on Linux | Red in the run above. `11ce96dcf` corrects the cause, and has not run in CI | The next CI run |
| Linux compared with Windows | Nothing does it by itself | `tools/compare-determinism.mjs` on CI's list and a Windows one |
| macOS; a deployed Worker; a real OAuth provider; a real browser | No test has run there | nobody yet |
| `build` does not check the Worker's own package | Only `mcp-worker.e2e` compiles it | accepted, and said in F31 |

**Not confirmed against Stainless.** The design's appendix lists these; none has new evidence:
- U-1: `scopes_supported` in the metadata. U-2: what `oauth_authorization_flow` does. U-3: where `instructions` goes.
- U-4: what `mcp: false` does to the code tool. U-6: the Worker's list of files. U-7: the time limit of a run.
- U-8: the section in the SDK's README. U-9: the default package name. U-10: when a caller must sign in.
- U-5 and U-13: which commit of a published server Stainless wrote. They change a citation, not the output.
- U-11, the code tool on Windows, belongs to the review; U-12, the Docker tag for Deno, belongs to 758.

## 7. The gate (task 776)

Prepared, not passed. The full suites are the controller's CI run on the integration tip.

| Line | Command or CI job | State |
|---|---|---|
| Harness, the support matrix check included | `pnpm harness`; CI `Harness, formatting and wiki` | green on Windows, 2026-12-27; open on the integration tip |
| TypeScript target, unit and process specs | `pnpm test`; CI `Build and unit` 1 to 3 | open: the CI run |
| TypeScript end to end | CI `E2E typescript-target` | open: the CI run |
| Conformance of the SDK | CI `E2E conformance` | open: the CI run |
| Conformance of the MCP server, and every `mcp-*` suite | CI `E2E rest` | open: the CI run; red last time |
| Determinism, Linux | CI `Determinism manifest` | open: the CI run |
| Determinism, Linux against Windows | `node tools/hash-build-output.mjs --out <folder> --os Windows`, then `node tools/compare-determinism.mjs <Linux list> <Windows list>` | not run |
| No MCP, no change | section 4 | done on Windows |
| **The sandbox suite of the design, part 2, section 7, on Windows and Linux, and its review** | tasks 749 and 779 | **open: blocks `execute`** |
| `m9/release` merged, goldens written again | `vitest run --project unit packages/core/src/services/mcp-golden.spec.ts -u` | open |
| This page complete | | open, until the lines above are closed |
