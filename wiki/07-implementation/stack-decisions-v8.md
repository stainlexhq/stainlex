---
title: Stack decisions v8
version: 8
status: S21a added 2026-12-25 (M11 v2 challenge round, D216); S21 split, its v2 trigger and S22's removal added the same day (M8 challenge round, D175); ruled by the controller overnight by delegation; awaiting the maintainer's review
---

# Stack decisions v8

These are the technology choices for **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Version 8 makes one dated amendment: **S21a** splits the MCP SDK pin
between stainlex's own runtime and the code stainlex generates. It is decision
[D216](../06-decisions/decision-log-phase-3-m11-v1.md), revised in the M11 challenge round, of the
[M11 design v2](phase-3/m11-stainlex-mcp-design-v2.md).

**Changes from [v7](stack-decisions-v7.md):**
- S1–S24 are unchanged and carried by reference from v2–v7.
- **S21 narrows.** `@modelcontextprotocol/sdk` 1.32.3 is now only the version **emitted** by the generated MCP server
  (`^1.32.3`, M9) and its seed. v7's sentence "stainlex's seed and `apps/cli` (`stainlex mcp`, F47) use 1.32.3
  exactly. One pin in the repository." no longer holds for `apps/cli`.
- **S21a is new.**
- **S22 is dropped** (M8 D175, challenge round): `@valtown/deno-http-worker` has no consumer, because M9 D192
  (revised) replaced the socket worker with a stdio runner on the pinned Deno (`denoPins` 2.9.8, S17).

| # | Layer | Choice |
|---|---|---|
| S21 (narrowed) | MCP SDK of generated output (F31, M9) | **`@modelcontextprotocol/sdk` 1.32.3**: the generated server declares `^1.32.3`, and the seed resolves 1.32.3. This is unchanged from v7 for generated code. |
| S22 (dropped) | Deno worker library of the generated code tool | **None.** The generated server runs code through M9's stdio runner on S17. |
| S21a | MCP SDK of stainlex's own runtime and test client (F47, M11; the shared stdio session of M8/M9 tests) | **`@modelcontextprotocol/server` 2.6.0 and `@modelcontextprotocol/client` 2.6.0, exact** (Apache-2.0, released 2026-12-17). |

## Why S21a

- **v2 is the maintained line.** The SDK README calls v2 "the stable release line" and points new code at the v2 docs.
  v1.x gets bug and security fixes "for at least six months after the v2 release (2026-07-27)", a floor that falls on
  2027-01-27 (typescript-sdk README, retrieved 2026-12-24).
- **Protocol.** 1.32.3 negotiates protocol revisions up to 2025-11-25. v2 implements 2026-07-28 and still negotiates
  the 2025-era revisions, so a v2 client can drive M9's 1.x servers (v2 migration guide).
- **No parity constraint on `stainlex mcp`.** v7 already says so (`stack-decisions-v7.md:50`). Parity is the reason
  S21 stays on 1.x for *emitted* code, and that reason does not reach stainlex's own runtime.
- **Install weight.** v1's runtime dependencies include express, hono, `@hono/node-server`, cors and
  express-rate-limit, none of which a stdio server loads. The v2 server depends on `zod ^4.2.0`, `@opentelemetry/api`
  and `@modelcontextprotocol/core`. Every `npx -y @stainlex/cli` user pays for these.
- **Convert once.** Writing M11 on v1 now and moving it to v2 later would write M11 twice.
- **Versions checked** on the npm registry, 2026-12-25:
  - `@modelcontextprotocol/sdk` latest is 1.32.3, published 2026-12-17T18:51Z;
  - `@modelcontextprotocol/server` latest is 2.6.0, published 2026-12-17T18:55Z;
  - `@modelcontextprotocol/client` latest is 2.6.0, published 2026-12-17T18:55Z.

  All three clear the seven-day `minimumReleaseAge` from 2026-12-24 18:55Z. Task 840 confirms provenance under
  `trustPolicy: no-downgrade`.

## The split by role, and when the generated server moves to v2 (M8 D175)

- **By role, not by repository.** Generated output follows Stainless: its latest generations stayed on v1 after v2
  went stable (CoinGecko `^1.30.0`, `coingecko-typescript-463588d1-source/packages/mcp-server/package.json:37`; Mux
  `^1.32.0`, `mux-ts-39adf9c0-source/packages/mcp-server/package.json:40`), both with `zod ^3.25.20`, while v2's
  server needs `zod ^4.2.0` and Node 20+. Cloudflare's `agents` 0.38.1 pins `@modelcontextprotocol/sdk` 1.32.2 exact,
  and the OAuth server helpers M9 D196 uses moved to `@modelcontextprotocol/server-legacy` in v2. The generated
  `package.json` declares `^1.32.3`, so end users take v1 patches without regenerating. "One pin in the repository"
  (v7) never held: the generated server's versions live in the seeded SDK store
  (`tools/seed-sdk-store.mjs:1-15`) and in one constant, `mcpServerDependencies` in
  `packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts` (M8 task 702), never in stainlex's
  `pnpm-lock.yaml`.
- **The security floor.** 1.32.3 rather than RUN's Stainless-vintage 1.27.1 fixes GHSA-6qxp-vccf-f47h,
  GHSA-rvq5-wwqv-78pq, GHSA-22jm-h49p-29qw, GHSA-6prh-2h8m-c8cw, GHSA-46jr-4wx8-v453 and GHSA-f897-62hf-6gxq (the
  typescript-sdk security advisories, retrieved 2026-12-24); 1.32.3 sits inside both Stainless caret ranges.
- **Trigger to convert the generated server to v2,** in one M9 task and one dated note here, whichever comes first:
  1. a v1 advisory ships with no patched v1 release; or
  2. v1.x is announced end-of-life (the README's floor is 2027-01-27; check it at each phase start).

## Consequences

- **The workspace now has two MCP SDK majors.** v1 is a seed for generated output and M9's templates; v2 is
  `apps/cli`'s runtime and the shared test client. That means two upgrade paths, and the reason is recorded here. M9
  moves its emitted template to v2 only when parity allows, as a separate decision.
- `zod` 4.2+ joins `apps/cli`'s dependency graph through the v2 SDK. The seeded `zod` 4.1.11 of the phase 2 baseline
  tests is a separate, pinned test import and stays as it is.
- All SDK use in stainlex's runtime is in one file (`apps/cli/src/services/mcp-server.service.ts`).

**Cost if wrong.** Medium. If v2 has a blocking bug, the fallback to 1.32.3 is that one file plus task 840's spike,
and the workspace returns to one major.
