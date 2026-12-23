---
title: F49 Postman collection design (v1) — decisions, evidence, architecture, the generate pipeline
version: 1
status: ruled 2026-12-17 (PC-1 to PC-17; PC-11, PC-13 and PC-16 changed by the maintainer); PC-18 to PC-20 as recommended (D163)
milestone: F49
---

# F49 Postman collection design

This page describes how **stainlex** would build [F49](../../02-spec/f49-postman-collection.md), Postman collection
generation and sync. Stainlex is the open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. F49 writes a Postman collection from the spec and config that build the SDKs, named the way
the SDK is named, and pushes it to an existing collection in the user's Postman workspace.

**Four things are ruled** (the maintainer, 2026-12-17; D155–D158 in the
[decision log — phase 3, F49](../../06-decisions/decision-log-phase-3-f49.md)): Postman's `openapi-to-postmanv2` does
the conversion, pinned to one exact version, under a thin stainlex layer; it is its own command, `stainlex postman`,
with no `stainless.yml` key; push is built in, as a ruling on P8; and it has its own F-page. **The maintainer then
ruled on PC-1 to PC-17 the same day** (D159–D162): the recommendation stands for fourteen; PC-11 (push may create a
missing collection with `--create --workspace`), PC-13 (push uploads the file `generate` wrote) and PC-16 (the
converter is an optional install into the stainlex cache, not bundled) changed. Three questions those changes raise
PC-18 to PC-20, were ruled the same day as recommended (D163).

The pages: this one (§0–§3: decisions, evidence, architecture, the generate pipeline);
[design 2](f49-postman-design-2-v1.md) (§4–§10: auth and environments, push, the merge rule, CI, tests, risks, the
UNCONFIRMED register). Tasks: the [F49 plan](f49-postman-plan-v1.md) and [tasks 2](f49-postman-plan-tasks-2-v1.md).
Names: [names to confirm](f49-postman-names-to-confirm-v1.md).

The design argues from `develop` at `8eeae138`, read on 2026-12-17. Paths are relative to the repository root.

---

## 0. Decisions for the maintainer

**Ruled by the maintainer on 2026-12-17.** PC-1 to PC-10, PC-12, PC-14, PC-15 and PC-17 take the recommended option
(D162). PC-11, PC-13 and PC-16 are **changed** (D159, D160, D161); their rows below say what was ruled. The names page
is confirmed the same day.

| # | Question | Options | Ruled 2026-12-17 (the recommendation unless marked changed) | What it changes |
|---|---|---|---|---|
| PC-1 | Request name (§3.3) | (a) the full dotted path, `pets.retrieve`; (b) the method name alone, `retrieve`, inside folder `pets`; (c) the operation summary, with the dotted path in the description | (a): the ruling's own example; unique across the collection, searchable, and the name F48's `call` steps use | the assembler, goldens |
| PC-2 | Folder shape for sub-resources (§3.3) | (a) nested folders (`accounts` › `cards`); (b) one flat folder per resource path (`accounts.cards`) | (a): mirrors the SDK's `client.accounts.cards`; Postman folders nest | the assembler |
| PC-3 | Which members are dropped (§3.2) | (a) `document: false`, or excluded from **every** enabled target (`excludedTargets`), on the method or any ancestor resource; keep `custom: true`; (b) excluded from **any** target; (c) only `skip: true` | (a): a request exists exactly when some SDK has the method; a `custom: true` resource still has an endpoint the API serves | the method index |
| PC-4 | Spec endpoints bound to no method (§3.2) | (a) dropped, counted in the summary; (b) kept in an `Other endpoints` folder | (a): the collection mirrors the SDK; `lint` already lists them as `Endpoint/NotConfigured` | the assembler |
| PC-5 | Alias methods (`aliasOf`) and one endpoint bound to several methods (§3.4) | (a) one request per SDK method, duplicated; (b) one request, under the first method in model order, the others named in its description | (b): Postman has one request per endpoint; duplicates drift apart when a team edits one | the assembler |
| PC-6 | Converter `parametersResolution` (§1.2) | (a) `Schema` (type placeholders such as `<string>`, Postman's default); (b) `Example` (the spec's examples, else faked values) | (a): deterministic with a seeded faker alone; (b) also needs fixed `date`, `date-time` and `time` generators, because the faker reads the clock (§1.3) | the converter options |
| PC-7 | How faked values become deterministic (§1.3) | (a) seed the converter's own faker (`assets/json-schema-faker.js`, option `random`) with a fixed-seed generator; (b) replace every body with writer-kit's test values; (c) patch `Math.random` for the conversion | (a): one documented faker option, no reimplementation; a spec pins the deep import, so an upgrade that moves it fails loudly. (c) is global state; (b) rewrites what Postman maintains | the converter adapter |
| PC-8 | Auth variable names (design 2 §4.1) | (a) the SDK client option's name, camelCased (`apiKey`); (b) the converter's names (`bearerToken`, `apiKey`, `basicAuthUsername`); (c) the SDK's environment variable (`PETSTORE_API_KEY`) | (a): the name an SDK user writes; unique per option, where (b) gives two API-key schemes the same `{{apiKey}}` | the auth service, goldens |
| PC-9 | Where auth sits (design 2 §4.2) | (a) collection-level auth from the client's first credential scheme, requests inheriting it, per-request auth only where a method's first security alternative differs, `noauth` where it needs none; (b) per-request auth on every request (the converter's output) | (a): one place to set a key in Postman; a fork inherits it | the auth service |
| PC-10 | Environment files (design 2 §4.3) | (a) one per SDK environment (`client.environments`), else one from the spec's first server; (b) one file, the first environment; (c) none, `baseUrl` as a collection variable only | (a): Postman's environment switch mirrors the SDK's `environment` option | the environment service, files |
| PC-11 | A collection that is not there (design 2 §5.3) | (a) `Postman/CollectionNotFound`, exit 1, with the fix "import the generated file once and set its UID"; (b) a `--create --workspace <id>` path that `POST`s it; (c) create it silently | **Changed (D159):** (a) by default, plus (b): with `--create`, push creates a missing collection in the workspace `--workspace <id>` names (`POST /collections?workspace={id}`, §1.4) and prints the new UID; `--create` without `--workspace` is a usage error (exit 2) | push, the client, docs |
| PC-12 | **The merge rule:** what push keeps of what the team edited (design 2 §6) | (a) field ownership: stainlex owns the folders and the requests it generates; the team owns the collection description, collection scripts, collection variables other than `baseUrl`, each request's scripts and the examples they saved; remote IDs are kept; a remote request stainlex did not generate is kept and warned, removed only with `--prune`; (b) replace everything; (c) a three-way merge against the last pushed collection | (a): what Postman's own sync does by default (it never deletes unless asked, §1.4) and the P5 spirit: hand work is never silently lost. (c) needs state stainlex would have to store somewhere | the merge service, push |
| PC-13 | What push sends (design 2 §5.1) | (a) a collection built in memory from the same inputs as `generate`; (b) the file `generate` wrote (`--file`); (c) both | **Changed (D160):** (b): push reads `<out>/<slug>.postman_collection.json` (default `postman/`), validates it against the v2.1 schema, and never rebuilds; a missing file tells the user to run `generate` first | push, the CI guide |
| PC-14 | Sync or async PUT (design 2 §5.4) | (a) synchronous, 300 s timeout; (b) `Prefer: respond-async` and polling `GET /collection-updates-tasks/{taskId}` | (a): one request and no polling; a 2.2 MB collection was reported to take about 3 minutes, inside the timeout. Async can follow if a user hits it | the client |
| PC-15 | Where the code lives (§2.1) | (a) a new package `@stainlex/postman`, typed against `@stainlex/monitor`'s `IHttpRequester` and `ITimer` ports; (b) lift those ports into a shared package first; (c) a module inside `monitor` | (a): a downward edge to the one HTTP door the repo has (redirect and loopback guards included); (b) is a refactor of 0.1's monitor for one consumer; (c) mixes two features | packages, wiring |
| PC-16 | Shipping the converter (§2.5) | (a) bundled into the CLI, loaded on first use of `postman`; (b) a release dependency installed beside the bundle; (c) an optional install on first use | **Changed (D161):** (c): an optional install of the pinned converter, with its integrity, into the stainlex cache, offline after that, on the precedent of the monitor's Deno (§2.5) | the cache, setup, seeds |
| PC-17 | The pinned version (§1.1) | (a) 6.4.6 (2026-12-02, the latest); (b) 6.4.5 | (a): published more than seven days before the pinned lock is cut | the pinned lock (§2.5) |

**Still open** (raised by the changed rulings; tasks that wait on one say "Waits on PC-n"):

| # | Question | Options | Ruled (2026-12-17, D163): the recommendation | What it changes |
|---|---|---|---|---|
| PC-18 | When the converter is installed (§2.5) | (a) an explicit `stainlex postman setup`, and `generate` without it refuses with `Postman/ConverterMissing` naming the command (exit 2); (b) automatically on the first `generate`; (c) both: automatic, with `setup` for CI caches | (a): `generate` stays offline and predictable (F49 says so), CI caches the directory after one `setup`, and it is exactly `monitor setup`'s contract | setup, `generate`, docs |
| PC-19 | How it is installed (§2.5) | (a) `npm ci --ignore-scripts` with a pinned `package-lock.json` (integrity for the whole 85-package closure), run through the npm toolchain stainlex already resolves (`STAINLEX_TOOLCHAIN_NPM`); (b) stainlex downloads and unpacks each tarball itself, checking each integrity | (a): npm checks every integrity from the lock and honours `NPM_CONFIG_REGISTRY` natively; (b) reimplements npm's resolution and extraction | the setup service |
| PC-20 | `push` finds more than one `*.postman_collection.json` under `--out` (design 2 §5.1) | (a) a usage error naming them (exit 2), one API per `--out`; (b) push every one of them; (c) a `--file <path>` flag | (a): one collection UID per push; a repo with two APIs runs `generate` and `push` once per API, each with its own `--out` | push |

---

## 1. Evidence

### 1.1 The converter

| Fact | Value | Source (retrieved 2026-12-17) |
|---|---|---|
| Package, licence | `openapi-to-postmanv2`, Apache-2.0, by postmanlabs | [npm](https://www.npmjs.com/package/openapi-to-postmanv2), [repo](https://github.com/postmanlabs/openapi-to-postman) |
| Latest | 6.4.6, published 2026-12-02; 6.4.5 on 2026-11-23 | npm registry `time` |
| Node | `engines.node >=18`; CommonJS, `main: dist/index.js`, typings `dist/index.d.ts` (`SchemaPack` is `any`) | the tarball |
| Entry points | `convertV2(input, options, callback)`; input `{ type: 'string' \| 'json' \| 'file', data }` | `dist/index.d.ts`, README |
| Direct dependencies | 18, among them `postman-collection ^5.0.0`, `ajv ^8.11.0`, `swagger2openapi 7.0.8`, `lodash 4.18.1` | npm registry |
| Install footprint | 85 packages, 49 MB in `node_modules`; the package 19.8 MB unpacked, 605 files | local install, `--ignore-scripts` |
| Stray files | 6.4.5 and 6.4.6 both ship three copies of the package under `.claude/worktrees/agent-*/` (a packaging slip upstream); never `require`d, so they cost only disk in the cache (part of the 49 MB) | the tarball |
| Provenance | none on 6.4.4–6.4.6 or `postman-collection` 5.3.1, so `trustPolicy: no-downgrade` sees no drop | `npm view … dist.attestations` |

### 1.2 Options (from the tarball's `OPTIONS.md`)

The options that apply to `convertV2` and that stainlex fixes, so a version bump is the only way output changes:

| Option | Default | Stainlex | Why |
|---|---|---|---|
| `folderStrategy` | `Paths` | `Paths` | folders are rebuilt from the SDK model anyway (§3.3); `Paths` keeps one request per operation |
| `requestNameSource` | `Fallback` (summary, operationId, description, URL) | `Fallback` | the name is replaced (PC-1); the converter's name becomes the request's description heading |
| `parametersResolution` | `Schema` | `Schema` | PC-6 |
| `schemaFaker` | `true` | `true` | `false` still faked values in the probe (10 lines differed on petstore), so it buys nothing |
| `includeAuthInfoInExample` | `true` | `false` | saved examples carry no auth placeholders; auth lives at collection level (PC-9) |
| `alwaysInheritAuthentication` | `false` | `false` | stainlex sets auth itself (design 2 §4.2) |
| `enableOptionalParameters` | `true` | `true` | Postman's default: optional parameters present, enabled |
| `includeDeprecated` | `true` | `true` | a deprecated SDK method is still in the SDK |
| `includeWebhooks` | `false` | `false` | webhooks are not requests a client sends |
| `keepImplicitHeaders`, `preferredRequestBodyType`, `stackLimit`, `indentCharacter` | `false`, `first-listed`, `10`, `Space` | defaults | — |

### 1.3 Determinism probe (observed 2026-12-17)

Node 24.22.2 on Windows 11, the converter 6.4.6 installed into a scratch directory with `--ignore-scripts`, each
conversion in a fresh process, on `test/fixtures/openapi/petstore-swagger2/openapi3.yaml`,
`test/fixtures/monitor/cards/openapi.yml` and `packages/conformance/fixtures/{pagination,auth}/openapi.yml`.

1. **IDs are random.** Every item `id`, every saved response `id` and `info._postman_id` is a fresh UUID v4 on each
   run (`postman-collection`'s `Property` calls `uuid.v4()`); 57 lines of the petstore collection differ.
2. **Faked values are random.** With `Schema`, an enum value is picked at random (petstore's `status`: `available`
   one run, `pending` the next); with `Example`, integers are random too (72 and 103 lines differ on petstore).
3. **The faker's random source can be seeded.** The converter vendors json-schema-faker as
   `assets/json-schema-faker.js` and requires that one module; its option `random` (default `Math.random`) is the only
   random source the probe reached. Setting `random` to a fixed-seed generator before converting made every non-ID
   byte identical across runs for all four fixtures under `Schema`, and for three of four under `Example`.
4. **The clock leaks under `Example`.** The faker's `date` generator starts from `new Date()`, so petstore's
   `shipDate` differed by the run's milliseconds (6 lines) even with the seed. Under `Schema`, formats render as
   placeholders (`<dateTime>`) and the clock is never read.
5. **Order is stable.** Folders and items follow the spec's path order on every run; only IDs and faked values moved.

So the converter is **not byte-stable**, and two post-conditions make it so (§3.5): a seeded faker, and IDs derived
from stable keys. The probe scripts and outputs stay in the scratch directory; task 1400 repeats them in the repo.

### 1.4 The Postman API and app (retrieved 2026-12-17)

| Fact | Source |
|---|---|
| `PUT /collections/{collectionId}` replaces a collection's content; body `{ collection }` in v2.1 format; "Include the collection's ID values in the request body. If you do not, the endpoint removes the existing items and creates new items"; at most 100 MB; `Prefer: respond-async` returns 202 and a task; errors 400, 401, 403, 404, 409, 429, 500 | [replace a collection's data](https://learning.postman.com/api-docs/api-reference/collections/put-collection) |
| `GET /collections/{collectionId}` returns `{ collection }` with `info` (`_postman_id`, `uid`, `fork`, `updatedAt`) and items each with `id`; its documented not-found answer is a 400 "Collection Not Found" | [get a collection](https://learning.postman.com/api-docs/api-reference/collections/get-collection) |
| `POST /collections?workspace={id}`; without `workspace` the collection lands "in the oldest personal Internal workspace you own" | [create a collection](https://learning.postman.com/api-docs/api-reference/collections/create-collection) |
| Auth is the `X-API-Key` header; "Everything that you have access to in Postman is accessible with your API key"; EU teams use `api.eu.postman.com` | [API reference overview](https://learning.postman.com/api-docs/api-reference) |
| 300 requests a minute per user; `GET /collections` (the list) 10 in 10 s; a 429 carries `rateLimited` or `serviceLimitExhausted`, and `Retry-After` / `X-RateLimit-RetryAfter` in seconds; monthly quota headers `RateLimit-Remaining-Month` | same, and [rate limits](https://learning.postman.com/docs/reference/postman-api/postman-api-rate-limits) |
| Forks pull parent changes with **Pull changes** (manual), or automatically "for collections that contain only HTTP requests"; "Watch the source collection" notifies of changes | [fork elements](https://learning.postman.com/docs/collaborating-in-postman/using-version-control/forking-elements) |
| Postman's own spec-to-collection sync is started by hand and "doesn't delete elements from a generated collection" unless **Remove orphan requests** is set | [generate collections](https://learning.postman.com/docs/design-apis/specifications/generate-collections) |
| Environment variables have `type: default \| secret`; a secret's value is masked | [create an environment](https://learning.postman.com/api-docs/api-reference/environments/create-environment) |
| The collection v2.1 schema is JSON Schema draft-04 (`id`, not `$id`); top level requires `info` and `item`; an item requires only `request` | [schema](https://schema.postman.com/json/collection/v2.1.0/collection.json), [postmanlabs/schemas](https://github.com/postmanlabs/schemas) (Apache-2.0) |
| Postman's own CLI reads its key from `POSTMAN_API_KEY` | [postman-cli README](https://www.npmjs.com/package/postman-cli) |

---

## 2. Architecture

### 2.1 The package (PC-15)

A new package, `packages/postman` (`@stainlex/postman`), between `sdk-model` and `core`:

| Depends on (stainlex) | For |
|---|---|
| `sdk-model` | `ISdkModel`, `IMethodModel`, `ILocatedMethod`, the security and environment models |
| `diagnostics` | `DomainException`, the collector for `Postman/*` findings |
| `monitor` (types only) | `IHttpRequester`, `ITimer` and their request and exchange shapes; specs use its `test-support` `LoopbackOnlyHttpRequester` |
| `writer-kit` | `IRandom` (the seeded generator implements it), `IOutputFile` for the written files |

All edges run downwards; nothing depends on `postman` but `core`. The converter is **not** a dependency of the
package (D161): it is loaded from the stainlex cache (§2.5). Runtime dependency: `ajv-draft-04` at exactly `1.0.0`, for
push's v2.1 schema check of the file (D160) and the specs' check of the goldens.

### 2.2 Ports and adapters

| Port | Purpose | Adapter |
|---|---|---|
| `ICollectionConverter` (new, `ports/collection-converter.port.ts`) | Converts one OpenAPI document to an unprocessed v2.1 collection | `OpenapiToPostmanCollectionConverter` (`services/openapi-to-postman.collection-converter.ts`); specs of later stages use recorded converter outputs |
| `IHttpRequester` (monitor's) | The Postman API exchanges | `NodeHttpRequester`, bound in core; specs: a loopback fake server |
| `ITimer` (monitor's) | The wait before a rate-limit retry | `GlobalTimer`; specs: `FakeTimer` |
| `IRandom` (writer-kit's) | The faker's random source | `SeededRandom` (`services/seeded.random.ts`), a fixed-seed generator constructed in the module, never `CryptoRandom` |

The placement table gains one suffix, `*.collection-converter.ts`; `.random.ts` is already a row.

### 2.3 Services

| Service | Does |
|---|---|
| `PostmanMethodIndexService` | Lists the SDK's methods as `ILocatedMethod` (client methods included), drops hidden and skipped ones (PC-3), keys each by verb and path (§3.2) |
| `PostmanRequestMatchService` | Keys each converter request the same way and pairs it with a method (§3.4) |
| `PostmanCollectionAssemblerService` | Builds the folders and requests in SDK order (§3.3) |
| `PostmanIdentityService` | Derives every ID from a stable key; serialises the files (§3.5) |
| `PostmanAuthService`, `PostmanEnvironmentService` | Collection auth and the environment files ([design 2](f49-postman-design-2-v1.md) §4) |
| `PostmanCollectionService` | The `generate` use case: model and spec in, `IOutputFile[]` and findings out |
| `PostmanApiClient` | The only door to the Postman API: GET and PUT, the key header, error and rate-limit mapping (design 2 §5) |
| `PostmanCollectionMergeService` | The merge rule (design 2 §6) |
| `PostmanPushService` | The `push` use case: read and validate the file, read remote, merge, PUT, POST under `--create`, or report |
| `PostmanConverterSetupService` | `postman setup`: installs the pinned converter into the cache (§2.5) |

### 2.4 Composition root and CLI

- `packages/postman/src/postman.module.ts` exports `createPostmanModule(parts)`; `IPostmanModuleParts` carries the
  converter, requester, timer, the diagnostics module and `loadApiModel`.
- `packages/core/src/postman.wiring.ts` exports `createPostmanMethods(...)`, the monitor wiring's pattern: it binds the
  adapters, reuses the one `NodeHttpRequester` monitor builds and loads the model through
  `BuildService.inspectModel` (the stages up to the SDK model; `loaded.spec.bundledDocument` is the transformed spec).
  `IStainlexCore` gains `postman`; `ICoreOptions` gains `postmanPartOverrides` for specs.
- `apps/cli` gains a `postman` group (`cli-command-groups.constant.ts`) and `postman-command.service.ts`.
- The CLI bundle is unchanged (D161): the converter is neither bundled nor a release dependency. The pinned
  `packages/postman/converter/package.json` and `package-lock.json` are shipped in the CLI's asset tree
  (`tools/lib/ship-assets.mjs`), as the monitor's sandbox files are, so `setup` installs exactly them.

### 2.5 The converter in the cache (D161, PC-18, PC-19)

The precedent is the monitor's Deno: `monitor setup` downloads pinned bytes once into the stainlex cache, refuses
any that differ, and every later run is offline; `tools/seed-deno.mjs` seeds the same layout for specs and CI.

- **Pins.** `packages/postman/converter/package.json` depends on `openapi-to-postmanv2` at exactly `6.4.6`;
  `package-lock.json` (lockfile v3) holds the version and `integrity` of each of the 85 packages in the closure,
  `openapi-to-postmanv2-6.4.6.tgz` being `sha512-6GjS/5nh+SErvNbZacauRHm4n9y38YNuxTMtEmRCb9O+YazsqulEZ15E2m4BcfIrbHzeYGQsYd7kiW1DW6j5TA==`.
  Task 1400 cuts the lock once with the repo's supply-chain settings in force; a bump is its own task.
- **Where.** `<cache>/postman-converter/6.4.6/` (`<cache>` is `STAINLEX_CACHE_DIR`'s directory), or the directory
  `STAINLEX_POSTMAN_CONVERTER_DIR` names (as `STAINLEX_DENO_DIR` does for Deno).
- **Install** (`stainlex postman setup`, PC-18 (a)). Copies the two pinned files into a fresh directory beside the
  target, runs `npm ci --ignore-scripts --no-audit --no-fund --omit=dev` there through the npm toolchain
  (`STAINLEX_TOOLCHAIN_NPM`, PC-19 (a)), with `NPM_CONFIG_REGISTRY` passed through when set; npm refuses any tarball
  whose integrity differs from the lock. Then it checks the installed `openapi-to-postmanv2/package.json` names 6.4.6,
  renames the directory into place and writes a marker holding the lock's SHA-256 last, so a failure never leaves a
  trusted cache. Every URL npm will fetch from (the registry) is printed first. A cache whose marker matches makes no
  request at all. Failures: `Postman/ConverterSetupFailed` (exit 1), with npm's exit code and the first line of its
  error, never a token from an `.npmrc`.
- **Use.** The adapter loads the converter with `createRequire(<dir>/package.json)`, so the main entry and the faker's
  deep import (`openapi-to-postmanv2/assets/json-schema-faker.js`) are one module instance. A directory with no
  matching marker is `Postman/ConverterMissing` (exit 2): "run `stainlex postman setup` once". Only `generate` needs
  it; `push` never loads the converter.
- **Specs and CI.** `tools/seed-postman-converter.mjs` (`pnpm seed:postman`) runs the same install into
  `.cache/postman-converter/`, keyed by the lock's hash through `tools/lib/seed-cache.mjs`; a spec that needs the
  converter calls `requireSeeded` and fails naming `pnpm seed:postman`. No spec reaches the network (P8); the setup
  service's specs use a fake process runner.
- **Cost.** 49 MB on disk once per machine (85 packages, the stray copies included); the CLI tarball does not grow.

---

## 3. The generate pipeline

### 3.1 Steps

1. **Model.** `inspectModel` builds `ISdkModel` and the transformed spec. A run that stops before them fails as
   `lint` does (exit 1, its diagnostics).
2. **Convert.** The adapter loads the converter from the cache (§2.5), seeds the faker, calls `convertV2({ type: 'json', data: bundledDocument }, fixedOptions)`
   and wraps the callback in a promise. `result: false` is `Postman/ConversionFailed` (exit 1) with the converter's
   `reason`; a throw inside the converter is an internal fault (exit 3).
3. **Index and match** (§3.2, §3.4). **Assemble** (§3.3). **Auth and environments** (design 2 §4).
4. **Identity and serialise** (§3.5), then write under `--out`, or list the files under `--dry-run`.

### 3.2 Which methods appear (PC-3, PC-4)

- **Walk.** Resources depth first in config order, each resource's methods in config order, then `client.methods`
  (methods with no resource) — the order `ILocatedMethod.methodPath` already names, with the client's methods at the
  root under their own name.
- **Dropped:** a method or any ancestor resource with `isDocumented: false`; a method whose `excludedTargets` covers
  every enabled target (the resource's are already folded into it); a resource's `webSocketMethod` (Postman v2.1 has
  no WebSocket request; one `Postman/MethodNotConverted` Note each).
- **Key.** `<VERB> <path>`, upper-case verb and the model's path template (`GET /cards/{card_id}`).
- **Unconfigured endpoints** produce converter requests with no method; they are dropped and counted in the summary
  ("3 spec endpoints are not in the SDK"), with no new diagnostic: `lint`'s `Endpoint/NotConfigured` Notes list them.

### 3.3 The shape (PC-1, PC-2)

- One folder per resource, named by the resource's name as configured (`pets`), its description the resource's
  description; sub-resources nest. A resource left with no request after dropping has no folder.
- One request per method, named by its dotted path (`pets.retrieve`, `accounts.cards.list`); the converter's own name
  (the summary) and the operation's description become its description, in that order.
- The request's URL, parameters, headers, body and saved responses are the converter's, untouched.
- The collection's `info.name` is the converter's (the spec's `info.title`), its `info.description` the spec's.

### 3.4 Matching a converter request to a method

- The converter writes a path as segments with `:name` for a path parameter (`["cards", ":card_id"]`, host
  `{{baseUrl}}`). The match key turns `:name` back into `{name}` and joins with `/`: `GET /cards/{card_id}`. The base
  path in the server URL (`/v2` on petstore) sits in `baseUrl`, never in the segments, on both sides.
- **The same path with different verbs** gives different keys. **A path parameter whose name holds `-` or `.`**
  survives both directions unchanged (task 1404 tests `{card-id}` and `{card.id}`).
- **An operation with its own `servers`** gets another host variable from the converter; the key ignores the host,
  so it still matches, and the variable is kept (design 2 §4.3).
- **No match** for a converter request that is not an unconfigured endpoint, or a kept method with no converter
  request, is a bug in the key on one side: one `Postman/RequestUnmatched` or `Postman/MethodNotConverted` Warning,
  never a silent drop.
- **Several methods on one endpoint** (PC-5): the first in walk order owns the request; the description ends with
  "Also called as `pets.get`."

### 3.5 Identity and serialisation (PC-7)

- **Seed.** `SeededRandom` (a 32-bit generator, a fixed seed constant `postmanFakerSeed`) is set as the faker's
  `random` before each conversion. Conversions in one process run one after another, never concurrently.
- **IDs.** Every `id` and `info._postman_id` is a UUID version 5 (RFC 9562, SHA-1, a fixed stainlex namespace
  constant) of a stable key: the collection's `info.name`; a folder's resource path; a request's method path; a saved
  response's method path plus its index. Postman sees a well-formed UUID; the same SDK name always gives the same ID.
- **Schema URL.** `info.schema` is written as `https://schema.postman.com/json/collection/v2.1.0/collection.json`, the
  value the create and replace endpoints document (the converter writes the older `schema.getpostman.com` form).
- **Slug and name rulings (R12, dated 2026-12-18).** A name that slugs to nothing falls back to `collection` (the
  collection file) or `environment` (an environment file). Two environments that slug to the same file name stop
  `generate` with `Postman/EnvironmentNamesCollide` (exit 2). An item with no name is an internal fault, not a user error.
- **Bytes.** Two-space JSON, keys in the converter's insertion order (deterministic, §1.3 item 5), LF, a final
  newline. File names: `<slug>.postman_collection.json` and `<slug>.<environment>.postman_environment.json`, the
  slug from `info.name` (names page §3).
