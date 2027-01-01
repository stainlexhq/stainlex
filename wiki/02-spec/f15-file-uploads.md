---
id: F15
title: File uploads, multipart and binary responses
status: built
area: runtime
phase: 1
depends_on: [F6, F8, F12, F19]
stainless_keys: []
open_in_later_phase:
  - criterion: A file inside a declared model: no source, the refusal stays
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
  - criterion: Go NDJSON request bodies: Go sends multipart, which is UNCONFIRMED as intended
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F15 — File uploads, multipart and binary responses

**Area: runtime · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature covers file uploads in `multipart/form-data` requests, raw binary request bodies
such as `application/octet-stream`, and binary responses such as PDFs and audio. In each case the user
passes or receives a file in their language's native form, and the SDK handles encoding, filenames and
content types.

**Must do**
- **Detect file fields.**
  - A `multipart/form-data` request property with `format: binary` becomes a file parameter.
  - In OpenAPI 3.1, stainlex also treats `contentMediaType` on a string property as a file. This is a
    stainlex choice: Stainless's handling of 3.1 binary encodings is UNCONFIRMED.
  - An upload endpoint with an invalid body or file schema is `Method/InvalidBinaryUpload` (Error).
- **Binary request bodies.**
  - A non-JSON, non-multipart request body (e.g. `application/octet-stream`) becomes a single body
    parameter that accepts the native file types listed below.
  - An optional binary body is made required, with `Method/OptionalBinaryRequestBody` (Note).
- **Binary responses.**
  - A response whose content type is not JSON, and not a configured stream ([F14](f14-streaming-and-websockets.md)),
    returns a binary-response object. The object exposes the bytes, a stream and the headers, and has a
    helper to write to a file.
  - `text/*` responses need a `type: string` schema. Otherwise the SDK raises
    `Response/SchemaTypeNotValidForText` (Note).
  - Other unsupported response content types raise `Response/UnsupportedContentType` (Note).
- **Per-language media types.** `x-stainless-only` on a Media Type Object ([F8](f08-openapi-extensions.md))
  restricts that content type to the listed languages. When an operation offers both JSON and multipart,
  each language therefore gets exactly one request encoding.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Multipart encoding** follows RFC 7578.
   - Each file part carries a `filename` and a `Content-Type`.
   - Scalar fields are sent as text parts.
   - Nested values are sent as bracketed text parts, recursively: an object property as `key[name]`, an
     array entry as `key[]`, as the Anthropic SDK does (M2-Q19; `AN-M2b 2`). The fixed `key[]` form is the
     default for an unset `array_format` (contract 3).
   - The boundary is random per request, and no test asserts on it.
2. **Filename and type resolution.**
   - Use the explicit name and type the user gave.
   - Otherwise, derive them from the file path or file object.
   - Otherwise, fall back to the filename `unknown_file`, as the Anthropic SDK does (M2-Q19;
     `AN-M2b 1`). The SDK sets no media type of its own for that case, so the part's type is whatever the
     runtime's form encoder gives an untyped file (UNCONFIRMED).
3. **Arrays in multipart** are encoded according to `multipart_settings.array_format`, which TypeScript
   honours when it is set (M2-Q21; the Anthropic SDK fixes `brackets` and has no setting, `AN-M2b 2`):
   - `comma`: one part `tags=a,b`
   - `repeat`: one part per element, `tags`
   - `indices`: `tags[0]`, `tags[1]`
   - `brackets`: `tags[]`
4. **When `array_format` is unset**, each language keeps its Stainless default, so that existing SDKs do
   not change on the wire (P2). This is one of the contract's documented per-language exceptions:

| Language | Default `multipart_settings.array_format` |
|---|---|
| TypeScript, Python | `brackets` |
| Ruby, PHP | `repeat` |
| Go (v1 generator) | `indices`, dot-separated |
| Java, Kotlin, C#, Go (v2 generator) | inherits `query_settings.array_format` ([F19](f19-serialisation-and-presence.md)) |

   When it *is* set, every target encodes identically. A `null` value in a form is an error, not an
   empty part (the Anthropic SDK throws a `TypeError`, `AN-M2b 2`).
5. **Retries.**
   - A multipart upload is buffered into the form before the first attempt, so an upload built from
     bytes, a file path or a stream (an async iterable or a `Response`) can all be replayed. Every
     multipart upload is retried under [F12](f12-retries-timeouts-idempotency.md) (M2-Q20;
     `AN-M2b 2`).
   - This holds for multipart only. A raw non-multipart body given as a one-shot stream is sent as a
     stream, and whether it can be re-sent is UNCONFIRMED (`AN-M2b 8`).
6. **Memory.** Binary **responses** are not buffered unless the user asks for the bytes. Writing to a file
   streams the body. Multipart **request** uploads are buffered (contract 5), so "not buffered unless
   asked" is a rule for responses only.
   - NDJSON and JSONL request bodies are refused with `nonJsonRequestBody` until M3 (M2-Q22). Text and
     binary request bodies are written.

**Per-language surface**
- **TypeScript:**
  - Uploads accept `File`, `Blob`, a fetch `Response`, `fs.ReadStream`, or the result of
    `toFile(data, name, {type})`.
  - The Stainless README also mentions `toStreamingFile` ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).
  - A binary response is the fetch `Response`.
- **Python:** uploads accept `bytes`, a file-like object, an `os.PathLike`, or a
  `(filename, contents, media_type)` tuple. Binary responses offer `.read()`, `.iter_bytes()` and
  `.write_to_file()`. Those method names are UNCONFIRMED for the generator default.
- **Go:** uploads accept `io.Reader`, with a `File(reader, name, contentType)` helper. A binary response
  is the `*http.Response`.

**Stainless behaviour honoured**
- File parameters come from `format: binary` multipart properties, with per-language input types
  ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)). The Python types are confirmed in S34.
- `multipart_settings.array_format` values and per-language defaults come from S3. Codes come from S9.
  `x-stainless-only` comes from S1.
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md),
  [config reference](../03-stainless-reference/config-reference.md).

**Out of scope**
- Resumable or chunked uploads, and presigned-URL helpers. Those are custom code.
- `application/x-www-form-urlencoded` bodies. Their handling in Stainless is UNCONFIRMED. Stainlex
  encodes them with the [F19](f19-serialisation-and-presence.md) query rules and raises a Note.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S1: https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S34: https://raw.githubusercontent.com/openai/openai-python/main/README.md, retrieved 2026-10-28.
- RFC 7578: https://www.rfc-editor.org/rfc/rfc7578, retrieved 2026-10-28.

**Acceptance** (conformance scenarios)
1. Uploading a 1 MB file from a path sends one part named after the property, with
   `filename="report.pdf"` and `Content-Type: application/pdf`.
2. With `multipart_settings.array_format: repeat`, `tags: ["a","b"]` produces two `tags` parts in every
   target.
3. With the setting unset, TypeScript sends `tags[]` and Ruby sends `tags`. The difference is
   documented and expected.
4. An upload from bytes that receives 503 then 200 is retried and succeeds. The same upload from a
   one-shot stream also succeeds, because the upload was buffered into the form (M2-Q20).
5. A `GET` returning `application/pdf` is written to disk without the whole body being held in memory.

**M2b amendment** (2026-11-07, task 60; the decisions are M2-Q19 to Q22 and Q44). Contracts 1, 2, 3, 5 and 6
and acceptance 4 are changed in place as above, from the reads recorded in
[TypeScript output observed](../03-stainless-reference/typescript-output-observed.md#m2b-reads-2026-11-07)
(`AN-M2b 1`, `2`, `8`). What the reads settle and what they do not:
- Contract 1 (nested `key[name]` and `key[]`) and contract 2 (`unknown_file`) now match the Anthropic SDK.
  Stainless's own choice for those two is still UNCONFIRMED beyond that SDK's output.
- `multipart_settings.array_format` is a stainlex ruling for TypeScript (M2-Q21, modelled by M2-Q44); the
  Anthropic SDK has no such setting.
- The fallback media type is not observed in the SDK (it sets none).
- The order of buffered multipart parts follows buffering time in the Anthropic SDK (`AN-M2b 1`);
  conformance scenarios must not assert part order across buffered values (UNCONFIRMED).

**SDK-model rulings** (2026-11-07, M2b task 67 and its fix round 1). These are stainlex's own readings.
No source settles them, so each is UNCONFIRMED:
- **Expand, don't share, inside a multipart body.** A `$ref` to an undeclared object met inside a
  multipart body is expanded there, not shared under normalizer V2. A binary string is a file only in a
  multipart body, so the same schema is a different type at a JSON use. The rule covers every such
  `$ref`, whether or not it holds a file; narrowing it to file-bearing schemas is left for later.
- **A declared model holding a file** that a multipart body reaches is refused, not typed. The body can
  reach it through a property `$ref`, an `allOf` entry or a `deduplicate` match. The model is typed once
  for every use, so its file would otherwise be a `string`. The refusal is
  `UnmodelledShapeKind.fileInDeclaredModel`, owner F15 (M2).
- **Wildcard media types** (`*/*`, `application/*`) are binary, for request bodies and responses alike.
- **`contentMediaType` makes a file only in an OpenAPI 3.1 spec**, the version that defines it.
- **A multipart body with no schema** is `Method/InvalidBinaryUpload` (Error), and the method is left
  out. A schema-less JSON body is different: it becomes one `unknown` parameter (M2-Q46).

**Contract 2 amendment** (2026-11-07, M2b task 68). This narrows contract 2's last sentence; that text
stays as written above. The TypeScript runtime types a file that nothing types as
`application/octet-stream`. That covers a file whose value, explicit options and source (a `Blob` type,
a `Response` `Content-Type`, the first typed chunk of a stream) carry no media type. Its name still
falls back to `unknown_file`. The runtime sets the type in `makeFile` (`internal/uploads.ts`), so the
part's type no longer depends on the runtime's form encoder. This is the task 68 pin (M2-Q19). The
Anthropic SDK sets no media type of its own here (`AN-M2b 1`), so what Stainless itself sends is
UNCONFIRMED. A binary request body with an untyped file is unaffected on the wire, because the method's
`Content-Type` header wins over the file's own type (MB-3).

**Contract 5 amendment** (2026-11-07, M2b task 68 fix round 1). This narrows contract 5's second
bullet; that text stays as written above. In the TypeScript runtime, a raw non-multipart body that can
be read only once is no longer sent as a stream. That covers a `Response` or anything response-shaped,
a blob-shaped value that is not a real `Blob`, and an async iterable such as a Node read stream. Each
is read into a `File` with `toFile` once, before the first attempt, and every retry sends the same
bytes (MB-3). Only a `ReadableStream` body is still sent as a stream, half duplex, and it is never
buffered. Whether such a body can be re-sent is UNCONFIRMED, and stainlex does not re-send it: a
retried attempt finds the stream already read, `fetch` rejects it, and once the retries are spent the
call fails with a connection error rather than the status that caused the retry. The Anthropic SDK
behaves the same way (`AN-M2b 8`).
- **FormData support is not checked.** The Anthropic SDK checks that the client's `fetch` can send the
  global `FormData` before it builds a form (`AN-M2b 1`). The stainlex runtime does not, so a custom
  `fetch` that cannot (node-fetch v2, for example) sends a form it cannot encode. This is out of scope
  for M2b; whether Stainless needs the check is UNCONFIRMED.
- **Note, 2026-12-05 (M7 task 636).** Following the reference
  ([observed, AN-M7 3 to 5](../03-stainless-reference/typescript-output-observed-2.md)):
  `createForm(body, fetch)` and `multipartFormRequestOptions(opts, fetch)` take the client or a `fetch`
  (still unread, so the bullet above stands); `toFile` checks `File` first, with the reference message,
  reads a string as contents, and names an unreadable value's type, constructor and properties. An
  iterator or async iterable body given straight to `buildRequest` is streamed with
  `ReadableStreamFrom`; the request path still buffers an async iterable first, as contract 5's
  amendment says.

**Writer status** (2026-11-07, M2b task 69). The TypeScript writer now writes F15's bodies and responses.
These are the task 69 pins (AN-M2b rows 1 and 9; MB-3):
- **Multipart:** the call is `multipartFormRequestOptions({ body, ...options }, this._client)`, with any
  `headers` inside the wrapped options. A file field is `Uploadable`. No `Content-Type` is set, because the
  `FormData` body carries its own boundary.
- **Form-urlencoded:** the body is sent as `new URLSearchParams(stringifyQuery(body, queryFormat))`, with
  `Content-Type: application/x-www-form-urlencoded`. It uses the SDK's query format; Stainless's own
  encoding of a form is UNCONFIRMED. AN instead converts such a body inside its client base (`AN-M2b 8`).
- **Binary and text bodies:** one positional `body: Uploadable` or `body: string`, with the spec's media
  type as `Content-Type`.
- **Binary response:** `APIPromise<Response>`, sending the spec's media type as `Accept` and
  `__binaryResponse: true`. A text response is `APIPromise<string>` with the same `Accept`.
- **Root export:** `src/index.ts` exports `toFile` and `type Uploadable` (AN `src/index.ts:5`).
- **Tests:** a generated test uploads `await toFile(Buffer.from('# my file contents'), 'README.md')`.
  The M2b plan pins this as AN's test form; it was not re-read at the tag (UNCONFIRMED).

The refusals left are these:
- `nonJsonRequestBody`, only for NDJSON (owner `F15 (M3)`, M2-Q22).
- `nonJsonResponse`, only for SSE and JSON Lines. The plan names owner `F14 (M2b)`; ruling R29 allows no
  `M2b` owner, so it is `F14 (M2)`, and task 73 lifts it.
- `excludedMediaType` and `excludedResponseMediaType`, only for MB-5's conflict (owner `F15 (phase 2)`).
- `fileInDeclaredModel` (owner `F15 (M2)`). Typing the model's file `Uploadable` would leak into its JSON
  uses.

The SDK-model ruling "expand, don't share" is narrowed. Inside a multipart body, only a `$ref` that
holds a file at any depth is expanded. Any other `$ref` is shared as at its JSON uses (still
UNCONFIRMED). The upload walk now also walks the keywords written beside a `$ref`.

**Writer status, after task 71** (2026-11-07, M2b task 69 rebase). Two additions:
- **A paginated multipart method is refused,** as `paginatedMultipartBody` (owner `F15 (M2)`). Its page
  is requested through `requestAPIList` with plain options, which `multipartFormRequestOptions` cannot
  wrap, so the body would go out as JSON (P1). A paginated binary, text or form-urlencoded body is
  written, because its plain options already carry it.
- **Streaming and binary responses (MB-2).** A `text/event-stream` response with no `streaming` block
  is still a binary response, written as `APIPromise<Response>`. One with a block is a streaming
  method; task 71 refuses it as `streamingMethod`, and `nonJsonResponse` refuses it too, until task 73.
  *2026-12-06 (H5):* TypeScript no longer writes such a response as binary when its event is a declared model or a
  plain `string`. It writes an always-streaming method, `APIPromise<Stream<E>>` with `stream: true` and an optional
  query argument without `| null`, as hypeman-ts does for `instances.logs` and `builds.events`, which have no block
  (`src/resources/instances/instances.ts:128-139,790`, `src/resources/builds.ts:50-61@22f83f9d`;
  [observed H-M7 5](../03-stainless-reference/typescript-output-observed-2.md)). A plain `string` event is declared
  under the inferred response name (`InstanceLogsResponse = string`). Python still writes MB-2's binary response.

**2026-11-07 (M2b task 70): conformance status.** The `uploads` row has thirteen scenarios over two
fixtures: `uploads`, with `multipart_settings` unset, and `uploads-repeat`, with `array_format: repeat`.
All of them pass against the TypeScript target:
- **Acceptance 1 to 5.**
  - `1` uploads a 1 MiB `report.pdf` from a path. Its part has that file name, `application/pdf` and
    the file's bytes. A read stream carries no media type, and the reference SDK derives none from a file
    name (`AN-M2b 1`), so the conformance driver opens a path argument that declares a `type` as
    `toFile(fs.createReadStream(path), name, { type })` (ruling OD-35). A path argument with no `type` is
    still passed as the bare stream.
  - `2` sends `tags: [a, b]` as two `tags` parts under `repeat`.
  - `3` sends two `tags[]` parts with the setting unset. The Ruby half is not M2.
  - `4` uploads once from bytes and once from a one-shot stream, each answered 503 then 200. The four
    requests carry equal parts in pairs, and both calls succeed (M2-Q20). These are `toFile` uploads,
    so `4` also proves that the SDK index exports `toFile` where the driver finds it.
  - `5` writes the first 1 MiB of a 32 MiB PDF download to disk while the server holds the rest back
    (MB-17).
- **Beyond the acceptance list.**
  - An object in a form is sent as `meta[k]`.
  - A `null` in a form is refused by the client, and no request is sent.
  - An octet-stream body built with `toFile` is sent as its bytes. A `text/plain` body is sent as its
    string, and a `text/plain` response comes back as a string.
  - A whole download is written to disk and its hash matches.
  - Two form-urlencoded cases follow.
- **Form-urlencoded bodies now match the reference SDK on the wire.** The body is the
  `stringifyQuery(body, queryFormat)` string itself, sent as it is under its `Content-Type`. Before, it
  was re-serialised through `URLSearchParams`. So a space is now `%20`, not `+`, and `~` is sent
  literally (`AN-M2b 8`). With the default query format (`array_format: comma`), `{ purpose: a, tags:
  [x] }` is `purpose=a&tags=x` (ruling OD-36). The plan's `purpose=a&tags[]=x` assumed `brackets`, and
  the brackets would be sent as `%5B%5D` in any case.
- **Still open.** A client subclass that overrides `stringifyQuery` changes the query string but not a
  form body, because the generated call uses the runtime's `stringifyQuery` directly. The reference SDK
  routes a form through the overridable method. This is left for task 86.

**2026-11-07 (M2a × M2b integration fix-ups): body options in form and multipart bodies.** An option
sent as a body property ([F10](f10-client-and-environments.md) contract 6, `send_as_body_param`) now
also joins a form-urlencoded or multipart body, as the first property, under the call's own value:
`stringifyQuery({ ...{ tenant: this._client.tenant ?? undefined }, ...body }, queryFormat)` for a form,
and `multipartFormRequestOptions({ body: { ...{ tenant: … }, ...body }, ...options }, this._client)`
for multipart. An unset option sends nothing, because both encoders skip `undefined`. With
`tenant: t`, a form call `{ name: n }` sends `tenant=t&name=n`, and a call that gives its own `tenant`
sends that value instead (`option-transports.acceptance.spec.ts`). Whether Stainless joins body options
to a form or multipart body is UNCONFIRMED. A binary or text body never takes them; see the F10 note of
the same date.
**Status note, 2026-11-07 (M2b close, part 1 of task 86).** Built and merged on the M2b branch at `ecb537d`: the SDK
model's multipart and binary shapes (task 67), the uploads runtime and `toFile` (task 68), the writer for uploads,
downloads and text bodies (task 69, two parity refusal cases retired) and the thirteen `uploads` scenarios (task 70),
which cover acceptance 1 to 5. Still owed:
- A client subclass's `stringifyQuery` override is ignored by the generated form-urlencoded call. No task owns it;
  recorded in [pending work](../05-roadmap/pending-work-m2b-close.md) (task 86).
- A form-urlencoded body together with `send_as_body_param` has no writer test: owner task 85.
- `fileInDeclaredModel` stays a documented refusal through M2: owner M2c task 116. Its walk covers only the
  property-`$ref` route; `allOf`, `deduplicate` and siblings of a `$ref` node have no owner.
- `nonJsonRequestBody` for NDJSON request bodies: owner F15 (M3).
- `excludedMediaType` and `excludedResponseMediaType` stay refused: owner F15 (phase 2).
- The runtime-matrix rerun is owed to task 87. The index status stays `specified` until then.

**Status note, 2026-11-07 (M2b close, part 2 of task 86).** The index status moves from `specified` to `in-progress`: acceptance 1 to 5 pass in the task 87 proof run. Still owed: NDJSON request bodies (F15, M3), `excludedMediaType` and `excludedResponseMediaType` (F15, phase 2), and the Bun stall of `uploads/f15-acceptance-5`, the 32 MiB download (owner M3, D72; cause not found). It passes on Node 24 and Node 22.

**2026-11-08 (M2c task 138): multipart parts the mock cannot read.** Prism 5.16.0 reads multipart part names as written, so a required body field the runtime sends as bracketed parts (an object as `key[name]`, an array as `key[]` or `key[0]` outside `array_format: repeat`; an empty object sends none) is never found, and Prism answers 422. Both endpoint tests of such an operation are generated skipped (`describeRenamedMultipartPart`). Cloudflare (benchmark config): `workerScript.workerScriptPutContent`, `workersForPlatforms.namespaceWorkerPutScriptContent`, `workerEnvironment.workerEnvironmentPutScriptContent`, `workerVersions.workerVersionsUploadVersion` (`metadata`, an object the spec encodes as `application/json`) and `workersAI.workersAIPostToMarkdown` (`files`). The runtime ignores a part's `encoding.contentType`, a gap tracked in [pending work](../05-roadmap/pending-work.md) §4; whether Stainless JSON-encodes such a part is UNCONFIRMED.

**Status note, 2026-11-10 (M3 task 240, CI run 4; [D72](../06-decisions/decision-log-phase-1-m2.md), D86): `built`.** CI run 4 (`42812253607`, commit `bd40f833`, ubuntu, all jobs green) printed the runtime matrix (`gates-lane-h/ci4-runtime-matrix.log`, 120 scenarios per runtime): Node 24.22.2 120/120, Node 22.23.4 120/120, Bun 1.4.4 120/120, Node 18.20.8 112/120, Deno 2.9.8 0/120. None is skipped. The Bun `uploads/f15-acceptance-5` stall (D72, a 60 s timeout on Bun 1.2.19) did not recur on Bun 1.4.4: all 120 pass, `f15-acceptance-5` included. Its cause was never found, so this is a recorded pass, not a fix.
- **Acceptance 1 to 5 pass:** scenarios `f15-acceptance-1` to `-5` on Node 24, Node 22 and Bun (CI run 4), and in the conformance suite since task 70 (task 87 proof run, `e66d194`).
- **Node 18 uploads gap, owner [F21](f21-typescript.md) acceptance 1 (phase 2).** Acceptance 1 to 4 fail on Node 18 because the runtime has no global `File` (Node 20 adds it), and the runtime refuses with a typed error that names Node 20. It is a runtime support floor, not a F15 behaviour, and Node 18 is the only runtime with the gap.
- **Owned elsewhere, not held against `built` (ruling M74):** NDJSON request bodies and `paginatedMultipartBody` (F15, phase 2, D86); `excludedMediaType` and `excludedResponseMediaType` (F15, phase 2).

---

**Depends on:** [F6](f06-resources-and-methods.md), [F8](f08-openapi-extensions.md),
[F12](f12-retries-timeouts-idempotency.md), [F19](f19-serialisation-and-presence.md)
**Applies:** [P2, P4, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- NDJSON request bodies: EVIDENCE FOUND for TS and Python, PARTIAL for Go (R5 §1; CF-TS `vectorize/indexes/indexes.ts:210-223`, CF-PY `indexes.py:416-470`, CF-GO `vectorize/index.go:209-226`). TS sends the raw body with `Content-Type: application/x-ndjson`; Python sends raw bytes and sets no content type (a stainlex choice there is UNCONFIRMED); Go sends multipart, which is UNCONFIRMED as intended. Owner: M5c (TS), M5a (Python), Go phase 3.
- Multipart `encoding.<part>.contentType`: EVIDENCE FOUND (R5 §2c; CF-PY `scripts.py:268,629` with `multipart_syntax="json"`, CF-GO `internal/apiform/encoder.go:32-35,178-230`). Python and Go send an `application/json` part as one JSON part; TS has no JSON option at that SHA and keeps the bracketed form. Owner: M5a (Python), M5b (Go).
- `paginatedMultipartBody`: PARTIAL (R5 §2a; OA-TS `client.ts:2034-2045`, AN-TS `client.ts:771-781`). The published runtime `getAPIList` takes a promise of options; no endpoint shows the case. Owner: M5c (runtime change; whether Stainless emits such a method stays UNCONFIRMED).
- A file inside a declared model: NO SOURCE (R5 §2b). The refusal stays. Owner: phase 3.

**2026-11-11 (M5c task 497): NDJSON request bodies written for TypeScript; the multipart-page runtime.**
- `application/x-ndjson` request bodies are written by the TypeScript target. The SDK model gives such a method one required positional `body` file parameter (the `binary` shape), the writer sends it untouched with the operation's media type as `Content-Type` (caller headers merge after it), and the other fields stay in the path and the query. Source: CF-TS `vectorize/indexes/indexes.ts:210-223` at `0eb9ef0e` (pinned SHA 0eb9ef0ea40c1fe38e4b19be92f41bd7466bc1d6), read through R5 §1 (the source file itself is not in this checkout; stainlex's tests pin the shape, not the file). Only a required NDJSON body is written: the four Cloudflare ones are required, and no source shows an optional one, so an optional NDJSON body keeps the `nonJsonRequestBody` refusal, with the reason in its message (fix round 1, ruling I1). The runtime already sends a `Blob`, buffer or one-shot stream verbatim and re-sends it on retry, as for `binary`; a native `ReadableStream` body is not re-sendable on retry (known, shared with binary, `bufferBinaryBody` in `client-base.ts`).
- The brief's "5 NDJSON methods" is 4 NDJSON (`application/x-ndjson`: vectorize insert and upsert, v1 and v2) plus 1 JSON Lines (`application/jsonl`: `pay-per-use.submitUsageReport`). Four build; the JSONL one stays refused.
- `application/jsonl` and `application/x-jsonl` request bodies keep the `nonJsonRequestBody` refusal (owner F15, M3): no source shows how Stainless sends them. The SDK model separates them as `RequestEncoding.jsonl`.
- Python (raw bytes, 413 on a content type) and Go (refused, §5) are not changed.
- `paginatedMultipartBody`: the runtime `getAPIList` already takes `PromiseOrValue<RequestOptions>` (OA-TS `client.ts:2034-2045`, AN-TS `client.ts:771-781`); task 497 pins it with a runtime test (`tests/pagination.test.ts`). The writer still refuses `paginatedMultipartBody`, because whether Stainless emits such a method stays UNCONFIRMED.

**2026-11-11 (M5c task 495).** A paginated list is requested through `getAPIList` with a `method` entry, not `requestAPIList` (OA `cf810ed5` `vector-stores.ts:113-118`), still with plain options: the `paginatedMultipartBody` refusal above holds, because `multipartFormRequestOptions` still cannot wrap them.

**2026-11-14 (M5a task 413): the Python target writes uploads and request bodies.** Sources: `P` is openai-python 2.53.0 at `5e36cd3`, the newer vintage the Python runtime follows; `A` is the Anthropic SDK at `40155da`.
- **Multipart:** the body is copied along the file paths (`deepcopy_with_paths`), `extract_files` takes the files out, and the copy goes through the params transform with `files=`; `Content-Type: multipart/form-data` is set ahead of the caller's headers (`P resources/files.py:127-136`, `A resources/beta/files.py:324-338`). A list of files is the path `[name, "<array>"]` (`A resources/beta/skills/skills.py:132`); a union of file and list gives both paths in annotation order (`P resources/images.py:563,565`). A file is `FileTypes`, a list `SequenceNotStr[FileTypes]`.
- **Divergence from P:** P sets the header only `if files:` when every file field is optional (`P resources/skills/skills.py:105-112`). Stainlex sets it always, because the conformance scenario `uploads/f15-nested-object` (`divergences: []`) sends no file and expects a multipart request. Whether Stainless guards for another reason is UNCONFIRMED.
- **Raw bodies:** binary and NDJSON are a positional `body: FileContent` sent as `content=read_file_content(body)`; binary sets the spec media type as `Content-Type`, NDJSON sets none (CF-PY, see the carry-over verdicts above). **Divergence from CF-PY** `vectorize/indexes/indexes.py` `insert` at `f9186cff`, which takes `body: FileTypes` and sends `body=maybe_transform(...)`: that form would JSON-dump a path or tuple file, so stainlex sends the raw bytes as `content=`. A text body is `body: str` sent as `content=body.encode()`; it and the binary `Content-Type` are UNCONFIRMED (no pinned SDK shows them).
- **Responses:** binary is the concrete response class (`BinaryAPIResponse`, async `AsyncBinaryAPIResponse`) with `Accept` set to the spec media type, and the four wrappers use the custom forms (`A resources/beta/files.py:215,232,646-715`, `P resources/audio/speech.py:106`); text is `cast_to=str` with `Accept` (UNCONFIRMED, the runtime reads `str` at `_response.py:54`).
- **`multipart_settings.array_format`:** no pinned Python SDK sets it (`P _base_client.py:633` fixes `brackets`). A value other than `brackets` is passed to `extract_files(array_format=)` (`P _utils/_utils.py:41-47`, sourced) and, for the text fields, written as a `_serialize_multipartform` override in the generated `_client.py` of such an SDK only (UNCONFIRMED); the runtime keeps its observed shape.
- **Still refused:** form-urlencoded and JSON Lines bodies, an optional NDJSON body, a multipart body with no file or a file inside an object, a multipart field named `body`, and an upload beside a stream. A multipart part sent as JSON (`encoding.<part>.contentType`, `IMethodModel.jsonEncodedParts`) is refused for now; CF-PY `workers/scripts/scripts.py` `update` at `f9186cff` shows it (`multipart_syntax="json"`).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 2 open entries in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**Note, 2026-12-26 (R-K).** Every target asks for a binary response by the media type its spec declares, Go too, which sent
`application/binary` as its one pin does and got a 406 from a server that checks `Accept`. A Go JSON Lines stream asks for
the type its spec names as well. A `content` key that is no media type is asked for as `*/*`. The same goes for a
response of another JSON type (`application/scim+json`) in Go and Python, and for Python's JSON Lines streams.
A JSON type is asked for without its `charset`, in every target: a JSON:API server answers 406 to one with a parameter it
does not know. **Which `Accept` wins:** in Python the method's own over one in the client's `default_headers`, and a call's
`extra_headers` over both; in Go one set by an option of the client over the method's, and a call's option over both.

**Note, 2027-01-01 (F46 plan, T1): a parameter beside an upload is no form field.** The Python writer put every keyword
argument of a multipart method in the form, so a path parameter that is not positional (`workspace_id` in
`/workspaces/{workspace_id}/files`) was sent in the path and again as a form field. It now sends the body's fields alone, sync and
async. What was checked beside it:
- Python: a header was never in the form; a query parameter beside a multipart body stays refused
  (`query and body parameters together`); a raw upload sends its query in the query alone (`python-petstore-v3-shapes.spec.ts`).
- TypeScript, and the MCP server that calls it, take the path, the query and the headers out of the params before the body. Go
  tags those fields so that its form encoder skips them, and refuses a query beside a multipart body. The CLI sorts its flags by
  location. None had the fault.

Specs: `upload-body.service.spec.ts` ("puts only the body fields"), `test_uploads.py` through `python-uploads.process.spec.ts`,
`file-uploads.acceptance.spec.ts` ("are no form fields"), `go-path-field-scopes.process.spec.ts`.

**Note, 2027-01-01 (F46): a raw body takes text and bytes in TypeScript, not only a file.** The one argument of a body sent as
its bytes (`binary` and NDJSON) was typed `Uploadable`. hypeman-ts types it `string | ArrayBuffer | ArrayBufferView | Blob | DataView`
(H-M7 4), so a caller who passes a string or a buffer did not compile. It is now that union **and** `Uploadable`: the pin's own example
passes `fs.createReadStream(...)`, which its type refuses, and callers of stainlex's SDKs pass files already. So hypeman's two rows
stay, as a wider type. The runtime already sent each of them as it is. hypeman's is the one raw body a TypeScript pin shows; that NDJSON
takes the same is UNCONFIRMED. A file in a form is still `Uploadable`. Specs: `file-uploads.acceptance.spec.ts` ("a caller passes a
raw body as"), `client-base.spec.ts` ("sends a DataView body as it is").
