---
title: M11 design appendix (v2) — effect table, install lines, competitors, evidence, F47 crosswalk
version: 2
status: draft 2026-12-24, revised 2026-12-25 after the challenge round, with the M11 design v2
milestone: M11
---

# M11 design appendix (v2)

This appendix belongs to the [M11 design v2](m11-stainlex-mcp-design-v2.md) for **stainlex**, the open-source SDK
generator with the full functionality of Stainless and native `stainless.yml` migration. It holds the tables the design
cites: §A gives the effect of each command and option, §B the install lines, §C the competitor comparison, §D the
evidence, and §E the F47 crosswalk.

## §A Effects (the rows task 842 writes into `cliCommandGroups`, failing closed)

These come from the commands registered at `fa15b4b18` (`docs/cli/commands/*.md`). Any network I/O is `remote` (D212),
and fail closed means `remote` wherever the docs do not rule network out. Task 842 audits each row against the code
and may *lower* a row only with code evidence plus a passing empty-cache egress case (task 853). Every option not
listed here is classified `read` in the per-option golden list. An option missing from that list fails the spec and
is unservable at runtime.

| Command | Toolset | Base | Option effects | Omitted effects (forced below `remote`) |
|---|---|---|---|---|
| `init` | get-started | write | — | — |
| `lint` | get-started | read | `--fix` write; `--watch` unservable | — |
| `schema` | get-started | read | — | — |
| `spec` | get-started | read | — | — |
| `explain` (new) | get-started | read | — | — |
| `build` | build-and-release | write | `--integrate`, `--push`, `--resume`, `--config-branch` unservable | `--offline` absent → remote (uv venv, pyright, Go modules) |
| `preview` | build-and-release | remote (fail closed: it builds and may install check environments; it has no `--offline`) | `--watch` unservable | — |
| `diff` | build-and-release | read | — | `--offline` absent → remote (`diff --breaking` installs) |
| `release status` | build-and-release | read | — | — |
| `migrate` | migrate | read | `--write`, `--out` write | — |
| `adopt` | migrate | remote (clones `<repo>`, may fetch) | `--push`, `--rollback` remote | — |
| `workspace init` | migrate | write | — | — |
| `workspace status` | migrate | read | — | — |
| `conformance` | test | write | — | `--offline` absent → remote (installs dependencies) |
| `monitor setup` | monitor | remote (downloads Deno from github.com and npm) | — | — |
| `monitor import runscope` | monitor | write | `--bucket` remote | — |
| `monitor generate` | monitor | write | — | — |
| `monitor run` | monitor | remote (calls your API, posts to Slack) | — | — |
| `monitor daemon`, `monitor serve` | monitor | unservable (they run until interrupted) | — | — |
| `monitor init`, `monitor bundle` | monitor | write | — | — |
| `monitor explain`, `monitor schema` | monitor | read | — | — |
| `monitor dashboard` | monitor | write | `--history` remote (`s3://`, `gs://`) | — |
| `postman setup` | postman | remote (fetches the converter from npm) | — | — |
| `postman generate` | postman | write | — | — |
| `postman push` | postman | remote | — | — |
| `mcp` (new) | agents | unservable | — | — |
| global `--allow-remote-refs` | every | — | remote | — |

**Tool counts.** Default toolsets (`get-started,build-and-release,migrate`):
- `--allow read`: 8;
- `--allow write`: 11;
- `--allow remote`: 13.

With `--toolsets all`:
- `--allow read`: 10;
- `--allow write`: 19 (corrected 2026-12-25 from 20: `monitor dashboard` requires `--history`, which is `remote`);
- `--allow remote`: 26, every leaf command except the three unservable ones.

The five groups with subcommands are not tools.

## §B Install lines (generated on the `mcp` page; pinned by release-please)

The docs generator writes these lines with `stainlexVersion` (`packages/core/src/constants/stainlex-version.constant.ts`)
between `<!-- x-release-please-start-version -->` and `<!-- x-release-please-end -->`. `docs/cli/commands/mcp.md` and
`skills/stainlex/SKILL.md` join `extra-files` in `release-please-config.json`. The release PR therefore bumps the pin
and the constant together, and `--check` stays green. `X` below is the released version.

| Client | Line | Source |
|---|---|---|
| Claude Code | `claude mcp add --transport stdio --scope project stainlex -- npx -y @stainlex/cli@X mcp` (project scope writes the shared `.mcp.json`) | [CC-MCP] |
| VS Code, user profile | `code --add-mcp '{"name":"stainlex","type":"stdio","command":"npx","args":["-y","@stainlex/cli@X","mcp"]}'`, plus a PowerShell-quoted variant; `cwd` defaults to the workspace folder, so there is no `--cwd` | [VSC-CFG] |
| VS Code, workspace | `.mcp.json` with `{"mcpServers":{"stainlex":{"type":"stdio","command":"npx","args":["-y","@stainlex/cli@X","mcp"]}}}` | [VSC-CFG] |
| Cursor | `cursor://anysphere.cursor-deeplink/mcp/install?name=stainlex&config=<URL-encoded base64 of {"type":"stdio","command":"npx","args":["-y","@stainlex/cli@X","mcp","--cwd","${workspaceFolder}"]}>`, or the same object in `.cursor/mcp.json`; Cursor has no `cwd` field, so `--cwd` is needed here | [CUR-MCP] |
| Agents with a shell | `npx skills add stainlexhq/stainlex` (finds `skills/stainlex/SKILL.md`) | [SKILLS] |

**Note (2026-12-25, lane D review):** Cursor is documented through `.cursor/mcp.json` only. The one-click link is not
offered, because the release bot cannot bump the version inside its base64. Under R44, no tool lets the caller choose a
credential variable or its destination, and none can push.

Widening access is a flag appended to `args`, for example `"--allow","write"`.

## §C Competitor comparison: exposing the generator's own tooling to agents

All sources were retrieved 2026-12-24.

| | Stainless (`stl`) | Speakeasy | Fern | stainlex (M11) |
|---|---|---|---|---|
| MCP server for the tool itself | `stl mcp` wraps `npx -y @stainless-api/mcp@latest`, the platform API's generated server | none: "the answer wasn't to replace our CLI with an MCP server" [SPK-CLI] | a docs MCP; the Fern Agent edits docs "via MCP" [FERN-LLMS] | `stainlex mcp`, local, stdio |
| Reach | code mode against `api.stainless.com` | CLI agent mode, `speakeasy agent context` [SPK-SKILLS] | docs Q&A and edits | every CLI command, by `--allow` × `--toolsets` |
| Account / network | `STAINLESS_API_KEY`; the hosted service now answers 522 | an account to generate | an account and AI credits | none (P8) |
| Agent skill | `stl skills` copies a hand-written `SKILL.md` | `npx skills add speakeasy-api/skills` | none found | generated, release-pinned `SKILL.md` |
| Drift | the skill pins `0.1.0-alpha.79` | a separate repo | n/a | none: tools, docs and skill come from one registry |
| Pinning | `@latest` on every start | n/a | n/a | the released version, bumped by release-please |
| Safe default | none | n/a | n/a | read-only and offline |

Sources:
- [SPK-CLI] https://www.speakeasy.com/blog/engineering-agent-friendly-cli
- [SPK-SKILLS] https://www.speakeasy.com/blog/release-agent-skills, https://github.com/speakeasy-api/skills
- [FERN-LLMS] https://buildwithfern.com/llms.txt
- [CC-MCP] https://code.claude.com/docs/en/mcp: syntax and scopes; the output caps; stdin close then tree-kill after
  300 ms on Windows; the 4,096-character cut on instructions
- [VSC-CFG] https://code.visualstudio.com/docs/agents/reference/mcp-configuration
- [CUR-MCP] https://docs.grok.com/build/agents-window/mcp/install-links (the former `docs.cursor.com/deeplinks`
  redirects there)
- [SKILLS] vercel-labs/skills `docs/creating-skills.md:47-53`
- [GH-MCP] github/github-mcp-server README, `--toolsets` and `--read-only`
- [ANT-TOOLS] https://www.anthropic.com/engineering/writing-tools-for-agents
- [SDK-README] https://github.com/modelcontextprotocol/typescript-sdk README: v2 is "the stable release line"; v1 gets
  fixes for at least six months after 2026-07-27; stdio comes from `@modelcontextprotocol/server/stdio`

## §D Evidence

| Claim | Evidence |
|---|---|
| `stl mcp` runs the unpinned platform server | `stainless-api-cli-7840ca61` `pkg/cmd/mcp.go:14-22`, `:25`, `:36-46` |
| That server is generated and hosted-dependent | `stainless-api-typescript-f3767175` `packages/mcp-server/package.json:2`; `src/code-tool.ts:131,140`; `src/docs-search-tool.ts:42`; `src/instructions.ts:44` |
| `stl skills` installs a hand-written skill | `stainless-api-cli-7840ca61` `pkg/cmd/skills.go:15-23,37-48`; `pkg/cmd/skill/stl-cli/SKILL.md:10` |
| Stainless's generated servers use SDK 1.x | `mux-ts-39adf9c0` `packages/mcp-server/package.json:40`; `coingecko-typescript-463588d1` `:37`; `runloop-api-client-ts-0920ed35` `:37`; `stainless-api-typescript-f3767175` `:34` |
| SDK versions (npm, checked 2026-12-25) | `@modelcontextprotocol/sdk` 1.32.3 (2026-12-17T18:51Z); `@modelcontextprotocol/server` 2.6.0 (2026-12-17T18:55Z, Apache-2.0, `zod ^4.2.0`, `@opentelemetry/api`, `@modelcontextprotocol/core`); `@modelcontextprotocol/client` 2.6.0 (2026-12-17T18:55Z) |
| Network-reaching commands | `docs/cli/commands/build.md` (`--offline`), `diff.md` (`--offline`), `conformance.md`, `monitor-setup.md`, `postman-setup.md` |
| Build already guards clones | [F42](../../02-spec/f42-stainlex-cli.md) "M0 contract" |
| One writer to stdout | `diagnostics-reporter.service.ts:32-56,332-343` |
| Process-global state | `packages/core/src/services/env.service.ts:263`; `packages/mock-server/src/services/prism.mock-server.ts:152` |
| Version marker | `release-please-config.json` `extra-files`; `stainlex-version.constant.ts:14` |

No Stainless behaviour is reproduced. **U-rows** (non-Stainless, task 840 checks each):
- U-1: v2's low-level `Server` accepts a raw JSON Schema `inputSchema`, directly or via `fromJsonSchema()`.
- U-2: the v2 stdio transport reports stdin end.
- U-3 is confirmed by [SKILLS], and U-4 is answered by [CC-MCP], [VSC-CFG] and [CUR-MCP]. Neither is run by hand.

## §E F47 crosswalk (the dated amendment task 855 writes)

| F47 as written | v2 |
|---|---|
| `lint`, `diff`, `release_status`, `schema` | the same names (a key's subtree is in `explain`) |
| `explain_diagnostic`, `lookup_config_key` | `explain` with a code or a key |
| `migrate_check` | `migrate` at `--allow read` |
| `build` with a required `outputPath` | `build` at `--allow write`, `--offline` forced, under core's guards; never `--integrate` |
| `init` and `migrate` dry-run unless `write: true` | listed only at `--allow write` |
| "a Fatal returns as a tool error carrying the code" | holds as written: `isError` on any non-zero exit, with the document attached |
| resources | none; generated `instructions` |
| "Stainless parity: none" | corrected: `stl mcp` served the hosted platform API and died with it |
