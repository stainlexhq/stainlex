---
title: M11 plan (v2), tasks 2 — the server, docs, proof and self-review (848–857)
version: 2
status: draft 2026-12-24, revised 2026-12-25 after the challenge round, with the M11 plan v2
milestone: M11
---

# M11 plan (v2), tasks 2

These tasks continue the [M11 plan v2](m11-stainlex-mcp-plan-v2.md) for **stainlex**, the open-source SDK generator
with the full functionality of Stainless and native `stainless.yml` migration. The global constraints and review focus
are on that page.

### Task 848: `stainlex mcp`, command and lifecycle (M)
- **Note (2026-12-25, task 840 spike, binding):** serve through `serveStdio(factory, { transport })`, not `server.connect(transport)`: a client pinned to protocol 2026-07-28 cannot connect otherwise. Register tools with `McpServer.registerTool` and `fromJsonSchema()`.
  **Amended 2026-12-25 (lane D review):** the tool handlers are set on `McpServer.server`, because `registerTool` cannot name
  the flag to restart with; the lane checks the closed schema itself.
- **Files.**
  - `services/mcp-command.service.ts`: `register(program: Command, commandRun: ICommandRun): void`. It takes a
    transport factory, defaulting to the v2 stdio transport. It is registered from `CommandRegistrationService`, with
    a `cliCommandGroups` row in a new "Agents" group, effect `unservable`.
  - `services/mcp-server.service.ts`: `createServer(version, instructions)`. It is the only file that imports the SDK
    (D216).
  - `services/mcp-instructions.service.ts`, providing `renderInstructions(toolsets, tools, access)` per design §5.3.
    It folds into `mcp-server.service.ts` if that file stays under 300 lines.
  - `interfaces/i-mcp-command-options.ts` (`cwd`, `allow`, `toolsets`).
  - `exceptions/mcp-cwd-invalid.exception.ts` (`mcpCwdInvalid`, exit `2`).
- **Behaviour.** As design §2.4:
  - **Flags.** `--allow` takes the `McpAccess` choices, default `read`. `--toolsets` takes slugs or `all`.
  - **Global flags.** A non-default global flag is `stainlex.mcpGlobalFlag`, exit `2`.
  - **Stdin end or transport close.** Calls `commandRun.killLiveCores()` synchronously, then resolves.
  - **Crash.** An `uncaughtException` or `unhandledRejection` while serving kills every live core, writes
    `internal error` to stderr and exits `3`.
- **Tests** (`mcp-command.service.spec.ts`):
  - `it('initializes with instructions under 4,096 characters at remote with all toolsets')`;
  - `it('opens the instructions with the when-to-use sentence and names the access level')`;
  - `it('stays open until the transport closes')`;
  - `it('resolves when stdin ends')`;
  - `it('kills every live nested core when stdin ends mid-call')`, with a stub core that records `kill()` and a
    stub child that must not survive;
  - `it('ends the session with exit 3 on an unhandled rejection, killing live cores')`;
  - `it('closes on the interrupt signal and the run exits 130')`;
  - `it('refuses --config on mcp with exit 2')`;
  - `it('refuses a --cwd that is not a directory')`;
  - `it('never writes through the top-level reporter while serving')`.
- **Commit:** `feat(cli): stainlex mcp command and stdio lifecycle (M11 task 848)`. **Depends on:** 840, 847
  (stacked in lane C, after 841 and 842). **Waits on:** D210, D212, D216, D217, D218.

### Task 849: tool listing and calls (M)
- **Files.**
  - `services/mcp-tool-call.service.ts`: `call(name, input, context): Promise<CallToolResult>`.
  - `interfaces/i-mcp-call-context.ts` (`cancelSignal`, `progress` or `null`).
  - `exceptions/mcp-tool-input-invalid.exception.ts` (`mcpToolInputInvalid`, exit `2`).
  - `constants/mcp-limits.constant.ts`: the heartbeat interval (10 s) and the result cap (40,000 characters).
  - Wire `tools/list` and `tools/call` in `mcp-server.service.ts`.
- **Behaviour.**
  - `tools/list` returns `listTools` for the program, `--allow` and `--toolsets`.
  - `tools/call`:
    - checks the name, answering `-32602` with the flag to restart with;
    - validates the input with Ajv and gives an actionable message;
    - queues;
    - runs `runCommandLine` with the forced arguments;
    - frames the result per design §5.1: `isError` when `exitCode !== 0`, the document attached; over the cap, writes
      `<tmp>/stainlex-mcp/<sha256>.json` and names it.
  - Cancellation aborts that call only.
  - The heartbeat covers running and queued calls that carry a `progressToken`.
- **Tests** (`mcp-tool-call.service.spec.ts`):
  - `it('returns the stdout bytes of the same command line')`;
  - `it('sets structuredContent and the exit code in _meta')`;
  - `it('sets isError on exit 1 and keeps the document')`;
  - `it('returns a usage error as isError with exit 2')`;
  - `it('returns a tool error for an unknown input field')`;
  - `it('answers a hidden tool with -32602 naming the flag')`;
  - `it('runs a second call only after the first ends')`;
  - `it('sends progress to a queued call')`;
  - `it('a cancelled build stops only its own core and the next call succeeds')`;
  - `it('answers the next call after an internal error')`;
  - `it('writes a result over the cap to a content-addressed file and names it')`;
  - `it('lists only read tools and read options at --allow read')`.
- **Commit:** `feat(cli): MCP tool listing and calls over the CLI registry (M11 task 849)`. **Depends on:** 843, 848.
  **Waits on:** D215, D217.

### Task 857: long descriptions and summaries in the registration (M)
- **Files.**
  - Each command's registration gains `.summary(<the current one-liner>)` and `.description(<the lead paragraph now
    in docs/cli/commands/<page>.md>)`, worded to say when to use the command, under 4,096 characters.
    `--help` lists show the summary.
  - `CliCommandDocService` gains `summary`.
  - `cli-reference-render.mjs` renders the lead paragraph inside the generated block, and the reference tables use
    the summary. The hand-written copy above each block is deleted.
- **Tests:**
  - `it('gives every servable command a description under 4,096 characters')`;
  - `it('renders the lead paragraph from the registration')`;
  - `pnpm docs:cli`, then `--check`.
- **Commit:** `feat(cli): command descriptions and summaries live in the registration (M11 task 857)`.
  **Depends on:** 848 (stacked in lane C). **Waits on:** D210.

### Task 850: docs generated from the registry (S)
- **Files.**
  - `cli-reference-render.mjs`: each command page gains an **Agent access** line. It gives the lowest level, the
    toolset, the forced `--offline` where one applies, or "not served over MCP" with the reason.
  - The `mcp` page's generated block gains the tool table and the install lines of appendix §B. The lines are written
    with `stainlexVersion` between `<!-- x-release-please-start-version -->` and `<!-- x-release-please-end -->`.
    `docs/cli/commands/mcp.md` joins `extra-files` in `release-please-config.json`.
  - `explain.md` gets its prose skeleton.
  - `docs/agents/stainlex-mcp.md` and its `docs/agents/index.md` row.
- **Tests:**
  - `it('renders the agent access line from the effect table')`;
  - `it('renders the pinned install lines between release-please markers')`;
  - `it('keeps --check green after release-please bumps the version')` (simulate the bump with the release package's
    extra-files updater);
  - `pnpm docs:cli`, then `--check`.
- **Commit:** `docs(cli): agent access, the MCP tool table and pinned install lines (M11 task 850)`.
  **Depends on:** 849, 857.

### Task 851: the generated agent skill (S)
- **Files.**
  - `apps/cli/tools/generate-agent-skill.mjs` with `--check`. It writes `skills/stainlex/SKILL.md`: `name` and
    `description`, the pinned install lines between release-please markers, the access levels and toolsets, one line
    per **group** with its commands, and the instruction to trust the live tool list and `stainlex <command> --help`
    over this file.
  - The skill joins `extra-files`, and the generator's `--check` joins `pnpm harness`.
- **Tests:**
  - `it('lists every group and its commands')`;
  - `it('is current against the registry')`;
  - `it('names no hosted Stainless identifier')`.
- **Commit:** `feat(cli): an agent skill generated from the CLI registry (M11 task 851)`. **Depends on:** 850.
  **Waits on:** D219.

### Task 852: spec support (S)
- **From v1 task 852:**
  - `prepareMcpWorkspace(root)`, with the fixture, git history, release tag and local bare `origin`;
  - the release helpers moved;
  - `runEgressControl` moved into `test/support/egress-sentinel.mts`.
- **New:** `withEmptyCache()`, which points `STAINLEX_CACHE_DIR` at a fresh empty directory for one spec.
- **Commit:** `test(cli): MCP fixture workspace, empty cache and the shared egress control (M11 task 852)`.
  **Depends on:** none.

### Task 853: in-process acceptance (M, heavy)
- **Note (2026-12-25, M11 lane C review I-3, binding):** the egress run must be able to see every leak. So:
  - the workspace has a Python and a Go target beside the TypeScript one, and `GOMODCACHE` starts empty;
  - a second case runs `diff` and `release status` in a partial (blobless) clone;
  - git and Go both receive the sentinel's address (git through `http.proxy`, Go through `GOPROXY`), and each has its own
    positive-control request.
- **Note (2026-12-25, task 840 spike, binding):** `vitest.config.ts` needs `test.server.deps.inline: [/@modelcontextprotocol/, 'eventsource']` before any spec imports `@modelcontextprotocol/client` (added by 841's fix round).
- **Files.** `apps/cli/src/services/mcp.acceptance.spec.ts`: the real core, the v2 client in memory, and the 852
  workspace. It is added to `processSpecs`.
- **Tests.**
  - **`f47-acceptance-2`.** `client_setings` gives `Config/UndocumentedKey` at its location. The call is `isError`
    only if lint's exit is non-zero at `--fail-on error`.
  - **`f47-acceptance-3`.**
    - At `read`, `build` is not listed.
    - At `write`, `build` writes only the output paths, with `--offline` forced on a warm cache.
    - `integrate` is `mcpToolInputInvalid`.
    - A `.git` at the output path gives `outputPathNotOwned`.
  - **`f47-acceptance-4`.** `migrate` at `read` leaves `hashTree` unchanged and offers no `write` or `out` field.
  - **`f47-acceptance-5`.** With `withEmptyCache()` and the egress sentinel started,
    `it('records the positive-control request')` passes first. Then, at `--allow read` and `--allow write` with
    `--toolsets all`, **every listed tool** is called with a minimal valid input, and `attempts` stays `[]`. A tool
    that fails offline must fail with a diagnostic, never reach out.
  - **`it('prints one JSON value for every servable command')`.** At `--allow remote --toolsets all`, with network
    stubbed, stdout parses for every servable command and validates against `schema --result` where a schema exists.
    The commands with none (`monitor bundle` today) are listed in the test and in the names page as follow-ups.
  - `it('returns identical bytes for two runs of every read tool')`.
  - `it('builds twice in one session')`.
  - `it('explain answers a code and a key')`.
- **Commit:** `test(cli): F47 acceptance 2-5, empty-cache egress and one JSON value per command (M11 task 853)`.
  **Depends on:** 849, 852.

### Task 854: the stdio conformance run (M, heavy)
- **Note (2026-12-25, task 840 spike, binding):** same `server.deps.inline` line as 853; drive the server through `serveStdio`, testing both 2025-11-25 and 2026-07-28 clients.
- **Files.** `test/e2e/m11-stainlex-mcp.e2e.spec.ts`. It uses `createMcpStdioSession` (v2 client; design §7) on
  `node apps/cli/dist/main.js mcp --cwd <workspace> [--allow write]`, with `sentinel.environment` and an explicit
  timeout. The session is written at `test/support/mcp-stdio-session.mts` if M8 has not.
- **Tests.**
  - `f47-acceptance-1`: `listTools()` at `read` and `write` equals the catalogue; `lint` byte-equal to
    `stainlex lint --format json`; `build` at `write` equal with the paths set aside, and `hashTree` equal.
  - `it('writes only JSON-RPC lines to stdout across every tool')`.
  - `it('exits 0 when the client closes stdin')`.
  - `it('leaves no child process when stdin closes during a build')`, which checks the process table for the spawned
    PIDs.
- **Commit:** `test(e2e): the stainlex mcp conformance run over stdio (M11 task 854)`. **Depends on:** 853 and the M8
  session.

### Task 855: wiki notes and names (S)
- **Files.**
  - **F47.** A dated amendment: the derived tools, access levels and toolsets, appendix §E, no resources, and the
    corrected parity line. It also records the reason for an MCP server as well as a skill (D219).
  - **F42.** Rows for `stainlex mcp [--cwd] [--allow] [--toolsets]` and `stainlex explain <subject>`.
  - **F4.** A note on `meaning`.
  - **`wiki/04-migration/from-stainless-files-v1.md`.** One line: replace `stl mcp` with the pinned `npx` line.
  - **Other.** The `README.md` command list, the phase 3 names page entries, the follow-ups from 853, and the folder
    index rows.
- **Commit:** `docs(wiki): F47 amendment, F42 and F4 notes, the M11 names (M11 task 855)`. **Depends on:** 849, 851.

### Task 856: M11 proof and close (S)
- **Files.**
  - `wiki/07-implementation/phase-3/m11-stainlex-mcp-proof-v1.md`;
  - the F47 status "built; sign-off pending";
  - the folder index.
- **Gate.**
  - `pnpm check` green on Windows;
  - `tsc` clean;
  - `verify-wiki`;
  - `generate-exports`;
  - `check-phase-gate.py --self-test`.
- **Commit:** `docs(wiki): M11 proof (M11 task 856)`. **Depends on:** 853, 854, 855.

---

## Self-review

| Design section or ruling | Tasks |
|---|---|
| §2.2 the generic seam; D210 | 841, 843, 849 |
| §2.3 nested run, signals, leaks | 841 |
| §2.4 lifecycle, teardown, crash policy | 848, 854 |
| §3 deriving a tool; descriptions | 843, 857 |
| §4 effects, fail closed, forced `--offline`, toolsets; D211, D212 | 842, 843, 853 |
| §5.1 framing, `isError`, size cap; D215 | 849, 853 |
| §5.2 `explain`; D214 | 844–847 |
| §5.3 instructions; D218 | 848 |
| §6 determinism, empty-cache egress | 852, 853, 854 |
| §7 S21a (D216), the stdio session | 840, 854 |
| D213 amendment | 853, 855 |
| D217 queue, heartbeat, stdin teardown | 841, 848, 849 |
| D219 pinned install lines, skill, why MCP | 850, 851, 855 |
| F47 acceptance 1–5 | 854; 853 |
| Challenge plan defects 1–5 | 848 and 841 (1); 853 (2, 5); 840 (3); lane C (4) |

**Consistency.** There is no "TBD". Every name is on the decision log's names list. The briefs for 844–846 point at
v1's unchanged briefs.
