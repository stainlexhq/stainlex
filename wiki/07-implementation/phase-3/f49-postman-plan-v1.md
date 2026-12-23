---
title: F49 Postman collection plan (v1) — constraints, review focus, the task index, order and estimate, the seams (1400–1403, 1418, 1419)
version: 1
status: ruled 2026-12-17 (PC-1 to PC-17 and the names; PC-11, PC-13 and PC-16 changed); PC-18 to PC-20 as recommended (D163)
milestone: F49
---

# F49 Postman collection plan

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](f49-postman-plan-tasks-2-v1.md) (the generate lane, the push lane, the docs and the close). Read the
> [F49 design](f49-postman-design-v1.md) and [part 2](f49-postman-design-2-v1.md) once for context; a brief cites a
> design section, never restates it.

**Goal.** Build [F49](../../02-spec/f49-postman-collection.md): `stainlex postman generate` writes a deterministic
Postman collection v2.1 and its environment files from the spec and config, shaped like the SDK; `stainlex postman
push` uploads that file into an existing collection in the user's workspace through the Postman API, keeping what the
team edited, or creates the collection with `--create --workspace`. The converter is installed once into the stainlex
cache by `stainlex postman setup`, never bundled. Stainlex is the open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration.

**Spec.** [F49](../../02-spec/f49-postman-collection.md), [F42](../../02-spec/f42-stainlex-cli.md),
[F4](../../02-spec/f04-diagnostics.md), [F6](../../02-spec/f06-resources-and-methods.md),
[F11](../../02-spec/f11-authentication.md); the rulings D155–D163 in the
[decision log — phase 3, F49](../../06-decisions/decision-log-phase-3-f49.md). **Every task is written for the rulings
of 2026-12-17, including PC-18 to PC-20, ruled as recommended (D163).**

**Branches.** An integration branch from `develop`, named by the controller; lanes stack on it in
`C:/AtoaWorkspace/stainlex/worktrees/<lane>` (check a lane is free first). Merged into `develop` by PR (D141).

## Global constraints

- **Engineering standards hold** ([code conventions](../conventions/code-conventions-v1.md),
  [naming conventions](../conventions/naming-conventions-v1.md)): file and function limits, ports not globals,
  `I`-prefixed interfaces in `interfaces/`, typed exceptions in `exceptions/`, no `eslint-disable`, detailed JSDoc.
- **The converter does the conversion** (D156). No task reimplements what `openapi-to-postmanv2` does; the layer only
  regroups, renames, drops, sets auth, derives IDs and merges. Pinned at exactly `6.4.6` (PC-17) by a lock with every
integrity, installed into the stainlex cache, never bundled and never a dependency of a stainlex package (D161).
- **P1.** No `stainless.yml` key is read or added; every setting is a flag or an environment variable (D157).
- **P3.** Goldens and the determinism compare on every lane tip. Randomness only through the seeded `IRandom`; no
  clock reaches a file.
- **P8.** No network in a spec: push specs use the fake Postman API over loopback (`LoopbackOnlyHttpRequester`);
  specs that convert use the seeded converter cache (`pnpm seed:postman`). `generate` never opens a socket. `setup`
  talks only to the npm registry (`NPM_CONFIG_REGISTRY` when set); `push` only to `--api-url`, with the user's key
  (D158). No telemetry.
- **Secrets.** No credential value is written to a file, a message, a log or `--format json`; the API key appears
  only in the `X-API-Key` header.
- **No regression.** `build`, `lint` and every existing golden are unchanged: F49 adds a command group and a package.

## Review focus

Each failure mode is pinned by a named test; a reviewer checks it exists and fails without the fix.
1. **Output is not deterministic.** `it('writes byte-identical collections on two runs')` (1406, 1409).
2. **A secret reaches a file or a message.** `it('writes every auth variable empty and secret')` (1407);
   `it('never puts the API key in a message')` (1410).
3. **Push loses the team's edits.** `it('keeps the collection description and scripts the team edited')` (1411).
4. **Push churns item IDs, so forks see every request replaced.** `it('reuses the remote ID of every matched
   request')` (1411).
5. **A hidden or skipped method leaks into the collection.** `it('drops a method with document: false')`,
   `it('drops a method skipped for every enabled target')` (1404).
6. **A request is silently dropped.** `it('warns on a converter request that matches no method')` (1404).
7. **An upgrade of the converter slips in.** `it('pins openapi-to-postmanv2 to exactly 6.4.6')`,
   `it('seeds the faker it requires')` (1401, 1403).
8. **Rate limits loop or hide a quota.** `it('retries a 429 at most twice')`, `it('never retries an exhausted
   monthly quota')` (1410).
9. **A collection Postman cannot import.** Every golden validates against the v2.1 schema (1409).
10. **A spec reaches the network.** Push specs construct only the loopback requester (1410, 1413); setup specs only a
    fake process runner (1418).
11. **A tampered or half-installed converter is trusted.** `it('writes the marker last')`, `it('leaves no trusted
    cache when npm ci fails')`, `it('refuses an installed version that is not the pin')` (1418).
12. **Push uploads a broken or missing file.** `it('refuses with Postman/CollectionFileMissing and names generate')`,
    `it('refuses a file that fails the v2.1 schema before any request')` (1412).
13. **`--create` lands in a workspace the user did not choose.** `it('exits 2 for --create without --workspace')`
    (1412).

---

## Task index

| Tasks | Lane | Sizes | What | Waits on |
|---|---|---|---|---|
| 1400–1403, 1418, 1419 | seams | 2 S, 4 M | Spike, package, collection types and schema, converter setup and `postman setup`, the seeded cache, converter adapter (below) | PC-18, PC-19 |
| 1404–1409 | generate | 1 L, 5 M | Method index and match, assembler, identity, auth and environments, `postman generate`, goldens ([tasks 2](f49-postman-plan-tasks-2-v1.md)) | — |
| 1410–1413 | push | 2 L, 2 M | API client (with create), merge, `postman push` from the file with `--create`, fake API and e2e ([tasks 2](f49-postman-plan-tasks-2-v1.md)) | PC-20 |
| 1414–1417 | close | 3 S, gate | Docs and the CI guide, wiki notes, names and the real-workspace proof, the gate ([tasks 2](f49-postman-plan-tasks-2-v1.md)) | — |

Tasks 1418 and 1419 were added by the 2026-12-17 rulings (D161) and keep their numbers so the others do not move.

**Order.**
- **Seams**, one lane: 1400 → 1401 → (1402 ∥ 1418) → 1419 → 1403.
- **Two lanes**: generate (1404 → 1405 → 1406 → 1407 → 1408 → 1409) from 1403's tip; push (1410 from 1402; 1411
  after 1404 has merged, since it matches by the same keys; then 1412 → 1413, whose e2e needs 1408).
- **Close:** 1414 and 1415 after both lanes; 1416 (needs the maintainer's Postman account); 1417 last.
- **Merging:** generate before push (push reuses the request key and the schema check).

**Estimate** (the estimating-build-progress skill: S about 30 min, M about 1 h, L about 1.75 h, the gate about 1 h,
each with review and a fix round).
- **20 tasks:** 5 S, 12 M (the gate included), 3 L: about 19.75 agent hours of task work (18 tasks and 17.5 hours
  before the 2026-12-17 rulings: setup and the seed add 1418 and 1419, and push from the file with `--create` makes
  1412 an L).
- **Longest chain:** 1400 → 1401 → 1418 → 1419 → 1403 → 1404 → 1405 → 1406 → 1407 → 1408 → 1413 → 1414 → 1415 →
  1416 → 1417 ≈ 13.25 h (the push lane, 1404 → 1411 → 1412, finishes inside it); with the 25% buffer, **about 14–17
  agent hours wall clock**.
- **Human steps, separate:** creating a Postman API key, a test workspace and
  a fork for 1416 (about 20 min); approving the PR.

---

## Seams (1400–1403, 1418, 1419)

### Task 1400: spike, the converter installed into a cache, and the pinned lock (M)
- **Question.** Does `npm ci --ignore-scripts` of a pinned `package.json` and lock install
  `openapi-to-postmanv2@6.4.6` into a cache directory, offline after that, and convert deterministically once seeded,
  as the scratch probe of design §1.3 found?
- **Do.** Cut the lock once: `npm install --package-lock-only --ignore-scripts` of a `package.json` holding only
  `"openapi-to-postmanv2": "6.4.6"`, then check that every package in it is older than seven days (the repo's
  `minimumReleaseAge`) and that none needs an install script. Into an empty directory, run `npm ci --ignore-scripts
  --no-audit --no-fund --omit=dev` with npm 11 (bundled with Node 24): through a local logging proxy set as
  `NPM_CONFIG_REGISTRY`, record every request; then cut the network and load the converter from the directory with
  `createRequire`. Alter one integrity in the lock and confirm `npm ci` refuses. Repeat the §1.3 probe on the four
  fixtures with the faker seeded through the deep import from the same `createRequire`: two processes, byte-compare
  after replacing IDs. Time `npm ci` cold and the conversion of the largest fixture spec; measure the directory.
- **Pass.** Each answer recorded as a dated note on F49 with the commands and numbers; the lock committed as
  `packages/postman/converter/package-lock.json` beside its `package.json`. **Fallback.** If `npm ci` does not honour
  `NPM_CONFIG_REGISTRY` or the integrity, PC-19 falls to (b) and the note says so.
- **Files.** `packages/postman/converter/{package.json,package-lock.json}`; the F49 note. **Commit:** `docs(wiki): F49
  converter spike and the pinned lock`. **Depends on:** —. **Waits on:** — (PC-19 ruled, D163).

### Task 1401: the `@stainlex/postman` package (S)
- **Files.** `packages/postman/{package.json,tsconfig.json,tsconfig.build.json,src/index.ts,src/postman.module.ts}`
  (`"ajv-draft-04": "1.0.0"`, `"sideEffects": false`; the converter is **not** a dependency, D161);
  `tools/lib/ship-assets.mjs` (ships `packages/postman/converter/` in the CLI tree); `tools/check-file-placement.mjs` (the
  `*.collection-converter.ts` row); [code conventions amendments](../conventions/code-conventions-amendments-v1.md)
  (a dated amendment for the row); [architecture v2](../architecture-v2.md) (a dated note: the package, its edges,
  its ports); `pnpm-lock.yaml`.
- **Interfaces.** `createPostmanModule(parts: IPostmanModuleParts): IPostmanModule` (empty services for now).
- **Tests.** `it('pins openapi-to-postmanv2 to exactly 6.4.6')` (reads `converter/package.json` and the lock's
  integrity for it); `it('does not depend on openapi-to-postmanv2')` (the package's own `package.json`); the tarball
  check lists the two converter files; the harness passes.
- **Commit:** `feat(postman): add the @stainlex/postman package (F49)`. **Depends on:** 1400.

### Task 1402: collection types and the v2.1 schema (M)
- **Files.** `packages/postman/src/interfaces/`: `i-postman-collection.ts`, `i-postman-info.ts`,
  `i-postman-folder.ts`, `i-postman-request-item.ts`, `i-postman-request.ts`, `i-postman-url.ts`,
  `i-postman-auth.ts`, `i-postman-variable.ts`, `i-postman-event.ts`, `i-postman-response.ts`,
  `i-postman-environment.ts`, `i-postman-environment-value.ts`, `i-postman-remote-collection.ts`; each field from the
  v2.1 schema (design §1.4), only the fields stainlex reads or writes typed, the rest carried as JSON values.
  `schemas/postman-remote-collection.schema.ts` (`JSONSchemaType<IPostmanRemoteCollection>`, for push's GET).
  `packages/postman/schemas/postman-collection-v2.1.json` (vendored, Apache-2.0, with a `NOTICE` naming
  postmanlabs/schemas and the retrieval date); `services/postman-collection-schema.service.ts`
  (`requireValidCollection(text): IPostmanCollection`, Ajv with `ajv-draft-04`, used by push's file check and by the
  golden specs).
- **Tests.** `it('accepts a recorded converter output for cards')`; `it('refuses a collection with no info')`;
  `it('names the first error by its JSON pointer, never its value')`.
- **Commit:** `feat(postman): collection v2.1 types and schema (F49)`. **Depends on:** 1401.

### Task 1403: the converter adapter (M)
- **Files.** `ports/collection-converter.port.ts` (`ICollectionConverter.convert(document: JsonValue):
  Promise<IPostmanCollection>`); `services/openapi-to-postman.collection-converter.ts` (loads the converter from the
  cache directory with `createRequire`, after checking its marker, else `Postman/ConverterMissing`; `convertV2` with
  `postmanConverterOptions`; the faker, from the same `createRequire`, seeded before each call; a promise wrapper);
  `interfaces/i-converter-module.ts` (the two members stainlex calls, typed from the converter's `dist/index.d.ts`);
  `exceptions/postman-converter-missing.exception.ts`;
  `services/seeded.random.ts` (`SeededRandom implements IRandom`); `constants/postman-converter.constant.ts`
  (`postmanConverterOptions`, design §1.2; `postmanFakerSeed`); `exceptions/postman-conversion-failed.exception.ts`.
- **Behaviour.** `result: false` raises `Postman/ConversionFailed` (exit 1) with the converter's reason; a throw is an
  internal fault. One conversion at a time per adapter (a queued promise), since the faker's seed is module state.
- **Tests.** On the seeded cache (`requireSeeded`): `it('raises Postman/ConverterMissing when the cache has no marker')`;
  `it('converts the same document to the same bytes apart from IDs')` (two adapters, one process, and a
  `unit-process` spec across two processes); `it('seeds the faker it requires')` (the deep import resolves and its
  `random` option is the seeded one during a conversion); `it('raises Postman/ConversionFailed for an invalid
  document')`.
- **Commit:** `feat(postman): convert with openapi-to-postmanv2, seeded (F49)`. **Depends on:** 1402, 1419.

### Task 1418: converter setup and `stainlex postman setup` (M)
- **Files.** `services/postman-converter-setup.service.ts` (design §2.5: copy the pinned files into a fresh directory
  beside the target, `npm ci --ignore-scripts --no-audit --no-fund --omit=dev` through core's `ChildProcessService`
  and the npm toolchain, `NPM_CONFIG_REGISTRY` passed through, the installed version checked, rename into place, the
  marker last; a matching marker runs nothing; the registry URL printed first, without credentials);
  `constants/postman-converter-setup.constant.ts` (directory names, the marker, the timeout);
  `exceptions/postman-converter-setup-failed.exception.ts`; `packages/core/src/services/env.service.ts` and
  `schemas/env.schema.ts` (`STAINLEX_POSTMAN_CONVERTER_DIR`, default `<cache>/postman-converter/6.4.6`);
  `apps/cli/src/services/postman-command.service.ts` (the `postman` group and `setup`); the
  `Postman/ConverterSetupFailed` and `Postman/ConverterMissing` rows on [F4](../../02-spec/f04-diagnostics.md).
- **Tests.** Over a fake process runner and a temporary cache: `it('writes the marker last')`; `it('leaves no trusted
  cache when npm ci fails')`; `it('runs nothing when the marker matches')`; `it('passes NPM_CONFIG_REGISTRY to npm')`;
  `it('refuses an installed version that is not the pin')`; `it('never prints a token from the registry URL')`.
- **Commit:** `feat(postman): stainlex postman setup installs the pinned converter (F49)`. **Depends on:** 1401.
  **Waits on:** — (PC-18, PC-19 ruled, D163).

### Task 1419: the seeded converter cache (S)
- **Files.** `tools/seed-postman-converter.mjs` (the same install into `.cache/postman-converter/`, keyed by the
  lock's hash through `tools/lib/seed-cache.mjs`, as `tools/seed-deno.mjs` is) and its `.d.mts`; `package.json`
  (`seed:postman`); `tools/seed-offline-caches.spec.ts`; the CI workflow's seed cache step; a
  `postman-converter.spec-support.ts` (`requireSeeded`, naming `pnpm seed:postman` on a miss).
- **Tests.** `it('keys the cache by the lock')`; the seed-cache specs; a spec on a missing seed fails naming the
  command.
- **Commit:** `build(postman): seed the converter cache for specs and CI (F49)`. **Depends on:** 1418.
