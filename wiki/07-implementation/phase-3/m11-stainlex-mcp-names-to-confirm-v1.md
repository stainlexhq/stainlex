---
title: M11 stainlex mcp names to confirm (v1)
version: 1
status: draft 2026-12-26, pending the maintainer
milestone: M11
---

# stainlex mcp names to confirm (v1)

Every new name of M11 ([F47](../../02-spec/f47-stainlex-mcp.md), `stainlex mcp`), as built, in one list. Naming is
suggest-and-confirm: the maintainer rules on each. **Public** names are typed by a user, read by an agent or stored in a
client's configuration, so renaming one after a release breaks someone. They need the ruling before the first release
that contains `stainlex mcp`; 0.3.0 does not. **Code** names can change at any time.

The names of the tools and of the toolsets are not on the list: they are the CLI's own command names and group names.

| Name | Scope | What it is | Alternative | Recommendation |
|---|---|---|---|---|
| `stainlex mcp` | Public | the command | `stainlex serve-mcp` | Keep: `stl mcp` had the same name |
| `--allow read\|write\|remote` | Public | the access level | `--access` | Keep: `--allow write` reads as a sentence |
| `--toolsets` | Public | the command groups to serve | `--groups` | Keep: GitHub's MCP server uses the same word |
| `--cwd` | Public | the directory every tool runs in | `--directory` | Keep: the usual word in client configurations |
| `stainlex explain <subject>` | Public | explains a code or a key | `stainlex describe` | Keep |
| `diagnosticCode`, `configKey` | Public | the values of `kind` in `explain`'s document, and in `ExplainSubjectKind` | `code`, `key` | Keep: each says which code and which key |
| `_meta["stainlex/exitCode"]` | Public | where a result has the exit code | `stainlex/exit-code` | Keep: camelCase, as in every stainlex document |
| `stainlex-mcp-` | Public | what the name of the folder for long results starts with | none | Keep |
| `skills/stainlex/SKILL.md` | Public | the generated agent skill | `skills/stainlex-cli/SKILL.md` | Keep: it has the name of the product |
| `mcpCwdInvalid` | Public | code: `--cwd` is not a directory | `mcpDirectoryInvalid` | Keep: it names the flag |
| `mcpToolsetUnknown` | Public | code: `--toolsets` names no group | none | Keep |
| `mcpToolInputInvalid` | Public | code: a call's input is refused | none | Keep |
| `mcpToolNotServed` | Public | code: the tool is not served with these flags | `mcpToolUnavailable` | Keep: it matches "not served" in the docs |
| `explainSubjectNotFound` | Public | code: no code and no key has that name | none | Keep |
| `pnpm docs:skill` | Code | regenerates the skill | `pnpm generate:skill` | Keep: it follows `pnpm docs:cli` |
| `McpCommandService` | Code | registers and runs `stainlex mcp` | none | Keep: it follows the other command services |
| `McpServerService` | Code | the MCP server; the only file that imports the MCP SDK | none | Keep |
| `McpToolCatalogueService` | Code | derives the tools from the command registry | `McpToolRegistryService` | Keep: the registry is the CLI's own |
| `McpToolCallService` | Code | queues and runs the calls | none | Keep |
| `McpToolResultService` | Code | turns a command's output into a result | none | Keep |
| `McpResultFolderService` | Code | keeps long results in a private folder | none | Keep |
| `ExplainCommandService` | Code | runs `stainlex explain` | none | Keep: it follows the other command services |
| `stripUrlCredentials` | Code | removes a password or a token from a URL in a message | `redactUrlCredentials` | Keep |
| `CommandEffect` | Code | what a command can reach: `read`, `write`, `remote`, `unservable` | `neverServed` for the last value | Keep |
| `McpAccess` | Code | the values of `--allow` | `McpAccessLevel` | `McpAccessLevel`: the docs and the messages say "access level" |
| `ExplainSubjectKind` | Code | the kinds of subject | none | Keep |
| `effect` | Code | the effect of a command or of passing an option | none | Keep |
| `optionEffects` | Code | the effects of a command's options | none | Keep |
| `omittedEffect` | Code | the effect of leaving an option out | `effectWhenOmitted` | `effectWhenOmitted`: "omitted effect" reads as an effect that was left out |
| `unservedReason` | Code | why a command is never served | none | Keep |
| `ICliCommandEntry` | Code | one command in a command group | none | Keep |
| `ICliOptionEffect` | Code | one option with its effects | none | Keep |
| `IMcpToolDefinition` | Code | one tool as it is listed | none | Keep |
| `IMcpToolSession` | Code | what stays fixed for one session | `IMcpSession` | Keep |
| `IMcpCallContext` | Code | how one call is cancelled and shows progress | none | Keep |
| `IMcpServedOptions` | Code | how an access level splits a command's options | none | Keep |
| `IMcpCommandAccess` | Code | how one command is served, for the docs | none | Keep |
| `ICliMcpDocs` | Code | what the generated `mcp` page needs | none | Keep |
| `IExplainJsonReport` | Code | the document `explain` prints | none | Keep: it follows `IMigrateJsonReport` |

## Follow-up: documents without a result schema

`stainlex schema --result` does not describe the document of nine served commands. An agent still gets one JSON value from
each, but cannot check it against a schema: `monitor init`, `monitor import runscope`, `monitor generate`,
`monitor bundle`, `monitor setup`, `monitor explain`, `monitor schema`, `monitor dashboard` and `postman setup`. The list is
pinned by `toolsWithoutResultSchema` in `apps/cli/src/services/mcp.acceptance.spec.ts`. `schema` and `spec` are on it too and
need nothing: what they print is itself a schema and a spec.
