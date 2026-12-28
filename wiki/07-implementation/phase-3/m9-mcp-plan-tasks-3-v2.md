---
title: M9 MCP server plan, tasks 3 (v2) — endpoint tools, MCP Registry metadata, proof and gate (770–776)
version: 2
status: draft 2026-12-24, written for D190–D199 as revised in the challenge round
milestone: M9
---

# M9 MCP server plan, tasks 3

Tasks 770–776 of the [M9 plan v2](m9-mcp-plan-v2.md), whose global constraints, review focus and lanes apply. The
endpoint tools are D199's, in Stainless's 2025 vocabulary, and run in the parity lanes; the sandbox tasks 777–779 are on
the [plan page](m9-mcp-plan-v2.md). Paths are under
`packages/targets/typescript/src` unless stated.

---

## Endpoint tools and Registry metadata (770–774)

### Task 770: endpoint tools, the list (L)
- **Files.** `services/mcp-endpoint-tools-file.service.ts`; `constants/mcp-tool-name-limit.constant.ts` (64, hash
  length 6); `runtime/mcp-server/src/options.ts` (`all` joins `--tools` and the `tools` query option, with
  `--resource`, `--operation`, `--tag`, `--tool`, their `--no-` forms and the matching query options, E-61);
  `test/reference/mux-ts-bcf4b965/reference.json` (pin the 2025 generation, read-only, U-13).
- **Behaviour.** D199.1: one tool per exposed method; input schema from path, query, header and body parameters in
  the shared field order (`schema-property-order.constant.ts`), required as the model says; name from `toolName`,
  else `<method>_<resource path>` in snake case (`create_video_assets`), cut to 64 with a stable hash of the full name; description from
  `description`, else the method's summary; `readOnlyHint` for GET, `destructiveHint` for DELETE, `idempotentHint` for
  PUT; each tool's metadata carries `resource`, `operation` and `tags` for the filters. Off unless `--tools=all`.
- **Tests.** `it('lists no endpoint tool by default')`; `it('names create_video_assets as Stainless did')`;
  `it('filters by --tag and --no-resource')`; `it('cuts long names with a stable hash')`;
  `it('orders input properties by the shared field order')`; `it('uses the configured tool_name')`.
- **Commit:** `feat(target-typescript): MCP endpoint tools list (F31, D199)`. **Depends on:** 743, 745, 760, 778.

### Task 771: endpoint tools, the call (M)
- **Files.** `runtime/mcp-server/src/endpoint-tools-handler.ts`.
- **Behaviour.** Calls the SDK method in process with the arguments mapped to its parameters; collects a streaming
  response into an array; a binary response through `asBinaryContentResult` (E-22's types); the 100 000-character cap;
  the permitted set and narrow-only header rules apply as in the gate (D195, D196).
- **Tests.** `it('calls a GET tool and returns the body')`; `it('refuses a blocked endpoint tool')`;
  `it('collects a streamed response')`.
- **Commit:** `feat(target-typescript): MCP endpoint tools call (F31, D199)`. **Depends on:** 770.

### Task 772: endpoint tools in the Worker (S)
- **Files.** `services/mcp-worker-files.service.ts`.
- **Behaviour.** The Worker serves endpoint tools beside docs, since it has no code tool.
- **Tests.** `it('lists endpoint tools in the worker')`. **Commit:** `feat(target-typescript): Worker endpoint tools
  (F31, D199)`. **Depends on:** 759, 771.

### Task 773: endpoint-tool conformance and goldens (M)
- **Files.** `packages/conformance/scenarios/mcp/mcp-endpoint-tools.yml` (goldens are written once, in 764).
- **Tests.** The scenario passes over stdio and HTTP for the three fixtures. **Commit:** `test(conformance): MCP
  endpoint tools (F31, D199)`. **Depends on:** 771, 763.

### Task 774: MCP Registry metadata (S)
- **Files.** `services/mcp-registry-file.service.ts`.
- **Behaviour.** D199.2: with a GitHub production repository in the model, `server.json` (name
  `io.github.<owner>/<repo>`, description, version, the npm package with `stdio` transport and the credential env
  names) and `mcpName` in `package.json`; otherwise neither. Release-please bumps `server.json`'s version (S-6 entry).
- **Tests.** `it('writes server.json for a GitHub repository')`; `it('writes no server.json without one')`.
- **Commit:** `feat(target-typescript): MCP Registry metadata (F31, D199)`. **Depends on:** 753, 757.

## Close (775–776)

### Task 775: the proof page (M)
- **Files.** `wiki/07-implementation/phase-3/m9-mcp-proof-v2.md` (create); its index row through the controller.
- **Behaviour.** F31 acceptance 1–5 mapped to the scenario and spec that prove each; the goldens; the toolchain runs on
  Windows and ubuntu; a recorded MCP Inspector CLI run (`--method tools/list`, `--method tools/call`) against the
  built Spotify server; the U-rows still open.
- **Tests.** `python tools/verify-wiki.py`. **Commit:** `docs(wiki): M9 proof (F31)`. **Depends on:** 764, 773.

### Task 776: the gate (gate)
- **Do.** On the integration tip: `pnpm harness`, the full TypeScript target and conformance suites, the support-matrix
  check, the determinism compare, the §7 sandbox suite on Windows and ubuntu, and a no-MCP golden diff of every
  existing TypeScript fixture (byte-identical).
- **Pass.** All green; the proof page complete. **Depends on:** every M9 task.
