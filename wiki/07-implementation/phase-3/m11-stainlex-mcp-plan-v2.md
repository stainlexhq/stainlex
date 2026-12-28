---
title: M11 plan (v2) — tasks 840–857, stainlex mcp (F47)
version: 2
status: draft 2026-12-24, revised 2026-12-25 after the challenge round; written for the final rulings D210–D219, pending the user's morning review
milestone: M11
supersedes: m11-stainlex-mcp-plan-v1.md (kept unchanged)
---

# M11 plan (v2)

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m11-stainlex-mcp-plan-tasks-2-v2.md). Read the [M11 design v2](m11-stainlex-mcp-design-v2.md) and its
> [appendix](m11-stainlex-mcp-design-appendix-v2.md) once. A brief cites a design section and never restates it.

**Goal.** Ship `stainlex mcp`, stainlex's own MCP server over stdio. Every servable CLI command is a tool, derived
from the commander registry, never hand-written. It is read-only and offline by default; `--allow write|remote`
widens access and `--toolsets` widens the command groups. Each result is the command's own `--format json` document.
M11 also ships `stainlex explain`, and docs and an agent skill generated from the registry. Stainlex is the
open-source SDK generator with the full functionality of Stainless and native `stainless.yml` migration.

**Spec.** [F47](../../02-spec/f47-stainlex-mcp.md), amended by D213, D214 and D218 (task 855);
[F42](../../02-spec/f42-stainlex-cli.md); [F4](../../02-spec/f04-diagnostics.md). D210–D219 and the challenge outcome
are on the [M11 decision log](../../06-decisions/decision-log-phase-3-m11-v1.md). The SDK pin is S21a on
[stack decisions v8](../stack-decisions-v8.md).

**Cross-milestone dependencies.**
- Task **840** installs S21a: `@modelcontextprotocol/server` and `@modelcontextprotocol/client` 2.6.0 exact.
- Task **854** consumes M8 v2's `createMcpStdioSession`, built on the v2 client (design §7). If M8 does not provide
  it, 854 writes it at the named path.
- M11 consumes no M19 task.

## Global constraints

- **Engineering standards** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)):
  - production files ≤ 300 counted lines, functions ≤ 60, complexity ≤ 8, cognitive ≤ 10; tests ≤ 800 lines;
  - `I`-prefixed interfaces, typed `DomainException`s, detailed JSDoc;
  - no `any`, no inline object types, no unnecessary `as`, no `eslint-disable`;
  - existing placement suffixes only.
- **No hand-written tool.** No `mcp-*` file names a specific command. The only per-command data is the effect rows
  (D211).
- **Fail closed.** An unclassified option is unservable. Any network I/O is `remote`. `--offline` is forced below
  `remote`.
- **Stdout.** While serving, only the SDK transport writes stdout.
- **Network.** Only task 840's install goes online. Every spec runs offline.
- **Wiki edits.** Dated appends to spec pages only.
- **Test runs.** `--maxWorkers=2`; implementers run the affected specs, ESLint on changed files and `pnpm typecheck`.
  Real-build specs join `processSpecs`.
- **Commits.** One local commit per task, no trailers, never `--no-verify` or `git stash`. Only the controller pushes.

## Review focus

1. **A new command or option needs MCP code, or goes unclassified.**
   - `it('round-trips every servable command through its derived schema')` (843);
   - `it('fails when any registered option is unclassified')` (842).
2. **The network below `remote`.**
   - `f47-acceptance-5`: every tool at every level, empty cache (853);
   - `it('forces --offline on build and diff below remote')` (843).
3. **A write at read access.**
   - `it('lists only read tools and read options at --allow read')` (849);
   - `f47-acceptance-4` (853).
4. **The integrated branch.** `it('never offers integrate, push, resume or config-branch at any level')` (843).
5. **The result differs from the CLI, or a failure is hidden.**
   - `it('sets isError on exit 1 and keeps the document')` (849);
   - the stdio byte comparison (854).
6. **A flag-like value is read as a flag.** `it('passes a value starting with a dash as a value')` (843).
7. **Stdout pollution.** `it('writes only JSON-RPC lines to stdout across every tool')` (854).
8. **A process outlives stainlex.**
   - `it('a repeat SIGINT kills every live core, nested ones included')` (841);
   - `it('kills every live nested core when stdin ends mid-call')` (848);
   - `it('a cancelled build stops only its own core and the next call succeeds')` (849).
9. **Docs drift.** The `--check` modes of 850, 851 and 857 run in `pnpm harness`.

---

## Task index

| Task | Lane | Size | What | Depends on |
|---|---|---|---|---|
| 840 | A | S | Spike: S21a install, U-1, U-2, protocol negotiation | — |
| 841 | B | M | `IOutputStreams`; the nested run; live-core signals; leak assertions | — |
| 842 | C | M | `CommandEffect`, per-option effects with `omittedEffect`, the golden list, the audit | 841 |
| 843 | C | M | `McpToolCatalogueService`: tools, toolsets, forced arguments, arguments; the round-trip | 842 |
| 844 | D | M | Diagnostic meanings in the generated catalogue | — |
| 845 | D | S | `IStainlexCore.describeConfigKey` | — |
| 846 | D | S | `ConfigSchemaPathService` | — |
| 847 | C | M | `stainlex explain <subject>` | 842, 844, 845, 846 |
| 848 | C | M | `stainlex mcp`: flags, the v2 stdio lifecycle, teardown, crash policy, instructions | 840, 847 |
| 849 | E | M | `tools/list`, `tools/call`: validation, queue, framing, size cap, cancel, heartbeat | 843, 848 |
| 857 | C | M | Long descriptions and summaries in the registration; lead paragraphs generated | 848 |
| 850 | F | S | Docs from the registry: the agent-access line, the tool table, pinned install lines | 849, 857 |
| 851 | F | S | The generated, release-pinned agent skill | 850 |
| 852 | G | S | Spec support: the fixture workspace, an empty-cache helper, the shared egress control | — |
| 853 | H | M | In-process acceptance: F47 2–5, empty-cache egress per level, one JSON value per command | 849, 852 |
| 854 | H | M | The stdio conformance run: F47 1, stdout hygiene | 853, M8 session |
| 855 | F | S | Wiki notes: the F47 amendment, F42 and F4 rows, the migration line, README, names | 849, 851 |
| 856 | H | S | M11 proof and close | 853, 854, 855 |

**Sizes.** 8 S and 10 M, 0 L: 18 tasks. Tasks 858–869 are spare.

**Critical path.** 841 → 842 → 843 → 849 → 853 → 854 → 856: M, M, M, M, M, M, S. A parallel chain,
841 → 842 → 847 → 848 → 857 → 850 → 851 → 855 → 856, is one task longer but carries four S tasks. It feeds 849 at
848.

## Lanes

At most 5 lanes run at once, under the cap of 12. Only 853 and 854 are heavy, and they run in sequence.

| Lane | Tasks | Runs with | Heavy |
|---|---|---|---|
| A | 840 | B, D, G from the start | no |
| B | 841 | A, D, G | no |
| C | 842 → 843; then 847 → 848 → 857 | stacked in this order, because all five edit `cli-command-groups.constant.ts`, `command-registration.service.ts` or `cli-program.service.ts` | no |
| D | 844 ∥ 845 ∥ 846 | A, B, G; they feed 847 | no |
| E | 849 | after 843 and 848 | no |
| F | 850 → 851 → 855 | after 849 and 857 | no |
| G | 852 | from the start | no |
| H | 853 → 854 → 856 | last | 853, 854 |

Lane C is serial on purpose (plan defect 4 of the challenge round). Task 847 lands after 842 and before 848, so the
two never edit the registration files at the same time.

---

### Task 840: spike, S21a and the v2 API (S)
- **Question.** Do `@modelcontextprotocol/server` and `@modelcontextprotocol/client` 2.6.0, exact, install in
  `apps/cli` under the supply-chain rules, and give what design §2, §5.1 and D216 lean on?
- **Do.** `pnpm install`. If the trust policy refuses the install, report it and stop. A throwaway spec under
  NodeNext:
  - imports the low-level `Server`, `@modelcontextprotocol/server/stdio`, the client and the in-memory transport;
  - lists a tool with a raw JSON Schema `inputSchema`, directly or through `fromJsonSchema()` (U-1);
  - returns `structuredContent`, `_meta` and `isError`;
  - sends progress for a `progressToken`;
  - cancels through `ctx.mcpReq.signal`;
  - ends stdin (U-2).

  Run cancel and progress twice: once with a client that negotiates 2025-11-25, once with 2026-07-28. Run
  `pack-cli.spec.ts` and `release-shrinkwrap.install.spec.ts` with the dependencies added.
- **Not run by hand.** U-3 (skills discovery) and U-4 (the client install lines) are answered by documentation
  (appendix §B, §D). No developer's user config is written.
- **Pass.** Everything imports and compiles, and the findings are recorded. **Fallback.** If v2 blocks, fall back to
  `@modelcontextprotocol/sdk` 1.32.3 (S21) in the same single file, and record it for a stack-decisions amendment.
- **Files.** `apps/cli/package.json`, `pnpm-lock.yaml`. **Commit:** `chore(cli): MCP SDK v2 for stainlex mcp
  (M11 task 840)`. **Depends on:** none. **Waits on:** D216.

### Task 841: output streams and the nested run (M)
- **Files.**
  - `interfaces/i-output-streams.ts`.
  - The reporter's third constructor argument; `constants/process-output-streams.constant.ts`, passed by `main.ts`
    and `generate-cli-reference.mjs`.
  - `interfaces/i-command-line.ts` (`arguments`, `startDirectory`, `cancelSignal`).
  - `interfaces/i-command-line-result.ts` (`exitCode`, `stdout`, `stderr`).
  - `ICommandRun.runCommandLine` and `ICommandRun.killLiveCores()`, which the stdin-close path of 848 calls.
  - `cli-program.service.ts` (or `services/nested-command-run.service.ts` past 300 lines):
    - the live-core set; first signal stops every live core, repeat kills every live core;
    - `runNestedCommandLine` per design §2.3;
    - `finally` removes the core from the set after `stop()`.
- **Tests** (`cli-program.nested-run.spec.ts`):
  - `it('returns the stdout of a nested lint --format json')`;
  - `it('writes nothing to the process streams during a nested run')`;
  - `it('a cancel stops only the nested core')`;
  - `it('a repeat SIGINT kills every live core, nested ones included')`;
  - `it('killLiveCores kills a running nested core synchronously')`;
  - `it('returns exit 2 and the usage text for an unknown option')`;
  - `it('leaves process.env and process.cwd unchanged after a nested run')`;
  - `it('hands Prism an absolute spec path')` (`prism.mock-server.ts:152` uses `process.cwd()`).

  Existing `cli-program.*.spec.ts` pass unchanged.
- **Commit:** `feat(cli): output streams port and nested command-line runs (M11 task 841)`. **Depends on:** none.
  **Waits on:** D210.

### Task 842: effects, per option, fail closed (M)
- **Files.**
  - `enums/command-effect.enum.ts`.
  - `interfaces/i-cli-command-entry.ts` (`path`, `effect | null`, `optionEffects`).
  - `interfaces/i-cli-option-effect.ts` (`long`, `effect`, `omittedEffect: CommandEffect | null`).
  - `ICliCommandGroup.commands: readonly ICliCommandEntry[]`, with every row from appendix §A and **every option of
    every command** listed.
  - `constants/global-option-effects.constant.ts`.
  - `cli-reference-render.mjs` reads `entry.path`.
  - `apps/cli/src/constants/command-effects.golden.json`, the resolved effect of every (command, option).
- **Audit.** Read each action. A row may be lowered from appendix §A only with code evidence recorded in the report
  and an empty-cache case in 853.
- **Tests** (`cli-reference.spec.ts`):
  - `it('fails when any registered option is unclassified')`;
  - `it('fails when an option effect names an option the command lacks')`;
  - `it('matches the golden list of resolved effects')`;
  - `it('gives every group a null effect and every leaf a non-null one')`.
- **Commit:** `feat(cli): a safety effect for every command and option, failing closed (M11 task 842)`.
  **Depends on:** 841 (the same files, stacked). **Waits on:** D211, D212.

### Task 843: `McpToolCatalogueService` (M)
- **Files.**
  - `ICliOptionDoc` gains `attributeName` and `negate`.
  - `interfaces/i-mcp-tool-definition.ts` (`name`, `title`, `description`, `inputSchema`, `annotations`,
    `commandPath`, `forcedArguments`).
  - `interfaces/i-mcp-tool-annotations.ts`, `interfaces/i-mcp-tool-input.ts`.
  - `enums/mcp-access.enum.ts`.
  - `services/mcp-tool-catalogue.service.ts`:
    - `listTools(commands, groups, access, toolsets)`;
    - `toArguments(tool, command, input)`;
    - `resolveToolsets(slugs, groups)`;
    - each per design §3 and §4.
- **Tests** (`mcp-tool-catalogue.service.spec.ts`, over the real registry):
  - `it('round-trips every servable command through its derived schema')`;
  - `it('never offers integrate, push, resume or config-branch at any level')`;
  - `it('forces --offline on build and diff below remote')`;
  - `it('lists only read tools and read options at --allow read')`;
  - `it('lists 8 tools at the defaults and 26 at remote with all toolsets')`;
  - `it('passes a value starting with a dash as a value')`;
  - `it('derives skipUnsupported and target on build')`;
  - `it('fails on an argument named like an option')`;
  - `it('refuses an unknown toolset naming the valid slugs')`.
- **Commit:** `feat(cli): derive MCP tools and command lines from the CLI registry (M11 task 843)`.
  **Depends on:** 842. **Waits on:** D210, D212.

### Task 844: diagnostic meanings in the catalogue (M)
v1 task 842's brief, unchanged. **Commit:** `feat(diagnostics): carry each code's meaning in the generated catalogue
(M11 task 844)`. **Depends on:** none.

### Task 845: `IStainlexCore.describeConfigKey` (S)
v1 task 843's brief, unchanged. **Commit:** `feat(core): describeConfigKey over the migrate classification (M11 task
845)`. **Depends on:** none.

### Task 846: `ConfigSchemaPathService` (S)
v1 task 845's brief, unchanged; the file is `apps/cli/src/services/config-schema-path.service.ts`. **Commit:**
`feat(cli): resolve a config schema subtree by key path (M11 task 846)`. **Depends on:** none.

### Task 847: `stainlex explain <subject>` (M)
- **Files.** `services/explain-command.service.ts`, registered after `schema`, with a "Get started" row and effect
  `read`. Also:
  - `interfaces/i-explain-json-report.ts`, `i-diagnostic-explanation.ts`, `i-config-key-explanation.ts`;
  - `enums/explain-subject-kind.enum.ts`;
  - `schemas/explain-result.schema.ts`, added to the `resultSchema` union at `schemaVersion` 7;
  - `exceptions/explain-subject-not-found.exception.ts`, with code `explainSubjectNotFound`, exit `2`, naming the
    nearest code and the nearest key.

  The description states the subject syntax.
- **Tests** (`cli-program.explain.spec.ts`):
  - `it('explains Config/UndocumentedKey with severities, owner and meaning')`;
  - `it('explains targets.node with its classification and schema subtree')`;
  - `it('refuses an unknown subject naming the nearest code and key')`;
  - `it('prints a document that validates against schema --result')`.
- **Commit:** `feat(cli): stainlex explain for diagnostic codes and config keys (M11 task 847)`.
  **Depends on:** 842, 844, 845, 846. **Waits on:** D214.

Tasks 848–857 and the self-review are on [tasks 2](m11-stainlex-mcp-plan-tasks-2-v2.md).
