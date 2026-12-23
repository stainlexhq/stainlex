---
title: F49 Postman collection design, part 2 (v1) — auth, environments, push, the merge rule, CI, tests, risks
version: 1
status: ruled 2026-12-17 (PC-1 to PC-17; PC-11, PC-13 and PC-16 changed by the maintainer); PC-18 to PC-20 as recommended (D163)
milestone: F49
---

# F49 Postman collection design, part 2

Sections §4–§10 of the [F49 design](f49-postman-design-v1.md) for **stainlex**, the open-source SDK generator with the
full functionality of Stainless and native `stainless.yml` migration. The decisions are in design §0: PC-1 to PC-17
are ruled (2026-12-17; PC-11, PC-13 and PC-16 changed), and PC-18 to PC-20 took
their recommendations (D163). Feature: [F49](../../02-spec/f49-postman-collection.md).

---

## 4. Auth and environments

### 4.1 Variables (PC-8)

- Each client option that supplies a credential (`IClientOptionModel.securitySchemeName` set) gives one variable,
  named by the option's name camelCased (`api_key` → `apiKey`, `username` → `username`). Two options that camelCase
  alike keep the scheme's name as a suffix (`apiKeyAdmin`), in option order.
- The converter's placeholders (`{{apiKey}}`, `{{bearerToken}}`, `{{basicAuthUsername}}`, `{{basicAuthPassword}}`,
  observed §1.3) are rewritten to those names wherever the converter wrote them in a request's `auth`.
- A scheme no client option supplies keeps the converter's placeholder and raises one `Postman/AuthVariableUnbound`
  Note, so the user sees which variable has no SDK counterpart.

### 4.2 Where auth sits (PC-9)

| Case | Collection | Request |
|---|---|---|
| The client's first credential scheme (client option order; the root `security` when no option binds one) | `auth` of that scheme's kind: `bearer`, `basic`, `apikey` (key, `in`), `oauth2` (the `tokenUrl` and scopes, the token as a variable) | no `auth`, so it inherits |
| A method whose first security alternative is another scheme | — | that scheme's `auth` |
| A method whose security is an empty alternative (`security: []`) | — | `auth: { type: 'noauth' }` |
| `digest` | `auth: { type: 'digest' }` with the two variables | — |

The mapping reads `ISecuritySchemeModel.kind`, `apiKeyName`, `apiKeyLocation` and `authKeyword` (a custom
`Authorization` keyword becomes an `apikey` header auth whose value is `<keyword> {{var}}`, since Postman's `bearer`
writes only `Bearer`, UNCONFIRMED register R-6).

### 4.3 Environment files (PC-10)

- One file per `client.environments` entry, in model order, named by the environment's name; with none, one file
  named `default` from the spec's first server URL.
- Values: `baseUrl` (the environment's URL, which is configuration, not a secret), each server variable the converter
  made a collection variable, then each auth variable of §4.1 with `value: ""`, `type: "secret"`, `enabled: true`.
- Shape: `{ id, name, values: [{ key, value, type, enabled }], _postman_variable_scope: "environment" }` — the
  fields Postman's create endpoint documents, plus the scope marker of Postman's export format (UNCONFIRMED R-3:
  that import accepts a file without `_postman_exported_at`). `id` is a UUID v5 of the environment name.
- **No secret is written.** No service of the package reads the process environment; only push reads one variable,
  the API key, and never writes it. A spec example that holds a credential-shaped string is the spec's own published
  content and is copied as the converter writes it.
- **Amended 2026-12-17 (task 1407 review, controller ruling):** an environment's `id` is the UUID v5 of
  `<info.name>/<environment name>` (1406's derivation, kind `environment`), not of the name alone: Postman's
  environments are workspace-wide, so every API's `production` would otherwise share one ID and an import would offer
  to replace another API's environment. An environment URL's F10 `{var}` templates are written as Postman's `{{var}}`,
  whether or not a variable of that name exists (an unset one shows as unresolved in Postman).

---

## 5. Push

### 5.1 Steps (PC-11, PC-13, PC-20)

Push uploads **the file `generate` wrote** (D160); it never loads the spec, the config or the converter.

1. **Usage**, before anything is read. The collection UID is `--collection`, else `POSTMAN_COLLECTION_UID`; neither,
   without `--create`, is a usage error (`stainlex.postmanCollection`, exit 2). `--create` without `--workspace <id>`
   is a usage error (`stainlex.postmanWorkspace`, exit 2). The key is `--api-key-env` (default `POSTMAN_API_KEY`);
   unset or empty is `Postman/ApiKeyMissing` (exit 2). All before any request.
2. **The file.** Under `--out` (default `postman/`), exactly one `*.postman_collection.json`. None is
   `Postman/CollectionFileMissing` (exit 2): "No collection file in postman/: run `stainlex postman generate` first."
   More than one is a usage error naming them (`stainlex.postmanCollectionFile`, exit 2; PC-20). The file is parsed
   and validated against the vendored v2.1 schema; a parse error or a schema error is `Postman/CollectionFileInvalid`
   (exit 1), naming the first error's JSON pointer, never its value. A file over 100 MB is refused here too.
3. **Remote.** `GET {apiUrl}/collections/{uid}`; narrow the body to the fields the merge reads
   (`IPostmanRemoteCollection`, an Ajv `JSONSchemaType`, extra fields kept as they are).
4. **Merge** (§6). Under `--dry-run`, print the change report and stop: one GET, no PUT.
5. `PUT {apiUrl}/collections/{uid}` with `{ collection }`; print the report.

**Creating (`--create`, D159).** When there is no UID, or the GET finds no collection, and `--create` is given:
`POST {apiUrl}/collections?workspace={id}` with the file's collection, every `id` and `_postman_id` removed so Postman
assigns its own (R-8), then print the new UID (`collection.uid` of the answer, `collection.id` when absent) on stdout
and as `created.uid` in `--format json`, with the line "Set POSTMAN_COLLECTION_UID to <uid> for the next push."
Without `--create`, a missing collection stays `Postman/CollectionNotFound` (exit 1), whose fix names both ways:
import the file once in Postman, or rerun with `--create --workspace <id>`. Under `--dry-run`, `--create` prints
"would create in workspace <id>" and sends nothing after the GET. The endpoint: `POST /collections` with the
`workspace` query parameter; without it Postman uses "the oldest personal Internal workspace you own", which is why
stainlex requires the flag ([create a collection](https://learning.postman.com/api-docs/api-reference/collections/create-collection),
retrieved 2026-12-17).

`apiUrl` defaults to `https://api.postman.com`, the default server of the collection endpoints' pages; EU teams pass
`--api-url https://api.eu.postman.com` (names page §1). Older Postman guides use `https://api.getpostman.com`; whether it
still answers the same is UNCONFIRMED (R-1).

### 5.2 The client

- Headers: `x-api-key`, `accept: application/json`, `content-type: application/json`, a fixed `user-agent`
  (`stainlex-postman`, no version, no machine data).
- Every exchange goes through `IHttpRequester`, whose redirects stay on the request's own host, so the key never
  reaches another host; `allowedHosts` is empty.
- The key is never logged, written, put in a message or an exception, and never in `--format json`. A response body
  is never echoed; an error names the route, the status and Postman's error `name` when it has one.

### 5.3 Errors and exit codes

| Answer | Exception (code) | Exit |
|---|---|---|
| no key | `PostmanApiKeyMissingException` (`Postman/ApiKeyMissing`) | 2 |
| no UID and no `--create`; `--create` with no `--workspace`; several collection files | commander usage errors (`stainlex.postmanCollection`, `stainlex.postmanWorkspace`, `stainlex.postmanCollectionFile`) | 2 |
| no collection file under `--out` | `PostmanCollectionFileMissingException` (`Postman/CollectionFileMissing`): run `generate` first | 2 |
| the file is not JSON, or fails the v2.1 schema | `PostmanCollectionFileInvalidException` (`Postman/CollectionFileInvalid`) | 1 |
| 401, 403 | `PostmanAccessDeniedException` (`Postman/AccessDenied`): the key is wrong, revoked, or lacks Editor access to the collection | 1 |
| 404, or 400 whose error `name` or `title` says not found, without `--create` (PC-11) | `PostmanCollectionNotFoundException` (`Postman/CollectionNotFound`), with both fixes | 1 |
| 429 after the retries, or `serviceLimitExhausted`, or `RateLimit-Remaining-Month: 0` | `PostmanRateLimitedException` (`Postman/RateLimited`), naming the wait or the monthly quota | 1 |
| any other status, a refused connection, a timeout, a body that is not the expected shape | `PostmanRequestFailedException` (`Postman/RequestFailed`) | 1 |
| `generate`: converter `result: false` | `PostmanConversionFailedException` (`Postman/ConversionFailed`) | 1 |
| `generate`: the converter is not set up | `PostmanConverterMissingException` (`Postman/ConverterMissing`): run `stainlex postman setup` | 2 |
| `setup`: npm fails, an integrity differs, or the installed version is not the pin | `PostmanConverterSetupFailedException` (`Postman/ConverterSetupFailed`) | 1 |
| anything else | internal fault | 3 |

Each is a `DomainException` in `packages/postman/src/exceptions/`, one per file, following `Monitor/Runscope*`
(code conventions §4). The `Postman/*` codes join F4's catalogue (generated).

### 5.4 Rate limits and size (PC-14)

- A 429 is retried after `Retry-After` (else `X-RateLimit-RetryAfter`, else 60 s) when that wait is at most 60 s, at
  most twice per request, through `ITimer`; a longer wait, a third 429, `serviceLimitExhausted` or a monthly quota
  at 0 fails at once. A push makes two requests (three with `--create` after a not-found GET), far under 300 a
  minute.
- The PUT is synchronous with a 300 s timeout (`postmanApiTimeoutMs` for the GET: 30 s). A collection over Postman's
  100 MB is refused before sending, as `Postman/RequestFailed` with the size.

### 5.5 Forks

A client who forked the collection sees the change through Postman's **Pull changes**, or gets it automatically when
the fork was made with "Pull changes from the source collection automatically" and holds only HTTP requests (§1.4).
Keeping remote item IDs (§6) is what lets that diff show changed requests rather than every request deleted and
re-added. Whether a change made through the API reaches forks exactly as one made in the app is UNCONFIRMED (R-2):
task 1416 checks it on a real workspace, with a fork, before F49 is `built`.

---

## 6. The merge rule (PC-12)

Push reads the remote collection and builds the PUT body from both sides. "Generated" below means what the file
`generate` wrote holds (D160); its requests are the ones stainlex owns.

| Part | Owner | On push |
|---|---|---|
| `info.name`, `info.schema` | stainlex | generated values |
| `info.description` | team | remote value kept; the generated one only when the remote has none |
| `info._postman_id`, item and response `id`s | Postman | the remote ID of every matched element; a new element gets its generated ID (R-4) |
| collection `auth` | stainlex | generated (§4.2) |
| collection `event` (pre-request and test scripts) | team | remote kept |
| collection `variable` | shared | `baseUrl` and the server variables generated; every other remote variable kept |
| folders | stainlex | rebuilt from the SDK; a remote folder is matched by name path to reuse its ID |
| a matched folder's `event` (scripts) and `description` (dated 2026-12-18, ruling R18) | team | remote kept; the generated description only when the remote folder has none; a change to either is no change |
| a request in the file | stainlex, except below | URL, method, headers, body, `auth`, name, description generated |
| that request's `event` (its scripts) | team | remote kept |
| its saved responses | shared | generated responses replaced by name; a remote response with a name the converter did not write is kept |
| a remote request matching no generated one | team | kept, at its old place in the folder tree (a folder kept only for it), one `Postman/RequestKept` Warning; removed with `--prune` |

- **Matching** a remote request uses the key of design §3.4, built from the remote request's `method` and `url.path`,
  never its name, so a request renamed by hand still matches and gets its generated name back.
- **The change report** lists requests added, changed (any generated field differs), removed (`--prune` only), kept,
  and unchanged as a count; `--format json` prints them under those keys (names page §3).
- **No change** sends no PUT and exits 0 ("already up to date").

---

## 7. CI

`docs/cli/guides/postman.md` documents a job in the repository that releases the SDK (where the spec and
`stainless.yml` live), run when a release is published. It runs `setup` (cached), `generate`, then `push`, which
uploads the file `generate` just wrote (D160). Actions are pinned by commit SHA in the real page, as the repo's
own workflows are; `<sha>` and `<version>` stand for the values current when the guide is written:

```yaml
on:
  release:
    types: [published]
jobs:
  postman:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@<sha>
      - uses: actions/setup-node@<sha>
        with:
          node-version: 24
      - uses: actions/cache@<sha>
        with:
          path: ~/.cache/stainlex/postman-converter
          key: postman-converter-<version>
      - run: npx --yes @stainlex/cli@<version> postman setup
      - run: npx --yes @stainlex/cli@<version> postman generate
      - run: npx --yes @stainlex/cli@<version> postman push
        env:
          POSTMAN_API_KEY: ${{ secrets.POSTMAN_API_KEY }}
          POSTMAN_COLLECTION_UID: ${{ vars.POSTMAN_COLLECTION_UID }}
```

`setup` makes no request when the cache restored a matching install. The guide also covers the first time (either
import the generated file in Postman and copy its UID into the variable, or run `push --create --workspace <id>` once
and store the UID it prints), `--dry-run` on pull requests, `--prune`, EU teams
(`--api-url https://api.eu.postman.com`), a registry mirror (`NPM_CONFIG_REGISTRY` for `setup`), and committing the
generated files so reviewers see the collection change beside the spec change; push then uploads the committed file.

---

## 8. Tests (P8: no network in a spec)

| What | How | Task |
|---|---|---|
| Converter cache | `pnpm seed:postman` installs the pinned closure into `.cache/postman-converter/` once (the only networked step, like `pnpm seed:deno`); specs that convert call `requireSeeded` and fail naming the command; CI caches the directory by the lock's hash | 1419 |
| Setup | `PostmanConverterSetupService` specs over a fake process runner and a temporary cache: the marker written last, a failed `npm ci` leaves no trusted cache, a matching marker runs nothing, `NPM_CONFIG_REGISTRY` passed through, a wrong installed version refused | 1418 |
| Goldens | `postman generate` on `test/fixtures/openapi/petstore-swagger2` (`openapi3.yaml`), `test/fixtures/monitor/cards`, `test/fixtures/acme/m1`, and the conformance fixtures `auth`, `auth-oauth` and `pagination`; files under `test/fixtures/postman/<fixture>/expected/` | 1409 |
| Determinism | each golden generated twice in two processes, byte-equal; the fixtures join `tools/compare-determinism.mjs` | 1409 |
| Import validity | every golden validated against the vendored Postman collection v2.1 schema (draft-04, Ajv with `ajv-draft-04`), Apache-2.0, kept at `packages/postman/schemas/postman-collection-v2.1.json` with its licence note | 1402, 1409 |
| Mapping edges | method index and match specs: no resource, same path different verbs, `{id}` against `:id`, `-` and `.` in names, an operation's own servers, aliases, `document: false`, a skip on every target and on one target, a WebSocket method | 1404, 1405 |
| Converter pin | `it('pins openapi-to-postmanv2 to exactly 6.4.6')` reads `packages/postman/converter/package.json` and the lock's integrity; `it('seeds the faker it requires')` fails when the deep import moves | 1403 |
| No secret | `it('writes every auth variable empty and secret')`; a scan of every golden for the fixtures' test credentials | 1407 |
| Push | push reads files under a temporary `--out` (missing, several, invalid JSON, a schema error); a fake Postman API (`fake-postman-api.spec-support.ts`): a loopback server through `LoopbackOnlyHttpRequester` that stores collections, answers GET, PUT and `POST ?workspace=` as §1.4 documents, and can answer 400 not found, 401, 403, 429 with `Retry-After`, `serviceLimitExhausted`, 500 and a slow PUT; `FakeTimer` for the waits | 1410, 1413 |
| The merge | unit specs on recorded remote collections: IDs kept, description and scripts kept, `--prune`, a renamed request matched | 1411 |
| CLI | `cli-program.postman.spec.ts`: flags, exit codes, `--dry-run`, JSON documents | 1408, 1412 |
| End to end | `test/e2e/f49-postman.e2e.spec.ts`: the built CLI (seeded converter cache) generates petstore, creates it with `--create --workspace`, then pushes twice; the second push sends no PUT. The release tarball e2e checks `generate` without setup exits 2 with `Postman/ConverterMissing`, offline | 1413, 1417 |

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| A converter upgrade changes output or moves the faker | Exact pin; goldens; the deep-import spec. An upgrade is its own task that regenerates goldens and reviews the diff |
| The converter's dependencies carry a CVE (`lodash`, `@faker-js/faker` 5.5.3 is deprecated) | The pinned lock is in the repo, so `pnpm audit`-style review and Dependabot can read it; a fix is a new lock (an `overrides` entry in the converter's `package.json`), released with stainlex |
| `setup` cannot reach the registry (a proxy, an air-gapped CI) | `NPM_CONFIG_REGISTRY` names a mirror, and npm's own proxy settings apply; the cache directory can be restored from a CI cache or copied, since it is keyed by the lock's hash only |
| npm is missing or too old for lockfile v3 | `STAINLEX_TOOLCHAIN_NPM` resolves the npm bundled beside Node 24; a missing one is `Toolchain/NotFound` as for every toolchain |
| A team hand-edits the generated file and pushes a broken one | push validates it against the v2.1 schema before any request (D160) |
| Postman changes the API's error shapes | Errors are mapped by status first, the `name` only refines; R-1 to R-5 are checked in task 1416 |
| A large spec converts slowly | Measured in task 1400 on the largest fixture; the converter's `optimizeConversion` is a v1 option only |
| Hand edits lost on push | §6, its specs, and `--dry-run` documented for the first push |
| A Basic scheme with a custom keyword and base64 on (dated 2026-12-17, task 1407) | Postman's `basic` always writes `Basic`, so the collection sends `Basic` and one `Postman/AuthKeywordUnsupported` Note says so; with `disable_base64` the credentials go as an `apikey` `Authorization` header `<keyword> {{username}}:{{password}}`, as for a bearer keyword |
| A security alternative of several schemes (AND) (dated 2026-12-17, task 1407) | Postman holds one auth per request: only the first scheme of the first alternative is written, as the converter does; the others are set in Postman by hand |
| Collection-level containment is one way (dated 2026-12-18, final review) | A collection auth or generated variable the config drops stays on the remote collection until another change makes push `PUT`; push compares what the body sets, so a field the body no longer sets is not a change by itself |
| Folder auth and variables are not in the outline (dated 2026-12-18, final review) | The collection-change test compares each folder's ID and name only, so a folder-level auth or variable change made by hand or by a newer stainlex is neither detected nor overwritten |
| Userinfo in an environment URL (dated 2026-12-17, task 1407) | `baseUrl` is configuration and is copied as written, so a `user:pass@` in a `stainless.yml` environment URL lands in the environment file; credentials belong in client options, which are written empty and secret |

---

## 10. UNCONFIRMED register

| # | Claim | Checked by | Outcome |
|---|---|---|---|
| R-1 | The older host `api.getpostman.com` answers as `api.postman.com` does. Dated 2026-12-18 (task 1416, real API): `GET` answers a collection in Postman's normalised form, not as sent: descriptions as strings, `request.name` and empty lists, bodies and `disabled: false` dropped, `type: "string"` on auth entries, `url.raw`, null example bodies and response times, an `id` on each path variable, `schema.getpostman.com`. The change test normalises both sides the same way (§6), and the fake API answers `GET` in that form | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Not checked; stays UNCONFIRMED. |
| R-2 | An update made with `PUT` is offered to forks through **Pull changes** like an app edit | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Confirmed (Pull changes offered, pull worked). |
| R-3 | An environment file without `_postman_exported_at` and `_postman_exported_using` imports | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Not checked; stays UNCONFIRMED. |
| R-4 | `PUT` accepts a client-chosen UUID for a new item (the docs mark item `id` required and also say omitted IDs are recreated) | 1416; fallback: send a new item without `id` | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Not checked; stays UNCONFIRMED. |
| R-5 | A missing collection answers 400 "Collection Not Found" (GET's page) or 404 (PUT's page) | 1416; both are mapped | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Not checked; stays UNCONFIRMED. |
| R-6 | Postman's `bearer` auth cannot carry a custom keyword | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Not checked; stays UNCONFIRMED. |
| R-7 | The `collectionId` path parameter takes the UID form (`<owner>-<id>`) as well as the ID | 1416; the docs name it "collection's ID" | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Confirmed (every GET and PUT used the `<owner>-<id>` UID). |
| R-8 | `POST /collections` accepts a collection with every `id` removed and answers with its `uid` | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Confirmed (`--create` created the collection and printed its UID). |
| R-9 | Postman never returns a request or a URL as a plain string; the remote schema refuses one (dated 2026-12-18) | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Confirmed (no real `GET` was refused by the remote schema). |
| R-10 | `PUT` accepts a kept remote request or folder sent back as it was read, without its `uid`s (dated 2026-12-18). Dated 2026-12-18 (task 1416): a push after `--create` must read Postman's normalised copy as unchanged; the recorded `GET` is the merge spec's `petstore.remote-real` fixture | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Confirmed (kept items without `uid`s accepted; unchanged pushes made no `PUT`). |
| R-11 | `GET` returns `info.schema` as sent (dated 2026-12-18; push leaves `info.schema` out of its collection-change comparison, so the older `getpostman.com` form reads as no change) | 1416 | **Answered on [f49-postman-proof-v1](f49-postman-proof-v1.md) (2026-12-18):** Refuted (`info.schema` came back in the `schema.getpostman.com` form). |
