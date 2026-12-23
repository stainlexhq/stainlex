---
title: F49 Postman collection plan, tasks 2 (v1) — the generate lane (1404–1409), the push lane (1410–1413), the close (1414–1417)
version: 1
status: ruled 2026-12-17 (PC-1 to PC-17 and the names; PC-11, PC-13 and PC-16 changed); PC-18 to PC-20 as recommended (D163)
milestone: F49
---

# F49 Postman collection plan, tasks 2

The generate lane, the push lane and the close of the [F49 plan](f49-postman-plan-v1.md), whose global constraints
and review focus apply. Stainlex is the open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. Context: [design](f49-postman-design-v1.md) §2–§3 and
[design 2](f49-postman-design-2-v1.md) §4–§8. Each brief is written for the rulings of 2026-12-17 and the recommended
option of the open PC-rows it waits on. Paths are under `packages/postman/src` unless stated.

---

## Generate lane (1404–1409)

### Task 1404: the method index and the request match (M)
- **Files.** `services/postman-method-index.service.ts` (`listKeptMethods(model): IPostmanMethodEntry[]`: the walk of
  design §3.2, client methods last, the drop rules); `services/postman-request-match.service.ts`
  (`toRequestKey(request: IPostmanRequest): string`, `toMethodKey(method: IMethodModel): string`,
  `pairRequests(...)`: design §3.4); `interfaces/i-postman-method-entry.ts` (`ILocatedMethod` plus its key and its
  folder path), `i-postman-request-pairing.ts`; the `Postman/RequestUnmatched` and `Postman/MethodNotConverted`
  rows on [F4](../../02-spec/f04-diagnostics.md) and the regenerated catalogue.
- **Tests.** `it('drops a method with document: false')`; `it('drops a method under a resource with document:
  false')`; `it('drops a method skipped for every enabled target')`; `it('keeps a method skipped for one target')`;
  `it('keeps a method of a custom resource')`; `it('lists a client method at the root')`; `it('keys GET and DELETE on
  one path apart')`; `it('matches :card_id to {card_id}')`; `it('matches names holding - and .')`; `it('ignores an
  operation's own server when keying')`; `it('raises a Note for a WebSocket method')`; `it('warns on a converter
  request that matches no method')`.
- **Commit:** `feat(postman): index the SDK's methods and match requests (F49)`. **Depends on:** 1403.

### Task 1405: the assembler (L)
- **Files.** `services/postman-collection-assembler.service.ts` (`assemble(converted, pairings, model):
  IPostmanCollection`: folders per resource, nested, in config order; requests named by method path; descriptions;
  empty folders left out; unconfigured endpoints counted, not written; several methods on one endpoint: design §3.4);
  `interfaces/i-postman-assembly.ts` (the collection plus the counts the summary prints). Split into a folder builder
  and a request builder if the file nears 300 lines.
- **Tests.** `it('puts each request in its resource folder, nested')`; `it('names each request by its dotted
  path')`; `it('keeps the converter's URL, headers, body and responses unchanged')`; `it('owns one endpoint by the
  first method and names the alias')`; `it('writes no folder for a resource with no request')`; `it('counts the
  endpoints not in the SDK')`.
- **Commit:** `feat(postman): shape the collection like the SDK (F49)`. **Depends on:** 1404.

### Task 1406: identity and serialisation (M)
- **Files.** `services/postman-identity.service.ts` (`applyStableIds(collection): void`; UUID v5 from the keys of
  design §3.5 through `node:crypto` SHA-1; `toCollectionFiles(...)`: two-space JSON, LF, final newline, file names);
  `constants/postman-identity.constant.ts` (`postmanIdNamespace`).
- **Tests.** `it('derives the same ID from the same method path')`; `it('gives every item, response and the collection
  a v5 UUID')`; `it('writes byte-identical collections on two runs')`; `it('ends each file with one LF')`.
- **Commit:** `feat(postman): stable IDs and bytes (F49)`. **Depends on:** 1405.

### Task 1407: auth and environment files (M)
- **Files.** `services/postman-auth.service.ts` (design 2 §4.1–§4.2: variable names, collection auth, per-request
  exceptions, `noauth`, the placeholder rewrite); `services/postman-environment.service.ts` (design 2 §4.3);
  `interfaces/i-postman-auth-variable.ts`; the `Postman/AuthVariableUnbound` row on F4.
- **Tests.** `it('puts the first credential scheme on the collection')`; `it('sets per-request auth where the first
  alternative differs')`; `it('writes noauth for security: []')`; `it('names two API-key variables apart')`;
  `it('writes one environment file per SDK environment')`; `it('writes every auth variable empty and secret')`;
  `it('reads no process environment')` (a spec that sets a credential variable and scans every output byte).
- **Commit:** `feat(postman): collection auth and environment files (F49)`. **Depends on:** 1406.

### Task 1408: `stainlex postman generate` (M)
- **Files.** `services/postman-collection.service.ts` (the use case of design §3.1); `postman.module.ts`;
  `packages/core/src/postman.wiring.ts` (`createPostmanMethods`, design §2.4) and `core.module.ts`;
  `packages/core/src/interfaces/i-stainlex-core.ts` (`postman`), `i-core-options.ts` (`postmanPartOverrides`);
  `apps/cli/src/services/postman-command.service.ts` (the `postman` group and `generate` with `--out`, `--dry-run`);
  `apps/cli/src/constants/cli-command-groups.constant.ts`; `apps/cli/src/schemas/postman-result.schema.ts` registered
  in `schema --result` without a `schemaVersion` bump (the `preview` pattern); the reporter lines.
- **Behaviour.** Writes only under `--out`, overwriting its own file names; prints the files, the request and folder
  counts and the endpoints not in the SDK; exit 0, 1 (a stopped model or a failed conversion), 2 (usage, or
  `Postman/ConverterMissing` when `postman setup` has not run), 3. Never opens a socket.
- **Tests.** `cli-program.postman.spec.ts`: `it('writes the collection and environments under --out')`; `it('lists
  and writes nothing with --dry-run')`; `it('prints the JSON document')`; `it('exits 1 when the spec does not
  load')`; `it('exits 2 with Postman/ConverterMissing and names postman setup')`.
- **Commit:** `feat(cli): stainlex postman generate (F49)`. **Depends on:** 1407.

### Task 1409: goldens, validity and determinism (M)
- **Files.** `test/fixtures/postman/<fixture>/expected/` for the fixtures of design 2 §8;
  `packages/postman/src/services/postman-golden.spec.ts` (generate, compare byte for byte, validate against the v2.1
  schema); `tools/compare-determinism.mjs` (the fixtures join its list).
- **Tests.** On the seeded converter cache (1419): `it('matches the golden for <fixture>')` per fixture;
  `it('validates every golden against the v2.1 schema')`; the determinism compare passes twice.
- **Commit:** `test(postman): goldens for the fixtures (F49)`. **Depends on:** 1408.

---

## Push lane (1410–1413)

### Task 1410: the Postman API client (M)
- **Files.** `services/postman-api-client.service.ts` (`PostmanApiClient`, the `RunscopeApiClient` pattern: `readCollection(uid)`,
  `replaceCollection(uid, collection)`, `createCollection(workspaceId, collection): IPostmanCreatedCollection`
  (`POST /collections?workspace=`, every ID removed first); design 2 §5.1–§5.4); `interfaces/
  i-postman-created-collection.ts` (`id`, `uid`); `constants/postman-api.constant.ts` (default base URL,
  user agent, timeouts, retry limits, the 100 MB cap); `interfaces/i-postman-api-settings.ts` (base URL, key);
  `exceptions/`: `postman-api-key-missing`, `postman-access-denied`, `postman-collection-not-found`,
  `postman-rate-limited`, `postman-request-failed` (`.exception.ts` each); the `Postman/*` rows on F4.
- **Tests.** Over an in-memory `IHttpRequester` fake: `it('sends the key in x-api-key and nowhere else')`; `it('never
  puts the API key in a message')`; `it('maps 401 and 403 to Postman/AccessDenied')`; `it('maps a not-found 400 and a
  404 to Postman/CollectionNotFound')`; `it('retries a 429 at most twice, waiting Retry-After')`; `it('never retries an
  exhausted monthly quota')`; `it('refuses a collection over 100 MB before sending')`; `it('narrows the GET body')`;
  `it('creates in the named workspace with every ID removed')`; `it('reads the new UID from the answer')`.
- **Commit:** `feat(postman): the Postman API client (F49)`. **Depends on:** 1402.

### Task 1411: the merge (L)
- **Files.** `services/postman-collection-merge.service.ts` (`merge(local, remote, isPruning):
  IPostmanMergeOutcome`, `local` being the collection read from the file `generate` wrote: the ownership table of
  design 2 §6, matching by the request key of 1404 built from each side's `method` and `url.path`); `interfaces/
  i-postman-merge-outcome.ts` (the PUT body and the change report: added, changed, removed, kept, unchanged count);
  the `Postman/RequestKept` row on F4. Split folder and request merging into two services if near the cap.
- **Tests.** On recorded remote collections: `it('reuses the remote ID of every matched request')`; `it('keeps the
  collection description and scripts the team edited')`; `it('keeps a request's scripts and the examples the team
  saved')`; `it('keeps an unknown request and warns')`; `it('removes it with --prune')`; `it('matches a request
  renamed by hand')`; `it('reports no change and sends nothing when equal')`.
- **Commit:** `feat(postman): merge a push into the remote collection (F49)`. **Depends on:** 1404, 1410.

### Task 1412: `stainlex postman push`, from the file, with `--create` (L)
- **Files.** `services/postman-push.service.ts` (design 2 §5.1: usage checks, find exactly one
  `*.postman_collection.json` under `--out`, validate it with 1402's schema service, GET, merge, PUT; `--create` with
  `--workspace` POSTs a missing collection and reports its UID); `exceptions/postman-collection-file-missing.exception.ts`,
  `postman-collection-file-invalid.exception.ts`; `postman.module.ts` and `core`'s wiring (the requester and timer
  monitor binds; no converter, no model); `apps/cli/src/services/postman-command.service.ts` (`push` with `--out`,
  `--collection`, `--api-key-env`, `--api-url`, `--prune`, `--dry-run`, `--create`, `--workspace`;
  `POSTMAN_COLLECTION_UID` and `POSTMAN_API_KEY` through `EnvService`); `packages/core/src/services/env.service.ts` and
  `schemas/env.schema.ts` (the two variables); `postman-result.schema.ts` (the push document, with `created`); the
  `Postman/CollectionFile*` rows on F4.
- **Tests.** `cli-program.postman.spec.ts` and the service spec: `it('exits 2 with no collection UID and no
  --create')`; `it('exits 2 for --create without --workspace')`; `it('exits 2 with no key, before any request')`;
  `it('refuses with Postman/CollectionFileMissing and names generate')`; `it('exits 2 naming the files when --out holds
  two collections')`; `it('refuses a file that fails the v2.1 schema before any request')`; `it('reads the UID from
  POSTMAN_COLLECTION_UID')`; `it('exits 1 with Postman/CollectionNotFound naming both fixes')`; `it('creates a missing
  collection with --create and prints its UID')`; `it('sends one GET and no PUT or POST with --dry-run')`; `it('never
  loads the converter')`; `it('prints the change report as JSON')`.
- **Commit:** `feat(cli): stainlex postman push (F49)`. **Depends on:** 1411. **Waits on:** — (PC-20 ruled, D163).

### Task 1413: the fake Postman API and the end-to-end spec (M)
- **Files.** `src/test-support/fake-postman-api.spec-support.ts` (design 2 §8: a loopback server storing
  collections per workspace, GET, PUT and `POST ?workspace=`, scripted failures); `test/e2e/f49-postman.e2e.spec.ts`
  (the built CLI on the seeded converter cache: generate petstore, `push --create --workspace`, push twice; a 429 then
  success; a 401).
- **Tests.** `it('creates, pushes, then finds nothing to change')`; `it('waits out one 429')`; `it('exits 1 on a 401 with
  Postman/AccessDenied')`; the specs construct only `LoopbackOnlyHttpRequester`.
- **Commit:** `test(postman): fake Postman API and e2e (F49)`. **Depends on:** 1408, 1412.

---

## Close (1414–1417)

### Task 1414: docs and the CI guide (S)
- **Files.** `docs/cli/commands/postman.md`, `postman-setup.md`, `postman-generate.md`, `postman-push.md` (generated
  blocks through `apps/cli/tools/generate-cli-reference.mjs`); `docs/cli/guides/postman.md` (design 2 §7: setup,
  generate, then push, with the cache step; the first-time paths, import or `--create --workspace`) and the guides
  index; `docs/cli/environment.md` (a Postman section: `POSTMAN_API_KEY`, `POSTMAN_COLLECTION_UID`,
  `STAINLEX_POSTMAN_CONVERTER_DIR`, and `NPM_CONFIG_REGISTRY` for `postman setup`); `docs/cli/exit-codes.md`
  (the per-command row and the code 1 sentence); `apps/cli/README.md`'s Commands section.
- **Tests.** `pnpm harness` (the CLI reference `--check`); the docs build if one exists.
- **Commit:** `docs(cli): stainlex postman and the CI guide (F49)`. **Depends on:** 1409, 1413.

### Task 1415: wiki notes (S)
- **Files.** [F42](../../02-spec/f42-stainlex-cli.md): a dated note (the `postman` group; `push` reaches the Postman
  API by D158, and `postman setup` the npm registry by D161, as `monitor setup` does; `generate` stays offline);
  [F49](../../02-spec/f49-postman-collection.md): a status note; [F4](../../02-spec/f04-diagnostics.md): the
  `Postman/*` codes' "Specified on F49"; the spec index's status.
- **Commit:** `docs(wiki): F49 built notes`. **Depends on:** 1414.

### Task 1416: names and the real-workspace proof (S)
- **Do.** Apply the confirmed names of the [names page](f49-postman-names-to-confirm-v1.md) repo-wide and mark rows
  "Applied <date>". Then, **with the maintainer** (their key, their workspace, never a CI secret of the project):
  set up and generate petstore, `push --create --workspace` it, push a change, fork it in a second workspace and pull;
  answer R-1 to R-8 of design 2 §10. Record each answer, the commands and the date on `f49-postman-proof-v1.md` (create; folder index row).
- **Commit:** `docs(wiki): F49 names applied and the workspace proof`. **Depends on:** 1415.
  **On the maintainer:** the key and the 20 minutes.

### Task 1417: the gate (M)
- **Do.** `pnpm seed:postman`; `pnpm check`; the determinism compare; `python tools/verify-wiki.py`; `python
  tools/check-phase-gate.py --self-test`; `pnpm pack:cli` and the tarball e2e: the bundle does not carry the
  converter (its size unchanged), the tarball carries the two pinned converter files, and `postman generate` with an
  empty cache exits 2 with `Postman/ConverterMissing`, offline. Fix rounds as the reviews need.
- **Depends on:** 1416.

---

## Self-review

- **Spec coverage.** F49's must-do lines: converter, pin and cache install (1400, 1401, 1403, 1418, 1419), regroup
  and rename (1404, 1405), drops (1404), environment file (1407), commands and no key (1408, 1412, 1418), push from
  the file and `--create` (1410–1412), forks (1416), CI (1414), P8 (D158, D161, 1415). Acceptance 1–2 (1409), 3 (1404,
  1405), 4 (1407, 1410), 5 (1411, 1413), 6 (1410, 1412), 7 (1414), 8 (1412), 9 (1418, 1417).
- **The 2026-12-17 rulings.** PC-11 (`--create`, `--workspace`): 1410, 1412, 1413, 1414. PC-13 (push uploads the
  file): 1402's schema service, 1411, 1412, 1414. PC-16 (cache install): 1400, 1401, 1403, 1418, 1419, 1417; no task
  bundles the converter.
- **No placeholders.** Every brief names its files, its interfaces and its tests; the commit subjects follow the repo's
  conventional commits.
- **Consistency.** Keys are built once (1404) and reused by the merge (1411) on the file's requests; IDs once (1406);
  the v2.1 check once (1402), used by push and the goldens; one requester and timer binding (core), shared with the
  monitor; the converter loaded in one place (1403) from the directory one service installs (1418).
