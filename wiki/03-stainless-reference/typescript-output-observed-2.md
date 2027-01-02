---
title: TypeScript output observed in public Stainless SDKs (continued)
sources:
  - https://www.npmjs.com/package/@anthropic-ai/sdk/v/0.85.0
---

# TypeScript output observed (continued)

This page continues [TypeScript output observed](typescript-output-observed.md), which reached its page
budget. Its conventions apply: behaviour is paraphrased, nothing beyond identifiers is copied, and plans cite
a row as "AN-M2c row *n*". AN is `@anthropic-ai/sdk` 0.85.0.

## The root exports (2026-11-07, M2c task 118)

Read in the installed AN package's `src/` (lane-d `node_modules`), with no network.

| Row | Observed behaviour | Location |
|---|---|---|
| AN-M2c 11 | **Observed: the client namespace.** After `class Anthropic`, one assignment per top-level resource, in the class's property order, sets the resource class as a static of the client (`Anthropic.Messages = Messages`). Then `export declare namespace Anthropic` holds, in order: `RequestOptions` as an alias of the request-options module's type; `ApiKeySetter`; for each page class an `export import` of the class from the pagination namespace, followed by its params and response types; one `export { … }` block per resource, listing its class and every type its file exports, from names `client.ts` imports one by one from each resource file; and last the shared types, each as `export type X = API.X`. Each resource block follows that resource's own `declare namespace` order, which is not always the `resources/index.ts` order (Models: the page alias `ModelInfosPage` comes before the params there, after them in the index). Stainlex lists the index's order (task 118 pin), writes every entry as an alias through `API` or `Pagination` (AN's form for shared types and page classes) so no resource name can clash with a binding of the client file: a class as `export import`, and every type-only name as `export type`, generic ones keeping their parameters (ruling OD-56), so the namespace also compiles under `isolatedModules`; and also lists the `$client` methods' types the index re-exports, a placement AN has no example of (UNCONFIRMED). Stainlex declares no `ApiKeySetter` type, so it names none | AN `src/client.ts:1072-1082` (class, assignments), `:1084-1321` (namespace: `RequestOptions` `:1085`, `ApiKeySetter` `:1087`, pages `:1089-1096`, shared `:1309-1320`); `src/resources/models.ts:256-269`; `src/resources/index.ts:194-206` |
| AN-M2c 12 | **Observed: `Logger` and `LogLevel`.** `client.ts` re-exports both types from the log utilities, so `<pkg>/client` offers them. AN's `index.ts` re-exports only `BaseAnthropic`, `Anthropic`, `type ClientOptions`, `HUMAN_PROMPT` and `AI_PROMPT` from `./client`, so the root does **not** offer them. Stainlex matches: its client file re-exports both, and its `index.ts` does not (ruling OD-56, which withdrew M2c task 118 amendment 4) | AN `src/client.ts:8`, `src/index.ts:7` |
| AN-M2c 13 | **Observed: the root modules that only re-export.** `api-promise.ts`, `error.ts`, `pagination.ts`, `resource.ts`, `streaming.ts` and `uploads.ts` are each a deprecated `export *` of the same-named `core/` module, the deprecation pointing at `./core/<name>`. `resources.ts` is an `export *` of `./resources/index`, with no deprecation. `version.ts` declares `VERSION`. Stainlex writes all seven re-export modules (the `@deprecated` tag as a block comment rather than AN's one-line form), and `pagination.ts` as the page classes when the SDK has a pagination scheme (ruling T43-b). With `client`, `index` and `version` already written, all ten AN root modules (AN-M2c 6) now resolve | AN `src/api-promise.ts`, `error.ts`, `pagination.ts`, `resource.ts`, `resources.ts`, `streaming.ts`, `uploads.ts`, `version.ts` |

## Runtime files and the client statics (2026-11-10, M3 task 223b)

Read in the installed AN package's `src/` (lane-d `node_modules`), with no network, while triaging the
surface diff's runtime rows. Paraphrased.

| Row | Observed behaviour | Location |
|---|---|---|
| AN-M3 1 | **Observed: `toFile` is a client static.** After the error-class statics, the base client assigns the uploads module's `toFile` as a static, so `Anthropic.toFile` and `BaseAnthropic.toFile` both reach it | AN `src/client.ts:1066` |
| AN-M3 2 | **Observed: `internal/utils.ts`** is a barrel that `export *`s seven modules of `internal/utils/`: values, base64, env, log, uuid, sleep and query. In AN only hand-written `src/lib/` code imports it | AN `src/internal/utils.ts`; importer `src/lib/transform-json-schema.ts` |
| AN-M3 3 | **Observed: `internal/utils/bytes.ts`** exports `concatBytes` (joins byte arrays in order) and `encodeUTF8` / `decodeUTF8`, each lazily making one shared encoder or decoder. The line decoder and `core/streaming.ts` use them | AN `src/internal/utils/bytes.ts`; importers `src/internal/decoders/line.ts:1`, `src/core/streaming.ts:8` |
| AN-M3 4 | **Observed: `internal/utils/path.ts`** exports `encodeURIPath` (percent-encodes everything outside RFC 3986's path characters), `createPathTagFunction(encoder)` and the tag `path` built from it. The tag encodes values before a `?` or `#` with the encoder and after it as URI components; it throws the SDK's base error, listing each reason and underlining it in the built path, for a `null`, `undefined` or `toString`-less object value and for a whole `.` or `..` segment (plain or `%2e`). Every AN resource file builds its paths with it; AN's `tests/path.test.ts` pins the messages | AN `src/internal/utils/path.ts`; `src/resources/models.ts:9` and the other resource files; `tests/path.test.ts` at tag `sdk-v0.85.0` |
| AN-M3 5 | **Observed: `internal/stream-utils.ts`** holds a second copy of `ReadableStreamToAsyncIterable`, the function `internal/shims.ts` also exports. Nothing in AN's `src/` imports it | AN `src/internal/stream-utils.ts`, `src/internal/shims.ts:64` |
| AN-M3 6 | **Observed: `internal/shim-types.ts`** is type-only: it exports a `ReadableStream` type that is the global one when the type library declares it, else node's `stream/web` one, built with `any` and `@ts-ignore`. `core/streaming.ts` and `internal/shims.ts` import it | AN `src/internal/shim-types.ts`; importers `src/core/streaming.ts:2`, `src/internal/shims.ts:11` |
| AN-M3 7 | **Observed: `resources/top-level.ts`** is empty apart from its header and `export {}`. Whether Stainless writes it for every SDK or only for some config is UNCONFIRMED: this is one data point | AN `src/resources/top-level.ts` |
| AN-M3 8 | **Observed: upload types.** `Uploadable` is `File`, `Response`, a Node read stream or a `BunFile`, a local interface (a `Blob` with an optional `name`), so no Bun type library is needed. `toFile`'s options are `FilePropertyBag`, a copy of the DOM type declared in `internal/builtin-types.ts` | AN `src/internal/uploads.ts:10-12, 37`; `src/internal/builtin-types.ts:85-93`; `src/internal/to-file.ts:86` |
| AN-M3 9 | **Observed: inline shapes.** `buildRequest` resolves to an inline `{ req, url, timeout }`, `prepareRequest` takes an inline `{ url, options }`, `APIPromise`'s constructor takes its parser as an inline function type, and `withResponse` resolves to an inline `{ data, response, request_id }`. `RequestOptions` starts with an optional `method` | AN `src/client.ts:566, 928-931`; `src/core/api-promise.ts:21-28, 70`; `src/internal/request-options.ts` |

Stainlex's runtime re-implements rows 1 to 6 and 8 to 9 typed, with no `any` and no `@ts-ignore`, so its
`shim-types.ts` names the global `ReadableStream` only, and its `stream-utils.ts` holds the function that
`shims.ts` re-exports instead of a second copy. Resource files keep `encodeURIComponent` for path
parameters: switching them to `path` would change request bytes, so it is owned by F21 (phase 2), ruling
OM-12. Following row 7, the writer now always writes `resources/top-level.ts`, as an empty module
(`export {};`) when no client method has types of its own; that it always does so is UNCONFIRMED.

## Runtime internals the baselines' tests pin (2026-12-05, M7 task 636)

Read in the installed AN 0.85.0 `src/` and in hypeman-ts `22f83f9d` (`test/reference/.cache`), with no
network, while classifying parity rows H1 (hypeman) and A3 (anthropic). Both pins carry every row, so these
were a divergence of stainlex's runtime from its own cited edition, not a version difference. Paraphrased.

| Row | Observed behaviour | Location (AN 0.85.0; hypeman has the same) |
|---|---|---|
| AN-M7 1 | `toBase64` takes text, bytes, `null` or `undefined` (the last two give `''`); `fromBase64` decodes to bytes | `internal/utils/base64.ts:6`, `:24` |
| AN-M7 2 | `findDoubleNewlineIndex` gives the index after the first `\n\n`, `\r\r` or `\r\n\r\n`, else -1. The line decoder holds a line ended by `\r` until a later `\r` or `\n` arrives | `internal/decoders/line.ts:106`, `:20-75` |
| AN-M7 3 | `ReadableStreamFrom` streams an iterable or async iterable; the client sends an async iterable, or an iterator with its own `next`, through it, with no body headers | `internal/shims.ts:38`; `client.ts:1028-1034` |
| AN-M7 4 | `ResponseLike` is `{ url, blob() }`. `toFile` checks `File` first, reads a string as contents, and for anything else says `Unexpected data type: <type>; constructor: <name>; props: [...]` | `internal/to-file.ts:57`, `:83-160` (`:146`) |
| AN-M7 5 | `createForm(body, fetch)` and `multipartFormRequestOptions(opts, fetch)` take the client or a `fetch`; a missing `File` says `` `File` is not defined as a global, which is required for file uploads. `` | `internal/uploads.ts:83-126`, `:14-25` |
| AN-M7 6 | `stringifyQuery(query)` takes one argument | `internal/utils/query.ts:8` |
| AN-M7 7 | A bad log level warns `<source> was set to "<value>", expected one of [...]`; a parsed body logs the debug line `[<id>] response parsed` | `internal/utils/log.ts:36`; `internal/parse.ts:63-72` |
| AN-M7 8 | The SSE decoder dispatches an event that has data **or** a non-empty `event:` line, so `event: ping` with no data is dispatched with empty data | `core/streaming.ts:304` |

Stainlex follows each row in its own idiom (task 636). Where it keeps its own behaviour: the parsed-body
debug line prints neither the body nor the URL, a data-less event still reaches no `Stream` handler, and
the `File` message adds an upgrade hint only on Node.js older than 20. **Not followed:** hypeman also vendors
neoqs as `internal/qs` (`src/internal/qs/README.md`), which AN does not; M2-Q38 chose not to vendor it, and
what makes Stainless vendor it is UNCONFIRMED (hypeman has deepObject query parameters, AN and believe have
only primitive ones).

**Note, 2026-12-05 (M7 parity round 2).** qs is now followed for an SDK with a non-primitive query parameter, on
the trigger above (still UNCONFIRMED): hypeman-ts `22f83f9d` `src/internal/qs/` and `src/internal/utils/query.ts`
(`qs.stringify(query, { arrayFormat: 'comma' })`); believe-typescript `e335bef3` `src/internal/utils/query.ts` (a
primitive-only encoder, no qs). See [F19, 2026-12-05](../02-spec/f19-serialisation-and-presence.md).

## Public surface the hypeman baseline pins (2026-12-05, M7 task 639)

Read from the hash-checked reference cache, no network, while working hypeman-ts check 2 (rows H4 and H5).
"H" is hypeman-ts `22f83f9d`; AN is anthropic-sdk-typescript 0.85.0 `43686025`; G is grid-js-sdk `f876a478`; I is
isaacus-typescript `3c85fd30`; B is believe-typescript (`253f2634` before, `e335bef3` after its "enable tree
shaking" commit); K, C and F are keycard-ts `85b7fd2e`, chunkify-typescript `79c40f39` and finch-api-node
`12469f56`; CF is cloudflare-typescript `6dbe1fc4`. Paraphrased.

| Row | Observed behaviour | Location |
|---|---|---|
| H-M7 1 | The client's hooks name their parameters `buildRequest(inputOptions, { retryCount = 0 })`, `prepareOptions(options)`, `prepareRequest(request, { url, options })` and `validateHeaders({ values, nulls })`, in H and AN alike | H `src/client.ts:295,351,359,673`; AN `src/client.ts:453,558,566,928` |
| H-M7 2 | A positional path argument is the wire name camelCased with its initialisms upper-cased, a camelCase wire name included: `{snapshotId}` is `snapshotID`, `{volumeId}` is `volumeID` | H `src/resources/snapshots.ts:35,52`, `src/resources/instances/volumes.ts:22,42` |
| H-M7 3 | `static toFile = Uploads.toFile;` carries no type annotation. Reading the source, that types the static as the function; the published declarations (the M2 parity check's reference) say `typeof toFile`, as stainlex's annotated static does. The two are the same type, so it is a difference of the surface readers, not of the API; stainlex keeps its annotation, which the M2 check pins (task 639). Since 2027-01-02 the reader reads both alike | H `src/client.ts:805` |
| H-M7 4 | A raw `application/gzip` request body (`type: string`) is typed `string \| ArrayBuffer \| ArrayBufferView \| Blob \| DataView` (the `BlobPart` union), not `Uploadable`, and is sent as is; the method's own example passes `fs.createReadStream(...)`, which that type does not accept | H `src/resources/volumes.ts:61-79`, `src/internal/uploads.ts:6` |
| H-M7 5 | A `text/event-stream` success response with no `streaming` block is still a stream: `APIPromise<Stream<BuildEvent>>`, `Accept: text/event-stream`, `stream: true`, and the query argument `\| undefined = {}` (no `\| null`). An event schema of `type: string` is declared as `InstanceLogsResponse = string`. Hypeman-go streams the same two methods | H `src/resources/builds.ts:50-61`, `src/resources/instances/instances.ts:128-139,790`; hypeman-go `build.go:89`, `instance.go:135` |
| H-M7 6 | An inline object held as a map's values in a params type is declared in the params namespace under the property's name, with its own nested objects under it: `credentials?: { [key: string]: InstanceCreateParams.Credentials }`, then `Credentials.Inject`, `Inject.As`, `Credentials.Source` | H `src/resources/instances/instances.ts:822,915-960` |
| H-M7 7 | A model named like a resource class keeps its name. In the resource's own file the class and the interface share it (`class Resources` and `interface Resources`, declaration merging), and the namespace re-exports the type. A model named like a sub-resource class of its resource (`SnapshotSchedule` beside `instances.snapshot_schedule`) keeps the name in the parent's namespace; the sub-resource class is then neither assigned (`Instances.X = X`) nor exported there, and its file reaches the model as `InstancesAPI.SnapshotSchedule` | H `src/resources/resources.ts:7,281,316-330`; `src/resources/instances/instances.ts:7-8,23,670,1136-1195`; `src/resources/instances/snapshot-schedule.ts:4,36`; `src/resources/instances/index.ts` |
| H-M7 8 | A declared model used in both a request and a response is one type: `AutoStandbyPolicy` types `Instance.auto_standby` and `InstanceCreateParams.auto_standby` alike. No `…Param` type is declared in H, G, I, B, K, C or F; only CF declares pairs from one schema (`CORSHeaders`/`CORSHeadersParam`) | H `src/resources/instances/instances.ts:245,388,808`; CF `src/resources/zero-trust/access/applications/applications.ts:2574,2617` |
| H-M7 9 | With one security scheme, `authHeaders` returns its header inline and there is no per-scheme helper (H, I, B); with two or more, each scheme has a protected helper (AN, G, K, C, F) | H `src/client.ts:299-301`; I `src/client.ts:213-215`; B `src/client.ts:359-361@e335bef`; G `src/client.ts:355-373` |
| H-M7 10 | A config with one environment writes no `environment` option and no `environments` map; `#baseURLOverridden` compares with the one URL (H, I, G) | H `src/client.ts:287-289`; I `src/client.ts:202`; G `src/client.ts:343` |
| H-M7 11 | `getAPIList` and `requestAPIList` are written only beside pagination: H and I (no `pagination.ts`) have neither; AN, G, B, C and F have both | G `src/client.ts:652`; B `src/client.ts:623@e335bef` |
| H-M7 12 | `_options` is `private` in H, G, I, B (both pins), K, C and F; AN has it `protected`, and so does OA `cf810ed5` (H-M7 16), which this row first missed | G `src/client.ts:255`; I `src/client.ts:129`; OA `src/client.ts:395` |
| H-M7 13 | No `Base<Client>` class: the client class holds the request loop itself in H, I, G, K, C, F and B before tree shaking; `BaseBelieve` appears with tree shaking (`src/tree-shakable.ts`), and AN has `BaseAnthropic` with no `tree-shakable.ts`. What makes AN split is UNCONFIRMED | AN `src/client.ts:352,1072`; B `src/client.ts:247@253f263` |
| H-M7 14 | Errors carry no `requestID` and `APIPromise` resolves to `T`, not `WithRequestID<T>`, in H, I, G and B; AN has both, and so does OA `cf810ed5` (H-M7 16), which this row first missed; no spec of these declares a `request-id` header, so the trigger is UNCONFIRMED | AN `src/core/error.ts`; OA `src/core/error.ts:24,30` |

## The conflict rows against editions and dates (2026-12-05, M7 task 639, round 4b)

Read from the hash-checked caches, no network but `pnpm reference:fetch openai-node-7.0.0`. OA is openai-node 7.0.0
`cf810ed5` (its `client.ts`, `core/` and `internal/` only, as its pin includes). Generation dates are the pins'
`CHANGELOG.md` heads or the dates recorded in [reference SDKs v2](reference-sdks-v2.md) and
[typescript-output-observed](typescript-output-observed.md): I `3c85fd30` 2026-02-04, G `f876a478` 2026-02-05, AN
`43686025` 2026-04-07, H `22f83f9d` 2026-04-08, OA `cf810ed5` 2026-07-27, CF `6dbe1fc4` 2026-10-03. Paraphrased.

| Row | Observed behaviour | Location |
|---|---|---|
| H-M7 15 | The conflict rows (H-M7 8, 12, 13, 14) do not follow the config `edition`. Only three TS pins have a public config: H and G name `edition: 2025-10-10` with `typescript.2025-10-10`, and I names none (so `2025-10-08`). All three agree on all four rows across those two editions, and no top-level or TypeScript edition in [editions](editions.md) touches the client class, `_options`, `requestID` or the `…Param` types. AN's config is derived by stainlex and OA's and CF's are not public, so their editions are unknown | `test/fixtures/config/real/kernel-hypeman-9f6b1712/stainless.yml:6,28`; `lightsparkdev-grid-api-30fbd622/stainless.yml:6,24`; `isaacus-dev-openapi/stainless.yml` |
| H-M7 16 | OA, the newest TS pin that carries `client.ts` and `core/`, writes `export class OpenAI` with no base class and no `tree-shakable.ts`, `protected _options`, errors with a `requestID` read from `x-request-id`, and `APIPromise<T> extends Promise<WithRequestID<T>>`. The files carry the Stainless banner, but the `_options`, `requestID` and `WithRequestID` lines' authorship was not checked line by line (no git history offline; f11 already refused one human-patched line of this `client.ts`), so those three are UNCONFIRMED as generator output; AN agrees on all three | OA `src/client.ts:378,395`, `src/core/error.ts:24,30`, `src/core/api-promise.ts:17` |
| H-M7 17 | An SDK with no pagination ships neither `src/core/pagination.ts` nor `src/pagination.ts`, and its client has no `getAPIList` or `requestAPIList` (H-M7 11) | H and I `src/core/` (`api-promise.ts`, `error.ts`, `resource.ts`, `streaming.ts` in H, `uploads.ts`) |

Stainlex follows these, by controller ruling 3 of task 639 round 4b (newest pin for the latest edition, the older forms
recorded as measured version differences): no `Base<Client>` without `enable_treeshaking` (OA, H, I, G, K, C, F; B
splits only with tree shaking, AN is the older form); `protected _options` and `requestID` stay (OA, AN, UNCONFIRMED per H-M7 16; H, I, G and B
are the older form); the `…Param` pairs stay (CF, the newest pin with resource files; H, G, I, B, K, C and F are the
older form). The dates do not order these forms either (AN and H are a day apart), so whether Stainless decided them
per customer rather than per generator version is UNCONFIRMED; no pinned file says.

## Nullable components and the anthropic check 1 rows (2026-12-06, M7 parity round 5)

Read from the hash-checked caches with no network: AN is the installed `@anthropic-ai/sdk` 0.85.0 `src/` (tests
pinned at `43686025`), H is hypeman-ts `22f83f9d`, PY is anthropic-sdk-python `40155dac`, HG is hypeman-go
`8dd4897f`. Paraphrased.

| Row | Observed behaviour | Location |
|---|---|---|
| AN-M7 9 | A component that is itself nullable is declared without `null`, and each object property that `$ref`s it takes `null`. AN's only nullable component, `BetaIterationsUsage` (`anyOf` of an array and `type: null`), is `type BetaIterationsUsage = Array<…>`, and both uses read `iterations: BetaIterationsUsage \| null`. H's `GPUResourceStatus` (an object with `nullable: true`) is an `interface`, and its use reads `gpu?: GPUResourceStatus \| null`. PY and HG put the null at the use too (`Optional[BetaIterationsUsage]` over a non-optional alias; `api:"nullable"` on `GPU`). Every pin's nullable component is used only as object properties. Stainlex follows the rule in the shared model for exactly that case (parity round 5, its fix rounds 1 and 2). A nullable component with any other use (a method response, a request body, a union variant, an array item) keeps the form before round 5: the declaration carries the `null` and no use doubles it. That mixed-use form is kept because no pin shows one (UNCONFIRMED). The same holds for a declared model that also covers `deduplicate` entries, and for any use the spec walk cannot place by position (fix round 3) | AN `src/resources/beta/messages/messages.ts:1163,1572,3027`; H `src/resources/resources.ts:88,299@22f83f9d`, spec `hypeman-9f6b1712-openapi.yaml:1306-1309,1677`; PY `src/anthropic/types/beta/beta_iterations_usage.py:16`, `beta_usage.py:30`, `beta_message_delta_usage.py:22@40155dac`; HG `resource.go:357-358@8dd4897f` |
| AN-M7 10 | AN's `src/tools/memory/node.ts` carries no generated-file banner, so it is custom code (D103 item 2), beside `src/lib`, `src/helpers` and `src/_vendor`. Every other banner-less AN file is one of the runtime files stainlex already writes | AN `src/tools/memory/node.ts:1` |
| AN-M7 11 | AN's `tsconfig.json` compiles with `module: commonjs` and `moduleResolution: node`, as the TypeScript writer's own tsconfig does. Under it a subpath import of a package with a catch-all `typesVersions` (`@modelcontextprotocol/sdk` 1.24.2 maps `*` to `./dist/esm/*`) resolves through that map on a `node_modules` lookup; a `paths` mapping to the same directory does not apply it | AN `tsconfig.json:7-8@43686025`; `packages/targets/typescript/src/constants/sdk-compiler-options.constant.ts:17` |
| AN-M7 12 | Members that AN adds by hand inside banner-carrying generated files: `messages.stream` and `.parse`, `beta.messages.stream`, `.parse` and `.toolRunner` with the `BetaToolRunner` and `ToolError` re-exports, and `APIError#type` (typed by the shared `ErrorType`). The baseline's tests use them, so check 1 fails without them; stainlex writes none (M3 rules `hand-written-methods` and `error-type-field`, phase 2) | AN `src/resources/messages/messages.ts:124,154`; `src/resources/beta/messages/messages.ts:19-23,163,183,226-236,4118`; `src/core/error.ts:22-23` |

## An unconfigured event stream in `api.md` (2026-12-06, H5)

Read from the hash-checked reference cache, no network. H is hypeman-ts `22f83f9d`. Paraphrased.

| Row | Observed behaviour | Location |
|---|---|---|
| H-M7 18 | `api.md` lists the plain-`string` event type of an unconfigured event stream (H-M7 5) under its resource's Types, `InstanceLogsResponse`, after `InstanceListResponse`. The method line shows the event's own type, not `Stream<…>` and not the alias: `logs(id, { ...params }) -> string` and `events(id, { ...params }) -> BuildEvent`. The TypeScript writer follows both, and H-M7 5's source form, for such a method. How Stainless shows a *configured* always-streaming method in `api.md` stays UNCONFIRMED (no pin has one); stainlex keeps `Stream<Event>` there | H `api.md:48,58,197`; `src/resources/instances/instances.ts:128-139,790`; `src/resources/builds.ts:50-61`; config `test/fixtures/config/real/kernel-hypeman-9f6b1712/stainless.yml:98` (no `streaming` block) |

## A `DELETE` that returns nothing (2027-01-01, F46 T3)

Measured, not read: GitHub's Parity job switched H's skipped mock tests on in scratch copies and recorded what both SDKs
sent (81 requests). H is hypeman-ts `22f83f9d`.

| Row | Observed behaviour | Location |
|---|---|---|
| H-M7 19 | A method whose success response has no content sends `Accept: */*`, as the schemaless JSON `DELETE` of CF does (erratum 40-R2). All eight are `DELETE`s: instances, builds, volumes, devices, ingresses, snapshots, images and an instance's snapshot schedule. Go and Python pins do the same, on `DELETE`s too ([Go output observed](go-output-observed-v1.md), `H:volume.go:62-72@8dd4897`; lumaai `generations.py:216,228,237@6360134`). Another verb is UNCONFIRMED; stainlex writes the same there, in all three targets | H's requests, `skipped-tests-result.json` of `hypeman-ts-22f83f9d` |

## Related

- [TypeScript output observed](typescript-output-observed.md): AN-M2c rows 1 to 10 and every earlier row.
- [TypeScript target](targets/typescript.md): the target's keys and editions.
