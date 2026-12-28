---
title: Decision log — phase 3, M11 v2 (stainlex mcp)
count: 10
date: 2026-12-25
---

# Decision log — phase 3, M11 v2

These are the decisions about **stainlex**, the open-source SDK generator with the full functionality of Stainless and
native `stainless.yml` migration, for milestone M11 v2: `stainlex mcp`, the generator's own MCP server
([F47](../02-spec/f47-stainlex-mcp.md); [M11 design v2](../07-implementation/phase-3/m11-stainlex-mcp-design-v2.md)).
They take the numbers D210–D219.

**Each was ruled overnight on 2026-12-24 by the delegated rules**, then challenged on 2026-12-25. Seven were
revised (D210–D212, D215, D216, D217 by additions, D218, D219), and the eight rulings the challenger found missing are
folded in where they belong. All are pending the user's morning review. Each says what it costs if wrong. The table
at the end records the challenge round.

### D210 — Derive every tool from the CLI registry; run it in-process; toolsets from the groups

- **Tools.** Every servable command is a tool, its schema derived by `CliCommandDocService`. A call runs the real
  command line in-process (a nested `CliProgramService` run with `--format json`, captured through `IOutputStreams`).
- **Toolsets.** `--toolsets <slug,…>`, with slugs from the `cliCommandGroups` names. The default is
  `get-started,build-and-release,migrate`; `all` enables everything.
- **Descriptions.** The tool description is the long commander `description()`. The `docs/cli` lead paragraphs move
  into the registration, and `.summary()` keeps the one-liner for `--help`.
- **Names.** Tool names are bare, because clients prefix the server name.
- **Crashes.** An unhandled rejection or uncaught exception kills every live core and ends the session (exit `3`).

**Why.** One seam covers every command; v1's hand tools had drifted. Tool count and overlap hurt tool choice
(Anthropic, Cloudflare), and GitHub's MCP server derives toolsets with a small default. Rich descriptions are what
tool search matches on. In-process means a cancel runs `core.stop()`, where a child process on Windows gets
`TerminateProcess` and orphans its children.

**Cost if wrong.** Medium. If a command keeps process-global state, the runner becomes a child process behind the
same port.

### D211 — Classify every command and every option; fail closed

`cliCommandGroups` entries carry an `effect`, and every option carries one in `optionEffects`, with an optional
`omittedEffect` for an option whose absence reaches the network (`--offline`). A golden list of each
(command, option) effect fails the spec when anything is unclassified. At runtime an unclassified option is
unservable, and an unclassified command is absent.

**Why.** A per-command check alone would serve a new `lint --upload` at `read`.

**Cost if wrong.** Low. One line per new option.

### D212 — Read-only and offline by default; any network I/O is `remote`

`--allow read|write|remote`, default `read`.
- **What counts as remote.** Any network I/O is `remote`, pinned and hash-checked toolchain downloads included.
  This answers missing ruling 1, and the user may relax it to allow pinned downloads at `write`.
- **Forced `--offline`.** Below `remote`, `--offline` is appended wherever it exists, and the property is hidden.
- **Remote until proven otherwise.** `monitor setup`, `postman setup`, `adopt` and `preview` are `remote` until the
  task 842 audit proves otherwise.
- **Never served.** Commands that run until interrupted, `mcp` itself, and `build --integrate`, `--push`, `--resume`
  and `--config-branch` (P5).

**Why.** As first written, `build`, `diff --breaking`, `conformance`, `monitor setup` and `postman setup` could reach
the network below `remote`, a P8 gap the challenge found.

**Cost if wrong.** Low to medium. A cold-cache `build` at `write` fails with a hint, instead of downloading.

### D213 — Supersede F47's per-tool special cases (upheld)

`migrate` at `read` is `migrate_check`. `build` writes its output paths under core's guards. `init` is a `write` tool.
F47 gets a dated amendment (task 855). Its error line now holds as written (see D215).

**Cost if wrong.** Medium. A scratch-directory `build` would be a CLI flag, which the tool would then inherit.

### D214 — `stainlex explain <code-or-key>` (upheld)

One command, the way ruff pairs `rule` with `config`, but kept to one because the subject is unambiguous. The tool
description states the subject syntax, and a "nearest" error names both kinds.

**Cost if wrong.** Low.

### D215 — `isError` on any non-zero exit, with the document attached; a size cap

- `isError` is `exitCode !== 0`.
- The text block and `structuredContent` carry the document whenever stdout parsed. The exit code is in `_meta`.
- There is no `outputSchema`.
- A result over 40,000 characters is written to `<tmp>/stainlex-mcp/<sha256>.json`, and the result names the file,
  the top-level keys and a narrower call. This answers missing ruling 2.
- `monitor bundle`'s missing result schema is a follow-up. Task 853 asserts one JSON value per command.

**Why.** MCP puts business-logic failures in Tool Execution Errors for self-correction. Exit 1 is CI's failure
signal, and `--fail-on` stays the agent's control over it. The cap sits under Claude Code's 50,000-character spill
limit.

**Cost if wrong.** Low. One comparison.

### D216 — MCP SDK: v2 2.6.0 for `stainlex mcp`; M9's emitted code stays on 1.x (controller ruling)

`apps/cli` and the shared test client use `@modelcontextprotocol/server` and `@modelcontextprotocol/client` 2.6.0
exact ([stack decisions v8](../07-implementation/stack-decisions-v8.md), S21a). The generated server keeps
`^1.32.3` (S21). The server targets protocol 2026-07-28 and lets the SDK negotiate older clients. Task 840 checks
that cancel and progress work under both a 2025-11-25 client and a 2026-07-28 client (missing ruling 4).

**This splits the workspace into two MCP SDK majors.** That means two upgrade paths, accepted because v1's support
floor is 2027-01-27 and stainlex's own server has no parity constraint.

**Cost if wrong.** Medium. The fallback to 1.32.3 is one file plus the spike.

### D217 — One call at a time; scoped cancel; heartbeat; hard teardown on stdin close

- **Calls.** A fresh core per call. A cancel stops only that call.
- **Heartbeat.** A 10-second progress notification for running *and queued* calls that carry a `progressToken`.
- **Stdin close.** Stdin end or transport close **kills every live nested core at once**, then exits. Claude Code on
  Windows tree-kills the server 300 ms after closing stdin (missing ruling 5).
- **Working directory.** `--cwd` only, defaulting to the launch directory; there is no per-call directory. A monorepo
  passes the global `config` or `spec` per call, and no client environment variable is read (missing ruling 3).

**Cost if wrong.** Low.

### D218 — No resources or prompts; instructions under 4,096 characters

The instructions are generated from the registry. They open with "when to use stainlex tools", then give one line per
enabled toolset with its tool count, then the level and the flags that widen it. A spec caps them at 4,096
characters, which is Claude Code's cut-off.

**Cost if wrong.** Low.

### D219 — Install with each client's own command, pinned; a generated skill; why MCP too

The lines in appendix §B carry the released version between release-please markers, and the `mcp` page and the skill
join `extra-files`. Claude Code uses project scope; VS Code adds `type: stdio` and needs no `--cwd`; Cursor needs
`--cwd ${workspaceFolder}`. The generated skill lists groups and defers to the live tool list and `--help`.

**Why MCP as well as a skill** (missing ruling 7): the `--allow` gate, clients without a shell, and structured results.
Speakeasy's skill-only route gives none of the three. Namespacing (missing ruling 8): names stay bare (D210).

**Cost if wrong.** Low. Docs text only.

## Challenge round outcome (2026-12-25)

| D# | Original | Challenge | Final | Why |
|---|---|---|---|---|
| D210 | derive all servable commands; in-process | REVISE: add toolsets; richer descriptions; assert no global-state leaks | **accepted**; crash isolation and bare names ruled here | tool-choice quality [ANT-TOOLS], [GH-MCP], VS Code's 128-tool cap; the Prism-cwd and env-write leaks are asserted in task 841 |
| D211 | effect per command | REVISE: fail closed per option; `--offline` as an inverse effect | **accepted** (`omittedEffect`, golden list) | a per-command check would serve new options unreviewed |
| D212 | read default; downloads not remote | REVISE: any network I/O is remote; force `--offline` | **accepted** | a P8 gap: `build`, `diff --breaking`, `conformance`, `monitor setup`, `postman setup` |
| D213 | supersede F47 special cases | UPHOLD | **upheld** | F47's error line now holds unamended |
| D214 | `stainlex explain` | UPHOLD | **upheld**, plus the subject syntax in the description | — |
| D215 | `isError` only for exit ≥ 2 | REVISE: `isError` on any non-zero exit; drop the "every shape published" claim | **accepted**, plus the 40,000-character cap | MCP Tool Execution Errors; `monitor bundle` has no schema |
| D216 | v1 1.32.3, one SDK | REPLACE: v2 2.6.0 for M11; M9 stays on v1 | **accepted** (controller ruling; npm versions re-checked 2026-12-25; S21a on stack decisions v8) | v2 is the stable line; the v1 floor is 2027-01-27; protocol 2026-07-28; lighter install |
| D217 | queue, cancel, heartbeat | UPHOLD, plus a heartbeat for queued calls | **upheld**, with the queued heartbeat, the stdin-close kill and the working-directory ruling | Claude Code on Windows: 300 ms tree-kill |
| D218 | generated instructions | REVISE: cap at 4,096 characters, lead sentence | **accepted**; tools are no longer enumerated in the instructions | Claude Code cuts instructions at 4,096 characters |
| D219 | per-client lines, skill | REVISE: pin versions; fix each client's line; the skill defers to live help | **accepted**, with pins via release-please `extra-files` markers | an unpinned `npx` is the `@latest` drift we fault in `stl` |

The challenger's sources are listed in `.superpowers/sdd/p3-plans-v2/m11-challenge.md` and on the design appendix
§C.

## Names to confirm (suggest-and-confirm)

Each name is proposed with an alternative:
- `CommandEffect` (`CommandReach`): `read`, `write`, `remote`, `unservable`;
- `ICliCommandEntry` (`ICliCommandListing`);
- `ICliOptionEffect` (`ICliOptionReach`), with `effect` and `omittedEffect` (`effectWhenAbsent`);
- the flags `--allow <level>` (`--access`) and `--toolsets <slug,…>` (`--groups`);
- `McpAccess` (`McpAccessLevel`);
- `IOutputStreams` (`IOutputSink`) and `processOutputStreams`;
- `ICommandLine` / `ICommandLineResult` (`INestedRun` / `INestedRunResult`);
- `runCommandLine` (`runNestedCommandLine`);
- `McpCommandService`, `McpServerService` (`McpSessionService`);
- `McpToolCatalogueService` (`McpToolDerivationService`), with `listTools`, `toArguments` and `forcedArguments`;
- `McpToolCallService` (`McpToolDispatchService`);
- `ExplainCommandService`, `IExplainJsonReport`, `ExplainSubjectKind`;
- the codes `mcpToolInputInvalid`, `mcpCwdInvalid`, `stainlex.mcpGlobalFlag`, `explainSubjectNotFound`;
- `_meta["stainlex/exitCode"]`;
- the spill path `<tmp>/stainlex-mcp/<sha256>.json`;
- `skills/stainlex/SKILL.md`.

From v1, unchanged: `describeConfigKey`, `IConfigKeyClassification`, `ConfigSchemaPathService` and
`IDiagnosticDefinition.meaning`.
