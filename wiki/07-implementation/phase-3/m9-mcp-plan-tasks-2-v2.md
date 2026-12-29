---
title: M9 MCP server plan, tasks 2 (v2) — OAuth metadata, packaging, distribution, Worker, registry, proof, docs (752–767)
version: 2
status: draft 2026-12-24, written for D190–D199 as revised in the challenge round
milestone: M9
---

# M9 MCP server plan, tasks 2

Tasks 752–767 of the [M9 plan v2](m9-mcp-plan-v2.md), whose global constraints, review focus and lanes apply.
Context: [design](m9-mcp-design-v2.md), [part 2](m9-mcp-design-2-v2.md), [appendix](m9-mcp-design-appendix-v2.md).
Paths are under `packages/targets/typescript/src` unless stated.

---

### Task 752: OAuth metadata, and the flow's pointer to the Worker (S)
- **Files.** `services/mcp-http-file.service.ts` (routes).
- **Behaviour.** With `oauthResourceMetadata`: `/.well-known/oauth-protected-resource` (E-30, plus `scopes_supported`,
  U-1) behind `cors()`, and a credential-less POST answered 401 with `WWW-Authenticate` (E-29, U-10). With
  `oauthAuthorizationFlow`: the Node server exits at start with one line naming the generated Worker, which runs the
  flow (D196, task 759), and the metadata route.
- **Tests.** `it('serves the configured authorization servers and scopes')`; `it('challenges a request without
  credentials')`; `it('points to the Worker when oauth_authorization_flow is set')`.
- **Commit:** `feat(target-typescript): MCP OAuth metadata (F31, D196)`. **Depends on:** 751.

### Task 753: package files and the build (M)
- **Note (2026-12-25, M8 727 review, binding):** the SDK's `scripts/build-all` does not build `packages/*` today, so without
  a change the MCP package would publish with no `dist`. This task adds that step to the generated script, written only
  when the SDK has an MCP package, so output without `mcp_server` stays byte-identical. A test packs the MCP package
  after `build-all` and asserts that `dist` is in the tarball.
- **Files.** `services/mcp-package-files.service.ts`, reading `constants/mcp-server-dependencies.constant.ts`
  (`mcpServerDependencies`, written by M8 702);
  `runtime/mcp-server/{build,scripts/postprocess-dist-package-json.cjs,scripts/copy-bundle-files.cjs,
  tsconfig.dist-src.json,jest.config.ts,tests/options.test.ts}`.
- **Behaviour.** D197.1: `package.json` (name, version, `bin`, `link:../../dist/`, exact imported dependencies,
  `deno` optional at the `denoPins` version), the tsconfigs (E-35, E-36), a `build` running the SDK's two-pass `tsc`
  pattern, copying `docs-index.json` and `readmes/` into `dist`, then the bundle step; the SDK's `scripts/build-all` loop already builds `packages/*` (M8 v2 S-6).
- **Tests.** `it('lists only dependencies the server imports')`; `it('pins deno 2.9.8 as an optional dependency')`; a
  process spec: the petstore server builds and its jest test passes.
- **Commit:** `feat(target-typescript): MCP package files and build (F31, D197)`. **Depends on:** M8 727, 702.

### Task 754: the MCPB manifest and bundle step (S)
- **Files.** `services/mcp-bundle-manifest.service.ts`; the `build` template's bundle section.
- **Behaviour.** E-37, E-38, E-59: `manifest.json` with `manifest_version: "0.3"`, every credential env name in
  `user_config` (title = option name, description from the option) plus `DENO_PATH` as a `file` field, `mcpb pack` and
  `mcpb sign --self-signed` into `<server name>.mcpb`.
- **Tests.** `it('maps each credential env to user_config')`; `it('asks for DENO_PATH')`; `it('names the bundle after
  the server')`.
- **Commit:** `feat(target-typescript): MCPB manifest (F31, D197)`. **Depends on:** 753.

### Task 755: the MCP package README (M)
- **Files.** `services/mcp-readme.service.ts`; `constants/mcp-readme-sections.constant.ts`.
- **Behaviour.** Install (`npx`, `mcpServers` JSON, Cursor deeplink with base64 canonical JSON (E-52), VS Code
  `vscode:mcp/install?` direct link (not E-53's redirector), `claude mcp add` (E-54)); Code Mode; Running remotely
  with the header table (E-55) and Docker / Worker steps; method permissions are not a security boundary; the
  public-deployment checklist (`--no-client-header-overrides`, scoped keys, OAuth); the licence line (D199.3).
- **Tests.** `it('encodes the Cursor config from canonical JSON')`; `it('links VS Code directly')`; `it('lists one
  header per credential option')`; `it('states permissions are advisory')`.
- **Commit:** `feat(target-typescript): MCP README (F31, D197)`. **Depends on:** 754.

### Task 756: the SDK README's MCP section (S)
- **Files.** `constants/readme-section-plan.constant.ts` (a slot after the title when MCP is on);
  `services/mcp-readme.service.ts` (the shared install buttons).
- **Behaviour.** E-56, U-8: an "MCP Server" section with the Cursor and VS Code buttons and a link to the package.
- **Tests.** `it('adds the MCP section only when mcp_server is set')`.
- **Commit:** `feat(target-typescript): SDK README MCP section (F31)`. **Depends on:** 755.

### Task 757: release wiring (M)
- **Files.** The S-6 seam's TypeScript entries (M8 709, 725): the package entry `{ target: 'typescript', directory:
  'packages/mcp-server' }` with its release-asset field set to the `.mcpb`; release-please `extra-files` for
  `packages/mcp-server/package.json` and `manifest.json` `$.version` (E-49); `publish-npm.yml` with
  `paths_released` `[".", "packages/mcp-server"]`, `contents: write` and the `gh release upload` step (E-50, E-51);
  the npm doctor check covers both packages.
- **Tests.** `it('bumps both MCP versions with the SDK')`; `it('publishes both paths and uploads the bundle')`;
  `it('keeps contents read without an MCP package')`.
- **Commit:** `feat(target-typescript): release the MCP package with the SDK (F31, F38, F39)`.
- **Depends on:** 753; M8 709, 725.

### Task 758: Docker files and workflow (M)
- **Files.** `services/mcp-docker-files.service.ts`.
- **Behaviour.** With `docker`: Dockerfile (E-40; runtime `denoland/deno:alpine-<denoPins version>`, U-12; current
  flags in the header comment), `/.dockerignore`
  (E-42), `/bin/docker-tags` (E-43; image from `imageName`), `/.github/workflows/docker-mcp.yml` (E-44; `registry`
  default `docker.io`, `releaseEnvironment` as the job environment).
- **Tests.** `it('writes no docker file without publish.docker')`; `it('uses the configured registry')`; a spec runs
  `bin/docker-tags` against a faked Docker Hub answer for stable and pre-release versions.
- **Commit:** `feat(target-typescript): MCP Docker image (F31, F39)`. **Depends on:** 753.

### Task 759: the Cloudflare Worker (L)
- **Files.** `services/mcp-worker-files.service.ts`; `runtime/mcp-server/cloudflare-worker/{src/app.ts,
  src/utils.ts,static/home.md,tsconfig.json,biome.json,.gitignore}`.
- **Behaviour.** D197.4, E-45 to E-48, U-6: `src/index.ts` with `serverConfig.clientProperties` from credential
  options (`password` for secrets, `string` otherwise), `/mcp` and `/sse`; `package.json` with the Worker group this task adds to `mcpServerDependencies` and the
  override block; `wrangler.jsonc` with the KV id placeholder; README whose step 1 is `wrangler kv namespace create`;
  docs tool only (and endpoint tools after 772). With `oauthAuthorizationFlow`: `@cloudflare/workers-oauth-provider`
  as the authorization server to MCP clients and the OAuth client to `authorizationUrl` / `tokenUrl` with `scopes`
  (PKCE, KV-stored grants, its own tokens; never passes upstream tokens through), D196.
- **Tests.** `it('builds one consent field per credential option')`; `it('has no code tool')`; `it('runs the
  authorization-code flow against a fake provider and issues its own token')`; the Worker
  type-checks against `@cloudflare/workers-types` (process spec).
- **Commit:** `feat(target-typescript): MCP Cloudflare Worker (F31)`. **Depends on:** 745, 750, 751.

### Task 760: refusal rows, skip and the support matrix (M)
- **Files.** `packages/writer-kit/src/enums/unwritable-shape-kind.enum.ts` (two kinds);
  `constants/typescript-mcp-refusal-rows.constant.ts`; `constants/typescript-refusal-rows.constant.ts` (registry
  joins `mcpServer`); `services/mcp-shape-finder.service.ts`; `docs/targets/support-matrix.md` (regenerated).
- **Behaviour.** [Part 2](m9-mcp-design-2-v2.md) §6: `mcpToolNameCollision`, `mcpCredentialWithoutEnvironmentVariable`,
  raised only with `mcp_server`; the skip patch writes `mcp: false`; `detail` carries owner and row id.
- **Tests.** `it('refuses two methods with one tool name')`; `it('skips the method from MCP only with
  --skip-unsupported')`; `node tools/generate-support-matrix.mjs --check` passes.
- **Commit:** `feat(target-typescript): MCP refusal rows (F31, M18 obligations)`. **Depends on:** 743.

### Task 761: hosted-name guard and determinism (S)
- **Files.** M8 726's one-list guard, applied to every MCP fixture's output; `packages/targets/typescript/test/mcp-determinism.spec.ts`.
- **Behaviour.** Two generations of each fixture are byte-identical; no banned name in any MCP file.
- **Tests.** `it('writes the same MCP bytes twice')`; `it('names no hosted Stainless service')`.
- **Commit:** `test(target-typescript): MCP guard and determinism (F31)`. **Depends on:** 760; M8 726.

### Task 762: the MCP conformance driver (L)
- **Files.** `services/mcp.conformance-driver.ts`; `packages/targets/typescript/conformance/mcp/` (driver template:
  an MCP SDK `Client` over `StdioClientTransport` and `StreamableHTTPClientTransport`); exported from
  `typescript.module.ts`; `packages/core/src/target-build.wiring.ts` registers the driver.
- **Behaviour.** S-5 (M8 722, 723): the driver lives in target-typescript and registers through
  `target-build.wiring.ts`; target `mcp`, build target `typescript`, build variant `mcp` overlaying `mcp_server: true`; the
  prepare commands build the SDK and the server; base URL pointed at the mock server; spawns counted through the
  generated runner's `spawn` parameter (747).
- **Tests.** `it('lists tools over stdio and http')` against petstore; the runner's existing driver specs.
  It writes `IMcpDriverManifest` and the scenario steps from its own `files(model)`, never into customer output, and
  uses M8 727's `createMcpStdioSession`.
- **Commit:** `feat(conformance): MCP driver (F31)`. **Depends on:** 749, 750, 752, 753; M8 722, 723, 727.

### Task 763: MCP scenarios (M)
- **Files.** `packages/conformance/scenarios/mcp/*.yml`.
- **Behaviour.** Every scenario of [part 2](m9-mcp-design-2-v2.md) §8 except `mcp-endpoint-tools` (773) and
  `mcp-worker-oauth` (759), `mcp-gate` included.
- **Tests.** The conformance run passes for the three fixtures on stdio and HTTP.
- **Commit:** `test(conformance): MCP scenarios (F31 acceptance 1–4)`. **Depends on:** 762.

### Task 764: fixtures and goldens (L)
- **Files.** `test/fixtures/openapi/spotify/` variant overlay for Worker, Docker and OAuth; goldens (written once,
  after the endpoint tools) under the TypeScript target's golden folder for petstore-v3, Spotify (two variants) and Honcho.
- **Behaviour.** Honcho is used as committed (node synonym, `@honcho-ai/mcp`, `enable_all_resources` Note).
- **Tests.** `it('matches the petstore-v3 MCP golden')`, Spotify, Spotify-full, Honcho; Honcho's diagnostics hold one
  `Config/Deprecated` Note.
- **Commit:** `test(target-typescript): MCP goldens for petstore-v3, Spotify, Honcho (F31)`. **Depends on:** 765, 773.

### Task 765: `build` checks the MCP package (M)
- **Note (2026-12-25, M8 727 review, binding):** `checkCommands` is a constant of the writer and cannot see the model, so it
  cannot tell whether an SDK has an MCP package. This task first widens the writer contract to resolve the commands from
  the model (as `isSdkJsonNeeded(model)` does), for every writer, with no change to the existing targets' commands.
- **Files.** `services/typescript.writer.ts` `checkCommands` (when MCP is on: `tsc --noEmit -p
  packages/mcp-server/tsconfig.json`, the package build, its jest); `buildCheckConfigFiles` for the S-7 toolchain (M8 702, 724).
- **Tests.** `it('type-checks the MCP server in build')`; a process spec on the three fixtures (Windows and ubuntu).
- **Commit:** `feat(target-typescript): check the MCP server in build (F31)`. **Depends on:** 753, 759; M8 702, 724.

### Task 766: moved to M19
Competitor MCP metadata (`x-speakeasy-mcp`, `x-fern-mcp-*`, [part 2](m9-mcp-design-2-v2.md) §4) is mapped in M19's
importer tables by M19's own tasks; the controller adds the rows there. M9's gate does not wait on it.

### Task 767: user docs and the F31 note (S)
- **Files.** `docs/targets/mcp-server.md` (create: turning it on, running, remote, permissions, OAuth, migration);
  `wiki/02-spec/f31-mcp-server.md` (dated note: D190–D199, the Note severity, local-only, `enable_all_resources`).
- **Tests.** `python tools/verify-wiki.py` passes. **Commit:** `docs: the MCP server guide and F31 note (F31)`.
- **Depends on:** 755.
