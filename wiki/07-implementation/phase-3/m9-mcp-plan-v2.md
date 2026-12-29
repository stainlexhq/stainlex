---
title: M9 MCP server plan (v2) — constraints, review focus, task index, lanes, estimate and tasks 740–751
version: 2
status: draft 2026-12-24, written for D190–D199 as revised in the challenge round; awaiting the maintainer's review
milestone: M9
---

# M9 MCP server plan

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m9-mcp-plan-tasks-2-v2.md) (752–767) and [tasks 3](m9-mcp-plan-tasks-3-v2.md) (770–779). Read the
> [M9 design v2](m9-mcp-design-v2.md), [part 2](m9-mcp-design-2-v2.md) and the
> [evidence appendix](m9-mcp-design-appendix-v2.md) once; a brief cites a section or an `E-n` row, never restates it.

**Goal.** When `targets.typescript.options.mcp_server` is set, the TypeScript SDK gains `packages/mcp-server` at
Stainless parity (D191–D199, endpoint tools included); proved by `tsc` on the generated server, an MCP conformance run
over stdio and HTTP against the mock server, and goldens for petstore-v3, Spotify and Honcho.

**Spec.** [F31](../../02-spec/f31-mcp-server.md); decisions D190–D199 on
[decision log — phase 3, M9](../../06-decisions/decision-log-phase-3-m9-v1.md).

**Branches.** An integration branch `feat/m9-mcp-server` from the M8 v2 integration tip; lanes stack on it in
`C:/AtoaWorkspace/stainlex/worktrees/<lane>` (check a lane is free first). Draft PRs only.

## Global constraints

- **Engineering standards** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)): file ≤ the caps, `I`-prefixed interfaces, typed
  exceptions, no `eslint-disable`, detailed JSDoc. Services flat under `packages/targets/typescript/src/services/`
  as `mcp-*.service.ts`; templates under `packages/targets/typescript/runtime/mcp-server/` (runtime rule: the pins'
  shape, written fresh, never copied), listed in `apps/action/tools/ship-assets.mjs`.
- **R56.** MCP services import the SDK model and writer-kit only, never `@stainlex/config`.
- **Evidence.** Each shape cites its `E-n` row in a code comment or is marked UNCONFIRMED with its U-row.
- **P3.** Goldens and the determinism compare on every lane tip; no time or randomness in output.
- **P8.** No network in a spec; Deno and the MCP stack come from the seeded caches (S-7). No banned host name.
- **No regression.** Without `mcp_server`, TypeScript output is byte-identical (gate test in M8 727).
- **Seams.** Consume M8 v2's S-1 to S-8 ([part 2](m9-mcp-design-2-v2.md) §1, reconciled 2026-12-25: S-1 → 704, 706;
  S-2 → 708; S-3 → 718–720; S-4/S-7 → 702, 724; S-5 → 722, 723, 727; S-6 → 709, 725; S-8 → 726); a seam that
  lands with a different shape is a dated note on the task, not a local workaround.

## Review focus

Each failure mode is pinned by a named test; a reviewer checks it exists and fails without the fix.
1. **Output changes without MCP.** `it('writes no mcp file and the same bytes without mcp_server')` (M8 727).
2. **A sandbox escape.** The [part 2](m9-mcp-design-2-v2.md) §7 tests (749, 779), on native Windows and ubuntu.
3. **A blocked method starts Deno.** `it('rejects a blocked method before starting deno')` asserts zero spawns (747).
4. **A client config breaks.** `it('keeps every Stainless flag and env name')` against E-5's list (744).
5. **A hosted name leaks.** The guard over every fixture's output (761).
6. **The server does not compile.** `tsc` on each fixture's server (765).
7. **Docs search drifts from Stainless.** `it('ranks a name match above a description match')` (R51) (750).
8. **A header widens permissions.** `it('never widens the operator set from a header')` (751).
9. **A raw verb bypasses permissions.** `it('refuses a raw client.delete to a blocked path')` (778).
10. **A credential reaches the sandbox.** `it('finds no credential in the sandbox environment')` (778).

## Task index

| Tasks | Lane | Sizes | What | Waits on |
|---|---|---|---|---|
| 740, 742 | core | 1 M, 1 S | Config notes, MCP names (the module skeleton is M8 727) | M8 704, 706, 708, 727; M19 1503/1504 |
| 743–746 | server | 3 M, 1 S | `methods.ts`, flags, `server.ts`, instructions | M8 727 |
| 777, 747, 748, 778, 749, 779 | sandbox | 3 L, 3 M | Spike, code tool, worker, host-side gate, sandbox suites | 743, 744; S-7 |
| 750 | docs | 1 M | Local docs search over a JSON index | M8 727; S-3 (M8 718–720) |
| 751–752 | http | 1 L, 1 S | Auth, HTTP, narrow-only overrides, OAuth metadata | 744, 745 |
| 753–756 | package | 2 M, 2 S | Package files and build, MCPB, README, SDK README section | M8 727 |
| 757–758 | distribution | 2 M | Release wiring, Docker | 753; S-6 (M8 709, 725) |
| 759 | worker | 1 L | Cloudflare Worker with the OAuth flow | 745, 750, 751 |
| 760–761 | registry | 1 M, 1 S | Refusal rows and matrix, hosted guard and determinism | 743 |
| 770–774 | endpoints | 1 L, 2 M, 2 S | `--tools=all` endpoint tools, Worker endpoint tools, Registry metadata | 743, 745, 760, 778 |
| 762–765 | proof | 2 L, 2 M | Conformance driver and scenarios, `build` checks, goldens (once) | 749, 750, 752, 753, 759, 773; S-5 (M8 722, 723, 727) |
| 767, 775, 776 | close | 1 S, 1 M, gate | User docs and F31 note, proof page, gate | all |

Task 766 (competitor MCP importer rows) moved to M19's importer tables; M9's gate does not wait on it.

**Sizes.** 36 tasks (741 is M8 727): 9 S (742, 746, 752, 754, 756, 761, 767, 772, 774), 18 M, 8 L (747, 748, 751, 759, 762, 764, 770,
778) and the gate (776).

## Lanes and order

Twelve lanes at most; at most five heavy (Deno, builds, conformance) at once. Heavy: sandbox, proof, worker.

| Lane | Chain | Starts after |
|---|---|---|
| core | 740 ∥ 742 | 740 after M8 704 and M19 1503/1504; 742 after M8 727 |
| server | 743 ∥ 744 → 745 → 746 | M8 727 |
| sandbox (heavy) | 777 → 747 → 748 → 778 → 749 → 779 | 743, 744 |
| docs | 750 | M8 727 and 719 |
| http | 751 → 752 | 745 |
| package | 753 → 754 → 755 → 756 | M8 727 |
| distribution | 757 ∥ 758 | 753 and M8 709, 725 |
| worker (heavy) | 759 | 750, 751 |
| registry | 760 → 761 | 743 |
| endpoints | 770 → 771 → 772 → 773; 774 | 760 and 778 (772 after 759; 773 after 763; 774 after 757) |
| proof (heavy) | 762 → 763; 765 → 764 | 762 after 749, 750, 752, 753; 765 after 759; 764 after 765 and 773 |
| close | 767 → 775 → 776 | every lane |

**Merging.** core, then server, then sandbox, docs and package in that order; http, registry, distribution; worker;
endpoints; proof; close. The next lane rebases. Goldens are written once, in 764, after the endpoint tools.

**Critical path.** M8 727 → 743 (1 h) → 777 (1 h) → 747 (1.75 h) → 748 (1.75 h) → 778 (1.75 h) → 749
(1 h) → 762 (1.75 h) → 763 (1 h) → 773 (1 h) → 764 (1.75 h) → 775 (1 h) → 776 (1.75 h) ≈ 16.5 h after M8 727.

**Estimate** (estimating-build-progress: S ≈ 30 min, M ≈ 1 h, L ≈ 1.75 h, gate ≈ 1.75 h, each with review and a fix
round): 4.5 h (S) + 18 h (M) + 14 h (L) + 1.75 h = **about 38 agent hours** of task work; the critical path plus a 25%
buffer is **about 21 agent hours wall clock** after M8 727 lands.

---

## Core (740–742)

### Task 740: honour the F31 keys in config and migrate (M)
- **Note (2026-12-25, M8 727 review, binding):** lands only after 745, 747 and 750. Until then `Config/NotYetHonoured` keeps a
  build with a stub server from exiting 0.
- **Files.** `enable_all_resources` on `mcp_server` is registered through M19's schema tasks 1503/1504 (M19 owns
  `targets-config.schema.ts`) and gains its member in `IMcpServerConfig` (`packages/config/src/interfaces/`); here: `packages/config/src/constants/honoured-keys.constant.ts`, `deprecated-keys.constant.ts`,
  `key-ownership.constant.ts` (regenerated); `packages/config/src/services/unhonoured-key-report.service.ts`
  (`Config/KeyNotApplicable` for a differing `mcp_server.publish.release`); F31 front-matter gains
  `enable_all_resources`.
- **Behaviour.** D198: every F31 key leaves `Config/NotYetHonoured`; `enable_get_agentic_help_tool` and
  `enable_all_resources` raise `Config/Deprecated` (Note, D198's wording) with `detail`; `host.stainless` unchanged.
- **Tests.** `it('notes enable_all_resources as deprecated')` (the Honcho config); `it('warns when the MCP release
  branch differs from the SDK')`; `it('raises MCP/NoToolsEnabled when both tools are off')`.
- **Interfaces.** None new. **Commit:** `feat(config): honour the F31 MCP keys (F31, D198)`.
- **Depends on:** M8 704 and 706; M19 tasks 1503/1504. This task alone raises `Config/KeyNotApplicable`.

### Task 741: see M8 727
The module (`typescript-mcp.module.ts`, `mcp-server-writer.service.ts`, the TypeScript writer's append, stub tools, the
docs-index file from `context.sdkJson`, the byte-identical gate without `mcp_server`) is built by M8 727.

### Task 742: MCP names (S)
- **Files.** `services/mcp-naming.service.ts`; `constants/mcp-name-suffix.constant.ts`.
- **Behaviour.** Server name `<snake sdk package>_api` (E-7), Claude name `<snake mcp package>_api` (E-54), bundle
  file `<server name>.mcpb` (E-37), credential env names in client-option order, the `x-<api>-<option>` header names
  (E-26).
- **Tests.** `it('names stainless_api_sdk_api from @stainless-api/sdk')`; `it('names coingecko_coingecko_typescript_api')`.
- **Commit:** `feat(target-typescript): MCP server names (F31)`. **Depends on:** M8 727.

## Server (743–746)

### Task 743: `src/methods.ts` (M)
- **Files.** `services/mcp-methods-file.service.ts`; `runtime/mcp-server/src/methods-resolver.ts` fragment for
  `allowedMethodsForCodeTool` and `blockedMethodsForCodeTool`.
- **Behaviour.** `SdkMethod[]` of methods whose `method.mcp.isExposed` is true (S-2, M8 708) in resource-declaration order with call name, dotted name,
  verb and path (E-12); the unanchored resolution as written (E-12); `mcp: false` drops a method (D198).
- **Tests.** `it('leaves out a method whose resource sets mcp false')`; `it('resolves GET-only plus allowed minus
  blocked')`; `it('matches patterns unanchored')`.
- **Commit:** `feat(target-typescript): MCP method registry (F31)`. **Depends on:** M8 727, 708.

### Task 744: flags, environment and query options (M)
- **Files.** `runtime/mcp-server/src/options.ts`; `runtime/mcp-server/src/logger.ts`.
- **Behaviour.** D193 and E-5, E-5b, E-6, E-34; one notice each for `stainless-sandbox`, `stainless-api`, a hidden
  `--stainless-api-key` (no environment default), `--tools=dynamic`, `--client`, `--capability`; `--tools` takes
  `code`, `docs` (and `all` with its filters after 770).
- **Tests.** `it('keeps every Stainless flag and env name')`; `it('runs locally and notes the stainless-sandbox
  value')`; `it('reads MCP_SERVER_PORT')`; `it('never mentions STAINLESS_API_KEY')`; `it('notes and ignores
  --stainless-api-key')`.
- **Commit:** `feat(target-typescript): MCP server flags (F31, D193)`. **Depends on:** M8 727.

### Task 745: `src/server.ts` (M)
- **Files.** `services/mcp-server-file.service.ts`.
- **Behaviour.** From `typescriptTarget.mcpServer`, E-7 to E-9: `McpServer` with name, version and instructions; lazy client from the model's client
  options and env names with `X-Stainless-MCP` (omitted when `isStainlessHeadersOmitted`); list and call handlers;
  `logging/setLevel`; `selectTools` honouring build-time `isCodeToolEnabled` / `isDocsToolEnabled`.
- **Tests.** `it('omits the code tool when enable_code_tool is false')`; `it('returns an error result when the client
  cannot be built')`; `it('drops X-Stainless-MCP when stainless headers are omitted')`.
- **Commit:** `feat(target-typescript): MCP server entry (F31)`. **Depends on:** 742, 743, 744.

### Task 746: `src/instructions.ts` (S)
- **Files.** `services/mcp-instructions-file.service.ts`.
- **Behaviour.** E-31's built-in text (API name, both tools, 30 s and 300 s limits), then `instructions` under
  "Additional Instructions" (E-32, U-3); `--custom-instructions-path` replaces it; no fetch.
- **Tests.** `it('appends the configured instructions')`; `it('names both limits')`.
- **Commit:** `feat(target-typescript): MCP instructions (F31)`. **Depends on:** 745.

## Sandbox (777, 747, 748, 778, 749, 779)

### Task 777: spike, the stdio Deno runner and the gate on Windows and ubuntu (M)
- **Question.** Does one `deno run` per call over stdio, with `--allow-net=127.0.0.1:<port>` to a loopback gate, run a
  generated petstore SDK call on native Windows and ubuntu against the seeded Deno 2.9.8, and how long does a call
  take next to [CG]'s socket worker on ubuntu?
- **Pass.** Both platforms green; timing recorded on the proof page draft. **Fallback.** If Windows fails, D192 keeps
  the stdio runner on ubuntu and macOS and the Windows code tool returns a WSL message (U-11); the maintainer is told.
- **Files.** `packages/targets/typescript/test/mcp-runner.spike.spec.ts` (kept as a process spec).
- **Commit:** `test(target-typescript): MCP stdio runner spike (F31, D192)`. **Depends on:** 743, 744; S-7.

### Task 747: the code tool and the runner (L)
- **Note (2026-12-25, R49, binding):** a method with `mcp: false` is always refused, whatever the permission settings are. The
  pre-check in the code tool (747) and the host-side gate (778) both call the one function that answers "may this call run?".
- **Files.** `services/mcp-code-tool-file.service.ts`; `runtime/mcp-server/src/{code-tool-types.ts,code-tool-paths.cts,
  code-tool-runner.ts,deno-path.ts}`; `constants/mcp-sandbox-limits.constant.ts` (300 s, 100 000 characters, 512 MB);
  `constants/mcp-deno-version.constant.ts` (read from the monitor's `denoPins` at generation time, floor 2.9).
- **Behaviour.** E-10, E-11, E-19, E-22 with D192: `DENO_PATH` → optional dependency → `PATH` lookup with the floor
  check; `code-tool-runner.ts` takes `spawn` as a parameter (the spawn seam) and writes `{code, clientOpts}` on stdin;
  the flags of D192.3; the pre-check message unchanged; `intent`'s neutral description (M-5); D195's annotation rule.
- **Tests.** `it('rejects a blocked method before starting deno')` (a counting `spawn`, zero calls);
  `it('finds deno through DENO_PATH, the optional dependency, then PATH')`; `it('refuses a deno below 2.9')`;
  `it('says how to get deno when none is found')`; `it('annotates execute read-only only for GET-only permissions')`.
- **Commit:** `feat(target-typescript): MCP code tool and Deno runner (F31, D192)`. **Depends on:** 777.

### Task 748: the code-tool worker (L)
- **Files.** `services/mcp-code-worker-file.service.ts`.
- **Behaviour.** E-23, E-24 over stdio: read one JSON request, find `run`, type-check against the SDK, `tseval`,
  captured console, Fuse suggestions over the exposed call names; the client built with `baseURL` = the gate, a
  placeholder credential and the `fetch` wrapper of D195; one JSON line out.
- **Tests.** `it('reports a missing run function with the template')`; `it('returns TypeScript diagnostics')`;
  `it('suggests close method names')`; `it('rewrites a call on another model host to the gate')`.
- **Commit:** `feat(target-typescript): MCP code worker (F31, D192)`. **Depends on:** 747.

### Task 778: the host-side gate (L)
- **Note (2026-12-25, lane A re-review, binding):** match a request with the shared matcher beside `createCallPolicy`, where the
  most specific path template decides. Decode the path before matching, refuse encoded slashes and dot segments, and remove
  method-override headers (`X-HTTP-Method-Override` and its variants) before the request leaves.
- **Note (2026-12-25, R49, binding):** a method with `mcp: false` is always refused, whatever the permission settings are. The
  pre-check in the code tool (747) and the host-side gate (778) both call the one function that answers "may this call run?".
- **Files.** `services/mcp-code-gate-file.service.ts` (writes `src/code-gate.ts`); `services/mcp-methods-file.service.ts`
  (path templates and hosts).
- **Behaviour.** D195: a loopback listener per call on a free port; matches `(verb, path template)` against the
  method table; refuses outside the permitted set, and refuses unmatched raw verbs when permissions are restricted;
  injects credentials from the server's client (and filtered client envs, D196); forwards to the model's environment
  and per-operation hosts only (M-4); streams request and response bodies through; closed with the call.
- **Tests.** `it('refuses a raw client.delete to a blocked path')`; `it('refuses a gate route to an unmodelled
  host')`; `it('finds no credential in the sandbox environment')`; `it('streams a server-sent response through')`;
  `it('passes a binary upload through')`.
- **Commit:** `feat(target-typescript): MCP host-side gate (F31, D195)`. **Depends on:** 748.

### Task 749: the sandbox security suite (M)
- **Files.** `packages/targets/typescript/test/mcp-sandbox.process.spec.ts` (real Deno 2.9.8 from the seed).
- **Behaviour.** Every [part 2](m9-mcp-design-2-v2.md) §7 test against a generated petstore server, native Windows and
  ubuntu.
- **Tests.** The §7 names. **Commit:** `test(target-typescript): MCP sandbox refusals (F31)`. **Depends on:** 778.

### Task 779: gate and runner under load and failure (M)
- **Files.** `packages/targets/typescript/test/mcp-gate.process.spec.ts`.
- **Behaviour.** Concurrent calls get distinct gates and processes; a killed run closes its gate; a heap-limit exit
  and a timeout each return a distinct error text.
- **Tests.** `it('runs four calls at once with separate gates')`; `it('closes the gate when a run is killed')`;
  `it('stops a run at the heap limit')`. **Commit:** `test(target-typescript): MCP gate lifecycle (F31, D195)`.
- **Depends on:** 749.

## Docs (750)

### Task 750: local docs search (M)
- **Files.** `services/mcp-docs-search-file.service.ts`; `runtime/mcp-server/src/docs-search-tool.ts`.
- **Behaviour.** D194, E-14 to E-17b: `src/docs-index.json` (M8 `DocsSearchService.serializeEntries` over `context.sdkJson`) and
  `src/readmes/<language>.md`, loaded at start
  (copied into `dist` by the build), MiniSearch options, language filter, limits, `--docs-dir`; exposed methods only.
- **Tests.** `it('ranks a name match above a description match')` (R51); `it('returns the python example when language is python')`;
  `it('truncates past 100000 characters with the notice')`; `it('loads --docs-dir markdown')`.
- **Commit:** `feat(target-typescript): MCP local docs search (F31, D194)`. **Depends on:** M8 727, 719.

## HTTP (751)

### Task 751: auth headers and the HTTP transport (L)
- **Note (2026-12-25, lane A re-review, binding):** permissions that arrive in a client's headers go through their own narrowing
  function, never `mergePermissions`, which is for the config and the flags. A header can only narrow access (R19, R49).
- **Files.** `services/mcp-auth-file.service.ts`; `services/mcp-http-file.service.ts`.
- **Behaviour.** D196 and E-2, E-25 to E-28b, E-33: `Authorization` schemes from the model, per-option headers;
  client envs filtered to the SDK's names and handed to the gate; the permissions header narrow-only;
  `--no-client-header-overrides`; session id, pino redaction, `/health`, 405s, `--socket`; stateless per request (M-7).
- **Tests.** `it('maps Basic to two options')`; `it('maps x-<api>-<option> headers')`; `it('never widens the operator set
  from a header')`; `it('ignores override headers when disabled')`; `it('drops a client env name outside the allow-list')`; `it('never logs an auth header')`.
- **Commit:** `feat(target-typescript): MCP HTTP transport and auth (F31, D196)`. **Depends on:** 744, 745.
