---
title: M11 design (v2) — stainlex mcp, the generator's own MCP server (F47)
version: 2
status: draft 2026-12-24, revised 2026-12-25 after the challenge round (D210–D212, D215, D216, D218, D219 revised; 8 rulings added); pending the user's morning review
milestone: M11
supersedes: m11-stainlex-mcp-design-v1.md (kept unchanged)
---

# M11 design (v2)

This page describes what milestone M11 of **stainlex** must deliver. Stainlex is the open-source SDK generator with
the full functionality of Stainless and native `stainless.yml` migration. M11 builds
[F47](../../02-spec/f47-stainlex-mcp.md), `stainlex mcp`: an MCP server over stdio through which a coding agent runs
stainlex itself. It lints, explains, migrates, diffs and builds. It is stainlex's own server, not the one stainlex
generates for an API ([F31](../../02-spec/f31-mcp-server.md), M9).

The detail tables are on the [appendix](m11-stainlex-mcp-design-appendix-v2.md): the effect of each command, the
install lines, the competitor comparison, the evidence and the F47 crosswalk. The tasks are on the
[M11 plan v2](m11-stainlex-mcp-plan-v2.md). The decisions and the challenge-round outcome are on the
[M11 decision log](../../06-decisions/decision-log-phase-3-m11-v1.md). The SDK pin is S21a on
[stack decisions v8](../stack-decisions-v8.md).

**What changed from v1.** v1 hand-wrote ten tools, which covered 9 of the 32 commands registered today. Its `build`
input had no `--skip-unsupported`, `--offline` or `--target`, because each tool restated a command by hand. v2 has
**no hand-written tool**. The tool list is derived from the commander program the CLI already builds, which is the
source `generate-cli-reference.mjs` uses for `docs/cli`. A command added to the CLI becomes a tool with no MCP code,
once its effects are classified (D211).

The design argues from the code at `fa15b4b18`:
- `apps/cli/src/services/cli-program.service.ts`, `command-registration.service.ts` and `cli-command-doc.service.ts`;
- `apps/cli/src/constants/cli-command-groups.constant.ts`;
- `apps/cli/tools/generate-cli-reference.mjs`;
- `diagnostics-reporter.service.ts`, the CLI's only writer to stdout and stderr.

---

## §0 Decisions

Each row was ruled by the delegated rules (shared brief) and then challenged. The full entries and the
challenge-round table are D210–D219 on the decision log. "Rev." marks a ruling revised in the challenge round.

| # | Decision | Ruling | Cost if wrong |
|---|---|---|---|
| D210 (rev.) | How a tool is made | Derive every tool from the commander registry and run the real command line **in-process** with `--format json`, capturing its output. **Toolsets** come from the `cliCommandGroups` names: `--toolsets <slug,…>`, default `get-started,build-and-release,migrate`, or `all`. A tool's description is the command's long commander `description()`. The lead paragraphs move from `docs/cli` into the registration, and `.summary()` is the one-liner `--help` lists. Tool names stay bare (`lint`, not `stainlex_lint`). An unhandled rejection or uncaught exception ends the session; the client restarts the server | Medium. If a command keeps process-global state, `runCommandLine` switches to a child process behind the same port |
| D211 (rev.) | Where safety lives | An `effect` per command **and per option** on `cliCommandGroups`, **failing closed**: every (command, option) pair is classified in a golden list, and an unclassified option is unservable. `ICliOptionEffect.omittedEffect` lets an option whose *absence* reaches the network (`--offline`) say so | Low. One line per new option, which is the review that should happen anyway |
| D212 (rev.) | Access, and what counts as `remote` | Read-only by default; `--allow read\|write\|remote`. **Any network I/O is `remote`**, pinned and hash-checked toolchain downloads included. Below `remote` the server appends `--offline` wherever the option exists and hides that property. `monitor setup`, `postman setup`, `adopt` and `preview` are `remote` until the task 842 audit proves otherwise | Low to medium. A cold-cache `build` at `write` fails with the toolchain diagnostic, plus the hint "restart with --allow remote, or run stainlex build once yourself" |
| D213 | F47's per-tool special cases | Superseded by the derived tools. `migrate` at `read` is `migrate_check`. `build` writes its output paths under core's `outputPathNotOwned`/`outputPathOverlap`. `--integrate`, `--push`, `--resume` and `--config-branch` are never served (P5) | Medium. F47 gets a dated amendment (task 855) |
| D214 | `explain_diagnostic` and `lookup_config_key` | One CLI command, `stainlex explain <code-or-key>`, which becomes a tool through D210. A `/` marks a code; anything else is a key path. The "nearest" error names both kinds | Low |
| D215 (rev.) | Result framing and size | **`isError` is `exitCode !== 0`**, and the document rides along whenever stdout parsed: text block plus `structuredContent`. The exit code goes in `_meta`. No `outputSchema`. A result over **40,000 characters** is written to a content-addressed file under the OS temp directory, and the result names the file and its top-level keys | Low. One comparison flips the rule back to `exit >= 2` |
| D216 (rev., controller) | MCP SDK | `apps/cli` and the shared test client use **`@modelcontextprotocol/server` and `@modelcontextprotocol/client` 2.6.0 exact** (S21a). M9's emitted template keeps `^1.32.3` for parity. The server targets protocol 2026-07-28 and negotiates older revisions through the SDK. This **splits the workspace into two SDK majors** | Medium. Falling back to 1.32.3 touches one file, `mcp-server.service.ts`, plus the spike |
| D217 (rev. by additions) | Running calls | One call at a time, a fresh core per call, scoped cancel. A 10-second progress heartbeat for running **and queued** calls that carry a `progressToken`. **Stdin end or transport close kills every live nested core at once, then exits.** Claude Code on Windows tree-kills the server 300 ms after closing stdin | Low |
| D218 (rev.) | Resources and instructions | No resources or prompts. `instructions` are generated from the registry: a "when to use stainlex tools" sentence first, then one line per enabled toolset with its tool count, the access level and the flags that widen it. A spec keeps them **under 4,096 characters** at `--allow remote --toolsets all` | Low |
| D219 (rev.) | Install, skill, and why MCP | Each client's own command, with lines pinned to the released version (appendix §B). A generated `skills/stainlex/SKILL.md` lists groups and defers to the live tool list and `--help`. **Why MCP as well as a skill:** the `--allow` gate, clients without a shell, and structured results | Low. Docs text only |

**Rulings added by the challenge round**, each folded into the D# above:
- *what counts as remote* (D212);
- *result size* (D215);
- *working directory*: `--cwd` only, defaulting to the launch directory, with no per-call directory; a monorepo
  passes the global `config` or `spec` per call (D217);
- *protocol revision* (D216);
- *stdin-close teardown* (D217);
- *crash isolation* (D210);
- *why MCP and not only a skill* (D219);
- *tool-name namespacing* (D210).

---

## 1. Goals and non-goals

**Goals.**
1. `stainlex mcp [--cwd <dir>] [--allow <level>] [--toolsets <slug,…>]` serves MCP over stdio. It needs no account and
   no network (P8), and nothing to configure (P11).
2. Every registered, servable command in the enabled toolsets is a tool. Its input schema is derived from its
   arguments and options. Its result is the command's own `--format json` document.
3. Read-only and offline by default. A write, remote or long-running command or option is listed only when the access
   level allows it, and some never are (§4).
4. `stainlex explain <code-or-key>` exists, for people and agents alike.
5. The docs are generated from the registry: an "Agent access" line on every command page, the tool table on the
   `mcp` page, the install lines and the agent skill. All are checked by `pnpm harness`.
6. Proof:
   - a conformance run over stdio that lists the tools and calls `lint` and `build` against a fixture;
   - a round-trip spec over the whole registry;
   - an empty-cache egress run of every tool at every level;
   - a one-JSON-value spec over every servable command.

**Non-goals.** HTTP or Streamable HTTP transport; OAuth; MCP resources and prompts (D218); per-tool output schemas
(D215); elicitation; serving `lint --watch`, `preview --watch`, `monitor daemon`, `monitor serve` or `mcp` itself.

---

## 2. Architecture

### 2.1 Placement

The server lives in `apps/cli` and registers as one more command. It needs the commander program, the reporter and the
exit-code service, all of which are in `apps/cli`. `packages/mcp-server` is F31's generated package name and is not
used. Every new file uses an existing placement suffix.

### 2.2 The generic seam, end to end

```
tools/list  → McpToolCatalogueService.listTools(commands, groups, access, toolsets)
                CliCommandDocService.describeCommands(program)          (existing: the docs source)
                × cliCommandGroups[].commands[] effects                    (D211, fail closed)
                → IMcpToolDefinition[]  (name, description, inputSchema, annotations, forcedArguments)
tools/call  → McpToolCallService.call(name, input, context)
                Ajv-validate input against the derived schema
                McpToolCatalogueService.toArguments(tool, command, input)
                  → ['build', '--target=typescript', '--offline', '--format=json']   (--offline forced below remote)
                ICommandRun.runCommandLine({ arguments, startDirectory: cwd, cancelSignal })
                → ICommandLineResult { exitCode, stdout, stderr }   →   CallToolResult (D215)
```

- `CliCommandDocService` already reads every command, argument and option. `ICliOptionDoc` gains `attributeName` and
  `negate`, which commander already has.
- `DiagnosticsReporterService` is the only writer to stdout and stderr. It gains an `IOutputStreams` port:
  `process.stdout`/`stderr` in `main.ts`, a buffer in a nested run.

### 2.3 The nested run (`ICommandRun.runCommandLine`)

`CliProgramService` gains the nested run, so signal handling stays in one place.
- **The nested run.** `runCommandLine(commandLine: ICommandLine): Promise<ICommandLineResult>` is set in `runProgram`.
  It builds a fresh program, registration, buffering reporter and core from the same factory. It parses
  `['node', 'stainlex', ...arguments]` exactly as `run` does.
- **Live cores.** The top-level run keeps the set of live cores: its own, plus each nested core while it runs.
  - First SIGINT or SIGTERM: every live core is stopped, and `interruptSignal` aborts.
  - Repeat signal: every live core is killed, then the process exits.
  - Today only the run's own core is stopped or killed (`runStoppingOnSignals`, `cli-program.service.ts:134-160`).
- **Cancellation.** The nested run's interrupt is `AbortSignal.any([outer, cancelSignal])`. A cancel stops only that
  call's core.
- **Process-global state.** The nested run must leak none. There is one process-global write
  (`env.service.ts:263`, used by CI only). Prism takes `process.cwd()` (`prism.mock-server.ts:152`), which is harmless
  only while the spec path it gets is absolute. Task 841 asserts both.

### 2.4 Lifecycle of `stainlex mcp`

- **Flags.** `McpCommandService` registers `mcp` with:
  - `--cwd <dir>`, default the launch directory;
  - `--allow <level>`, default `read`;
  - `--toolsets <slug,…>`, default `get-started,build-and-release,migrate`; a slug is a `cliCommandGroups` name in
    kebab case, or `all`.

  A bad `--cwd` is `mcpCwdInvalid`, exit `2`. An unknown toolset is a usage error that lists the slugs. A non-default
  global flag on `mcp` itself is `stainlex.mcpGlobalFlag`, exit `2`.
- **Serving.** The action serves stdio through the v2 SDK. It resolves on transport close, stdin end or interrupt.
- **Stdin end or transport close (D217).** Every live nested core is **killed** synchronously: there is no grace
  window, because Claude Code on Windows ends the process tree 300 ms later. Then the action resolves.
- **Crash (D210).** `uncaughtException` or `unhandledRejection` while serving kills every live core, writes
  `internal error: …` to stderr and exits `3`. In-process state after such a fault cannot be trusted, so the session
  ends and the client restarts the server.
- **Stdout hygiene.** Only the SDK transport writes stdout. Nested runs write to buffers. ESLint already bans
  `process.stdout` outside `*reporter*` files. Children are spawned with piped stdio. Notices go to stderr.

---

## 3. Deriving a tool from a command

| From `ICliCommandDoc` | Becomes |
|---|---|
| `path` `release status` | tool name `release_status` (space to `_`; bare names, since clients prefix the server: Claude Code shows `mcp__stainlex__lint`) |
| long `description()` | tool `description` (the lead paragraph, under 4,096 characters), then `Runs stainlex <path>.` and the effect sentence |
| a command with `subcommands` | no tool (`release`, `workspace`, `monitor`, `monitor import`, `postman`) |
| positional `argument` | property; `variadic` → array of string; `required` → required |
| boolean option | property `attributeName`; `negate` (`--no-excerpts`) → `excerpts`, default `true` |
| value option | string; `choices` → `enum`; array default → array (repeatable); `mandatory` → required |
| global `--spec`, `--config`, `--fail-on`, `--verbose` | the same properties on every tool |
| `--format`, `--debug`, `--help`, `--version` | never properties: the server appends `--format=json` |
| an option whose `omittedEffect` exceeds the access level (`--offline`) | not a property; appended to every call as a forced argument |
| an option above the access level, or unclassified | not a property |

- Every schema is closed (`additionalProperties: false`) and validated with Ajv. An unknown field is a tool error
  (`mcpToolInputInvalid`) with actionable text.
- **Argument order.** Path, then `--long=value` options, then forced arguments, then global flags, then
  `--format=json`, then `--`, then the positionals. No shell is involved. A value starting with `-` stays a value.
- **The round-trip proof (843).** For every servable command, derive a full input, build the arguments, and parse them
  with the real program (action stubbed). The parsed options must equal the input. This covers all 27 leaf commands
  (29 with `explain` and `mcp`).

---

## 4. Effects, access and toolsets

`CommandEffect`:
- `read`: changes nothing but caches and temporary directories, and **does no network I/O**;
- `write`: writes files on this machine, with no network I/O;
- `remote`: any network I/O, including pinned toolchain downloads, git fetches and pushes, uploads, notifications and
  remote stores;
- `unservable`: never served.

Every option carries an `effect`, and optionally an `omittedEffect` (appendix §A).

| `--allow` | Tools listed (within the enabled toolsets) | Schema properties | Forced arguments |
|---|---|---|---|
| `read` (default) | effective effect `read` | options up to `read` | `--offline` where present |
| `write` | effective effect up to `write` | options up to `write` | `--offline` where present |
| `remote` | every servable command | every servable option | none |

- **Effective effect.** A command's effective effect is its base effect, raised by each `omittedEffect` the server
  cannot satisfy by forcing the option. So `build` at `write` is served with `--offline` forced; `diff` at `read`
  likewise.
- **Annotations.** `readOnlyHint` when the highest exposed effect is `read`. `destructiveHint` for `write` and
  `remote`. `openWorldHint` only for `remote`.
- **Never served:** `lint --watch`, `preview --watch`, `monitor daemon`, `monitor serve`, `mcp`, and
  `build --integrate`, `--push`, `--resume`, `--config-branch`.
- **Fail closed.** `cli-reference.spec.ts` fails when any registered option has no classification. The catalogue
  treats an unclassified option as `unservable` and an unclassified command as absent.
- **Toolsets are the second axis**, as GitHub's MCP server pairs `--read-only` with `--toolsets`. At the defaults
  there are **8 tools**: `lint`, `schema`, `spec`, `explain`, `diff`, `release_status`, `migrate`,
  `workspace_status`. `--allow write` adds `init`, `build` and `workspace_init` (11). `--allow remote --toolsets all` serves
  26 (appendix §A).
- **`tools/list` never varies within a connection.** The level and toolsets are fixed at start.

---

## 5. Results, errors, explain and instructions

### 5.1 Result framing (D215)

| Nested run | `CallToolResult` |
|---|---|
| stdout parses as one JSON value, any exit code | `content[0]` is the stdout text; `structuredContent` is the parsed object; `isError: exitCode !== 0`; `_meta["stainlex/exitCode"]` |
| stderr not empty (`spec --transformed` diagnostics, usage errors) | an extra text block with the stderr text |
| no JSON document (exit 2, 3, 130, 143) | `isError: true`, the stderr text, the exit code in `_meta` |
| input invalid | `isError: true`, `error: <field> <Ajv message> (mcpToolInputInvalid)`, exit `2` |
| unknown tool, or not listed at this level or toolset | JSON-RPC `-32602` with "restart with --allow <level>" or "--toolsets <slug>" |
| stdout over 40,000 characters | the text names the file `<tmp>/stainlex-mcp/<sha256>.json` and the document's top-level keys; `structuredContent` is omitted; a hint names a narrower call (`explain <key>`) |

- A Fatal in a failed `build` is `isError: true` with the document attached. That is F47's error line as written, so
  it needs no amendment.
- The 40,000-character cap sits under Claude Code's 50,000-character spill and 25,000-token cap. The file is named by
  its content hash, so a repeat call writes nothing new (P3).
- `schema --result` publishes most shapes. `monitor bundle` has none today, and is listed as a follow-up. Task 853's
  registry spec asserts one JSON value per servable command.

### 5.2 `stainlex explain <subject>` (D214)

- **A code** (the subject contains `/`): `code`, `allowedSeverities`, `owner` and `meaning` from the catalogue
  (v1 task 842's `meaning`; `stainless_api_key` is redacted).
- **A key** (anything else): the classification from `describeConfigKey`, plus the schema `description` and subtree
  from `ConfigSchemaPathService` (v1 tasks 843 and 845). Keys M19 adds for `stainlex.yml` are classified by the same
  registry.
- **Not found:** `explainSubjectNotFound`, exit `2`, naming the nearest code and the nearest key.
- **Output:** `IExplainJsonReport`, added to `schema --result`. `schemaVersion` stays 7, because a new document type is
  not breaking (`cli-result-schema-version.constant.ts:6,28`). Effect `read`. Group "Get started".

### 5.3 Instructions (D218)

The text has a lead sentence ("Use these tools to lint, explain, migrate, diff and build a stainless.yml or
stainlex.yml project with stainlex"), then one line per enabled toolset with its tool count, then the level and the
flags that widen it, then "every result is the command's --format json document". It lists no individual tools,
because the tool list carries those. Spec: under 4,096 characters at `--allow remote --toolsets all`.

---

## 6. Determinism and no network

- **Determinism.** The tool list is in registry order. Results are the CLI's own bytes. Spill files are named by
  content hash. The heartbeat timer never touches a result.
- **No network below `remote` (P8).** No network option is exposed, `--offline` is forced, and `allowRemoteRefs` is
  unset. Task 853 runs **every tool at every level under the egress sentinel with an empty `STAINLEX_CACHE_DIR`**,
  plus the positive control. That is the test that catches a command going online below `remote`.

---

## 7. Seams required from M8 v2

| Seam | Proposed interface and path | Why |
|---|---|---|
| MCP SDK pin | S21a on `stack-decisions-v8.md` (written by M11, ruled by the controller): `@modelcontextprotocol/server` and `@modelcontextprotocol/client` 2.6.0 exact for `apps/cli` and the shared test client; S21 (1.32.3) stays for M9's emitted template | task 840 installs it |
| MCP stdio session | `test/support/mcp-stdio-session.mts`: `createMcpStdioSession(request: IMcpStdioSessionRequest): Promise<IMcpStdioSession>`, with `listTools()`, `callTool()`, `stdoutLines()`, `stderrText()`, `close()`; built on the v2 client, which also negotiates with M9's 1.x servers | task 854; written there if M8 does not |

**From M19.** `explain <key>` reads the key registry as it is. A new M19 command becomes a tool once its options are
classified.

## 8. Keys registered with M19

**None.** The server takes flags on the client's command line, so an agent cannot widen its own reach by editing a
file.

## 9. Competitors, migration, least brain work, M18 obligations

- **Competitors** (appendix §C). `stl mcp` runs the unpinned hosted platform server, which is dead with the service.
  `stl skills` installs a hand-written skill. Speakeasy chose an agent-mode CLI plus skills over an MCP server. Fern
  serves a docs MCP. stainlex serves the local generator, read-only and offline by default, with a tool list that
  cannot drift. It also ships a skill, for agents that only have a shell (D219).
- **Migration.** Replace `stl mcp` with the pinned `npx` line (appendix §B). There is nothing to import, and no
  importer row.
- **Least-brain-work check.**
  - Zero config: no flags serves 8 read tools.
  - One install line per client.
  - Errors name the flag that widens access.
  - Flags: `--cwd` (Cursor has no `cwd` field), `--allow` (the safety default) and `--toolsets` (tool-choice quality,
    which Anthropic and GitHub both cite). No keys.
- **M18 obligations.**
  - Not applicable: refusal and matrix rows, field order and R56.
  - `detail`: carried in every document.
  - `--skip-unsupported`, `--offline`, `--target`: derived.
  - Determinism and offline: §6.
  - Hosted-name guard: covers the new source, and the skill spec runs its pattern.

## 10. Acceptance and proof

| F47 acceptance (amended by D213) | Test | Task |
|---|---|---|
| 1. Over stdio, every servable command in the enabled toolsets is listed, and each returns the CLI's result | `m11-stainlex-mcp.e2e.spec.ts`: lists at each level; `lint` and `build` byte-equal to `--format json` stdout | 854 |
| 2. `lint` on an unknown key gives `Config/UndocumentedKey` with its location | `f47-acceptance-2` | 853 |
| 3. `build` hidden at `read`; at `write` it writes only output paths, with `--offline` forced; `--integrate` never accepted | `f47-acceptance-3` | 853 |
| 4. `migrate` at `read` writes nothing | `f47-acceptance-4` | 853 |
| 5. No network below `remote`, with an empty cache | `f47-acceptance-5`, every tool at every level, sentinel and control | 853 |
| Generic seam | round-trip spec; per-option golden | 842, 843 |
| One JSON value per command | registry spec | 853 |
| Teardown | `it('kills every live nested core when stdin ends mid-call')` | 848 |
| Docs from the registry | `--check` of the reference and the skill in `pnpm harness` | 850, 851, 857 |

**Done and verified** means:
- `pnpm check` green on Windows;
- the stdio spec green against `dist/main.js`;
- `tsc` clean;
- `verify-wiki` green;
- the proof page records the commit and counts (856).
