---
id: F19
title: Serialisation and field presence (query, multipart, nullable vs omitted)
status: built
area: runtime
phase: 1
depends_on: [F1, F7, F8, F16]
stainless_keys: [query_settings, query_settings.nested_format, query_settings.array_format, multipart_settings, multipart_settings.array_format, x-stainless-empty-object, x-stainless-useDefault]
open_in_later_phase:
  - criterion: Path, header and cookie parameters (`pathParameterType`, `contentSerialisedParameter`, `headerParameterType`) and the `+json` request media type, still refused
    owner: phase 4
    reason: re-check on new evidence (the M5c task 490 note, 2026-11-10; the M4 task 308 note on F19 names M5a and M5b as the owners of its style and explode item, so it has no entry)
---

# F19 — Serialisation and field presence

**Area: runtime · Phase 1 · Stainless parity: full (response-validation defaults partly UNCONFIRMED)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature defines exactly what goes on the wire and what comes back. It covers:
- how query strings encode arrays and nested objects;
- the difference between a field set to `null` and a field left out;
- which schema fields are never sent;
- how unknown enum values and response shapes are tolerated;
- when responses are validated.

The `multipart_settings` keys are owned here, beside `query_settings`, because both pick from the same
array-format vocabulary ([key mapping](../04-migration/key-mapping-config.md)).
[F15](f15-file-uploads.md) applies the chosen format when it builds multipart bodies.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Query arrays.** `query_settings.array_format` sets how arrays are encoded:
   - `comma` (default): `ids=a,b`
   - `repeat`: `ids=a&ids=b`
   - `indices`: `ids[0]=a&ids[1]=b`
   - `brackets`: `ids[]=a&ids[]=b`
2. **Query nesting.** `query_settings.nested_format` sets how nested objects are encoded:
   - `brackets` (default): `filter[status]=open`
   - `dots`: `filter.status=open`
3. **Query details.**
   - Booleans are serialised as `true`/`false` and dates as ISO 8601.
   - A query value that is null or omitted is not sent.
   - Keys appear in schema property order (P3).
   - Bracket-named spec parameters such as `ids[]` are diagnosed:
     - mixing bracket and non-bracket forms: `Parameter/MissingBrackets` (Error)
     - a `[]` name without the brackets format: `Parameter/BracketsFormatNotSet` (Warning)
     - a trailing `[]` stripped from the SDK name: `Parameter/NameHasBrackets` (Note)
4. **Omitted vs null in requests.** These are three distinct states in every language:
   - **omitted:** the key is absent from the JSON;
   - **explicit null:** `"key": null`, allowed only where the schema is nullable;
   - **value.**

   No language may collapse omitted into null or null into omitted.
5. **Omitted vs null in responses.**
   - A missing key and an explicit `null` are distinguishable on every response model.
   - Path parameters marked optional or nullable are treated as required and non-nullable
     (`Parameter/PathIsOptional`, `Parameter/PathIsNullable`, Notes).
   - Nullable header parameters are treated as non-nullable (`Parameter/HeaderIsNullable`, Note).
6. **Defaults are never sent.** A schema `default` is treated as a server-side default:
   - The SDK does not fill it in. An omitted field stays omitted.
   - Exceptions:
     - `x-stainless-useDefault: true` on a top-level parameter sends the default when the caller omits
       the value ([F8](f08-openapi-extensions.md));
     - `x-stainless-const` single-value enums are filled automatically;
     - header defaults come from `client_settings.default_headers` ([F10](f10-client-and-environments.md)).
   - Defaults in response schemas are ignored.
7. **`readOnly` fields** are dropped from request types and kept in response types.
   - For `writeOnly`, Stainless's handling is UNCONFIRMED. Stainlex mirrors it: the field is kept in
     requests and dropped from responses.
8. **`x-stainless-soft-required`.** The parameter is required in the method signature, but the wire
   format does not enforce it.
9. **Open enums.**
   - An enum value the SDK does not know is accepted in responses and passed through unchanged, never
     rejected. That way, a server adding a value never breaks a deployed SDK.
   - Request types offer the known values but accept any value of the base type, through the language's
     escape hatch.
   - Unknown union variants, and unknown discriminators ([F17](f17-webhooks.md)), are likewise kept as
     raw data.
10. **Unknown fields** in responses are retained ([F18](f18-escape-hatches.md)).
11. **Response validation is lenient by default.**
    - A response that does not match its schema is still returned. Every field the SDK *can* read is
      readable.
    - A mismatch surfaces only when the user reads the mismatched field, in languages that type it
      strictly (Java and Kotlin), or not at all (TypeScript).
    - An opt-in strict mode validates the whole response eagerly. A failure raises a dedicated
      response-validation error ([F16](f16-errors.md)) carrying the response.
    - Strict mode is documented as not forwards-compatible.

**Per-language surface**
- **TypeScript:**
  - Omitted means the property is absent or `undefined`. Null is `null`.
  - Enums are string-literal unions widened with `string & {}`. Whether that is the generator default is
    UNCONFIRMED.
  - There is no runtime validation.
- **Python:**
  - Omitted means "not passed": a `NotGiven` sentinel default, with `Omit` to remove a default.
  - Response `None` covers both null and absent. `model_fields_set` tells them apart.
  - Enums are `Literal[...]`, which pass unknown values through.
  - Strict mode is the client flag `_strict_response_validation=True`, raising
    `APIResponseValidationError`. This is confirmed in code (S21) but undocumented by Stainless.
- **Go** (v2 generator):
  - Request optionals are `param.Opt[T]` with `omitzero`. Explicit null is `param.Null[T]()`.
  - Responses expose `.JSON.<Field>.Valid()` / `.Raw()` for presence.
  - Earlier Lithic-style SDKs used `F()`/`Null()`/`Raw()`. [F23](f23-go.md) decides which generation to
    emit per edition.
- **Java/Kotlin:** `JsonField` with `isMissing()`/`isNull()`, `JsonValue`, `JsonMissing`. Validation is
  lazy, with `validate()` or `responseValidation(true)` per request or per client.

**Stainless behaviour honoured**
- The query formats and their defaults come from S3.
- "Defaults never sent", header defaults through `default_headers`, response defaults ignored, and
  `readOnly` handling come from S11.
- `x-stainless-useDefault`, `x-stainless-soft-required` and `x-stainless-const` come from S1.
- Parameter codes come from S9.
- Open enums: Python `Literal` (S16), Ruby symbols ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).
- Java lazy validation and its forwards-compatibility warning come from S32. Python strict mode comes from
  S21.
- The presence models per language are in [raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md).
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md),
  [config reference](../03-stainless-reference/config-reference.md).

**Beyond Stainless (proposal, not contract)**
- *Large-integer fidelity.* Stainless's TypeScript SDKs parse JSON with the platform parser, which rounds
  integers outside the IEEE-754 safe range. Changing that would alter runtime behaviour for migrated
  users (P2), and would need a custom parser that still keeps TypeScript at zero dependencies. If it is
  adopted at all, it must ship behind an edition (P9).

**Out of scope**
- Client-side request validation, such as checking `minLength` or `pattern` before sending. Stainless did
  not do this, and adding it would change runtime behaviour (P2).
- The XML and form-urlencoded body formats beyond the Note in [F15](f15-file-uploads.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S1: https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S11: https://www.stainless.com/docs/openapi/requirements/, retrieved 2026-10-28.
- S16: https://www.stainless.com/docs/sdks/python/, retrieved 2026-10-28.
- S21: lithic-python `_base_client.py`, retrieved 2026-10-28.
- S32: https://github.com/lithic-com/lithic-java, retrieved 2026-10-28.

**Acceptance** (conformance scenarios)
1. With the default settings, `ids: ["a","b"]` and `filter: {status: "open"}` produce
   `ids=a,b&filter[status]=open` in every target. With `repeat` and `dots`, they produce
   `ids=a&ids=b&filter.status=open`.
2. An update call with `nickname` omitted sends no `nickname` key. With an explicit null, it sends
   `"nickname": null`. Both behave identically in every target.
3. A parameter with `default: 10` and no caller value is not sent. With `x-stainless-useDefault: true`,
   `10` is sent.
4. A response enum value `"frozen"` that is not in the spec is returned as-is, without error, in every
   target.
5. A response missing a required field parses leniently by default. In strict mode it raises the
   response-validation error.

**M1b status** (2026-11-04, tasks 38 to 40, `in-progress`). Built in TypeScript: a query beside a body, and a path, query and body together, in one method; each field says where it travels when the params object mixes locations (task 37). A query object is sent as `metadata[key]=value`, depth first in key order, and an array as `ids=a,b` (task 38); a `style`, `explode` or `allowReserved` that says something else raises `Parameter/StyleNotHonoured` (stainlex-only, Warning, [F4](f04-diagnostics.md)). Whether Stainless reads `style` at all is UNCONFIRMED ([Q22](../06-decisions/open-questions.md)). Two readings are stainlex's own, UNCONFIRMED (D38): a `deepObject` with no `explode` counts as exploded (OpenAPI defines it only with `explode: true`), and `style: form` with no `explode` on an array is reported, because its OpenAPI default, `explode: true`, is not comma. A union is read by the shapes of its variants. A query parameter serialised with `content` instead of `style` is refused (`contentSerialisedParameter`, owner F19 (M2)); since the M1b final fix wave (I5) a path parameter serialised with `content` is refused the same way, rather than sent through `encodeURIComponent`. `query_settings.array_format: comma` and `nested_format: brackets`, the defaults, are honoured (ruling R22); every other value is `Config/NotYetHonoured`.

Task 39 adds presence:
- `x-stainless-empty-object` is a named empty interface, `<Parent>.<Property>` (`EveryoneRule.Everyone {}`), in request and response types alike (erratum 39-R1, ruling R18). Evidence CF ([typescript-output-observed](../03-stainless-reference/typescript-output-observed.md)): good evidence for the shape, compared against a nearby public spec, `cloudflare/api-schemas` at 37e7a4ae, though not for a name taken from a `title`; it is not `Record<string, never>`. On a parameter or property that `$ref`s a declared model, the reference keeps the model's name and sets `isEmptyObject` (M58); it is written as the model. An empty object with no nested name (a name that cannot start a type, an array response's item) is written inline as `{}`, which TypeScript accepts for any non-nullish value (UNCONFIRMED, D38).
- `x-stainless-useDefault` on a top-level query parameter sends its `default` when the caller omits the value, written as `key: <value> === undefined ? <default> : <value>`. Only `undefined` is omitted: an explicit `null` is sent as `null`, as the runtime encodes it (the written form is UNCONFIRMED, D38). The SDK model checks the default against the parameter's type (scalar kind, enum member, constant, array items, object keys); one that does not fit is `OAS/InvalidDefault` (Note, a Stainless code) at the `default`, and is ignored. A declared model, and an object that composes models, are not resolved, so any default fits them (UNCONFIRMED).
- A required or soft-required `x-stainless-const` parameter is filled in by the SDK and left out of the signature and of the generated tests. Any other required constant, a 3.1 `const` or an unmarked one-member enum, is a required literal-typed field the caller passes, as the reference SDK's `type: 'base64'`. A filled constant in a header is sent as its literal through `buildHeaders` (task 49, 2026-11-06); one in a cookie is refused (F19, phase 2).

Task 40 adds whole bodies and non-path positionals:
- A JSON body whose fields cannot be named one by one (an array, a union, a scalar, a map, an object with a part no object can merge, or an object with no property) is one positional argument, named by `body_param_name` or `body`, typed by its schema and sent whole: `createBatch(items: Array<Item>)`, sent as `{ body: items, ...options }`. A bare `{type: object}` is free-form, typed `Record<string, unknown>`. An `x-stainless-empty-object` body, or one closed by `additionalProperties: false`, is its named empty interface (`ping(body?: ItemPingParams)` with `export interface ItemPingParams {}`, after erratum 39-R1; it stays inline `{}` beside a params object). Beside params fields the whole body is the argument before them: `dryBatch(body?: Array<string>, query?)` sends `{ query, body, ...options }` (rulings T40-a, T40-b, T40-c). No whole body was observed in a published SDK, so every form is UNCONFIRMED (D38, ruling M48 stands).
- A query or body parameter that `positional_params` names is an argument after the path ones, sent beside the params argument's fields: `list(cursor?, query)` sends `query: { ...query, cursor }` (UNCONFIRMED, D38). A header that `positional_params` names is a local sent through `buildHeaders` the same way (UNCONFIRMED, D38; task 49). An optional positional argument followed by a required one is `T | undefined`.
- A JSON body that is still refused (`jsonBodyWithoutFields`, owner F19 (M2)): one with no schema (no type to send, the request-side sibling of [Q12](../06-decisions/open-questions.md)), and one with properties or composed models beside `additionalProperties`, which needs an index signature on the params type (ruling R34).
- Every positional argument, the whole body included, is a local the method declares, so a reserved or taken name is refused (`unsafeLocalName`), as are two params fields of one name (`duplicateParamsField`: a field renamed by `x-stainless-param` to another field's name).

Not built: `repeat`, `indices` and `dots`, the refused bodies above, and cookie parameters (owner F19 (phase 2)).

**M2c status** (2026-11-07, task 111, M2-Q30). A JSON body sent whole beside a path or header params field is no longer a positional argument. It is the last field of the params object, named by `body_param_name` or `body`, as Cloudflare's SDK writes it (CF-M2c 1, [typescript-output-observed](../03-stainless-reference/typescript-output-observed.md), read at `cloudflare-typescript@6dbe1fc4`). The method destructures it into its own local and sends it as the body: `const { account_id: accountID, body } = params` sends `{ body, ...options }`. The SDK model makes the move (`placeWholeBody`), so the signature, the params type, the generated tests, the README example and the conformance driver all read the same rule. The schema-less body beside a path field (M2-Q46) moves too: that ruling settled its type and its wire, not its argument position (accepted as OD-55).

**Update 2026-12-23 (M18 task 1324 review).** The SDK model now gives a whole-body parameter its body schema's `description`, which the Python writer documents `body` with (honcho-python-core `types/workspaces/sessions/peer_add_params.py:17@9be4f05`). TypeScript keeps the bare `Body param` doc for that field (CF-M2c 7): no pinned TypeScript SDK documents a body sent whole with its schema's description, so the description is not written there (UNCONFIRMED).

**Update 2026-12-23 (M18 task 1324 fix round 1).** What the nullable model body's unwrap (a body of `anyOf` or `oneOf` of one `$ref` and `null`, read as the model) gives up and changes:
- **An explicit-null or absent body cannot be sent.** The body's nullability and optionality are dropped: every spread field the model leaves optional is optional, and a call that sets none sends `{}`. H does the same (`maybe_transform({...})` always sends an object), so Python matches its pin; TypeScript and Go are UNCONFIRMED (no pin).
- **The wrapper's own keys are not read.** Its `description` (Honcho's "Filtering options for the sessions list") documents nothing, and an `x-stainless-*` key written on the wrapper rather than on the model (an exclusion by target, `x-stainless-naming`) is not read. No fixture has such a key.
- **Go spreads the fields on both surfaces.** The body names no body model (`IMethodModel.bodyModelName` is `null`), so v2 no longer holds it whole as one required `<Model>` field, and v1 spreads it as before; optional fields stay optional (`go-nullable-body.process.spec.ts`, gofmt-, vet- and test-clean on both). UNCONFIRMED: no Go pin shows the form.
- **A model only such bodies name is not written, in any target**, as honcho-python-core writes no `session_get` module for `SessionGet` (stainless.yml:25, no `types/workspaces/session_get*.py@9be4f05`). The spread body reaches the models its fields name but not its own, and the SDK model drops a model a spread body names that no method, forced model or kept model reaches (`ModelWireUseService.dropSpreadOnlyModels`). A model also used elsewhere stays. UNCONFIRMED for TypeScript and Go.

An `anyOf` body whose variants are all plain inline objects, beside path or header fields only, is spread instead. The SDK model decides it (`IMethodModel.isBodySpread`), so the README example passes a variant's fields, not `body`. The params type is `export type <Params> = <Params>.<Variant> | …`, and `export declare namespace <Params>` holds one interface per variant: its required fields, then the other params fields, then its optional fields, each prefixed `Body param:` or `Path param:`. The method sends the `...body` rest, and the test passes the first variant's fields beside the path fields (CF-M2c 2).

Each of these stays in today's form, all UNCONFIRMED:
- a body beside query fields only (ruling T40-c);
- a binary, text, multipart or form body;
- a body `positional_params` names;
- a union that cannot spread, which is the one field `body: A | B`. That covers a dual-mode method, a nullable or optional body, a variant that is not a plain object, a variant field named like a params field, and a query field beside the body. A nullable reference to a model (`anyOf` or `oneOf` of one `$ref` and `null`) is no such union since the M18 task 1324 follow-up (maintainer ruling, 2026-12-23): the SDK model reads it as the model, so its fields are the method's body fields in every target, as honcho-python-core spreads them (`resources/workspaces/workspaces.py:135-183`, `types/workspace_list_params.py:11-18@9be4f05`); the body's own nullability is dropped (UNCONFIRMED for TypeScript and Go, no pin shows the form);
- a `oneOf` body, which also stays the one field: no spread `oneOf` was observed, since CF-M2c 3 was written flat from an older spec (fix round 1, OD-55).

**M1b status** (2026-11-04, task 48). The acme M1 fixture's mixed-location, query and body methods
build and pass their generated tests against Prism (`test/e2e/m1b-real-apis.e2e.spec.ts`). Left for M2, owner F19 unless named
([pending work](../05-roadmap/pending-work.md) §2): the `query_settings` formats `repeat`, `indices` and `dots`; query and path parameters
serialised with `content` (`contentSerialisedParameter`, refused); the
`jsonBodyWithoutFields` bodies; cookie parameters (owner F19 (phase 2));
`readOnly`/`writeOnly` inside a declared model used in a request and inside a normalizer-V2 shared
type; and sent defaults on declared-model and composed types, which are not checked against the
model. (Built 2026-11-06, M2a task 51: see the dated note at the end of this page.)

**M1b path parameter typing** (2026-11-04, task 47 fix rounds, UNCONFIRMED, D38). No Stainless source says how a path parameter that is nullable, has no type, or is a list or an object is typed and written, so stainlex chose, and each choice is its own:
- A path parameter's `nullable` is dropped, in the signature and the params type: a path parameter is always in the path and `null` cannot be encoded in a URL.
- A path parameter whose schema has no type stays `unknown` in the signature and is encoded as its text, `encodeURIComponent(String(value))`.
- A path parameter that is a list or an object is refused (`pathParameterType`, owner F19 (M2)), because a URL segment is one scalar and no source gives a serialisation. Proposed name for the kind, to confirm: `pathParameterType`.

**M1b close, after the benchmark fixes** (2026-11-04, task 48 fix round 1). The benchmark build's
generated `src/` did not compile: the five errors were path parameters, a nullable enum and an untyped
one, not query parameters (ruling P10). They are fixed, with the UNCONFIRMED choices the path-typing
note above records, and a list, object, list or object model, or union with such a variant as a path
parameter is refused as `pathParameterType`, owner F19 (M2) (ruling P10-a; merged as 01d2fd6). Add to
what the Task 48 note leaves: `pathParameterType` (M2). A `content`-serialised path parameter is still
neither reported nor refused. Since task 49 (2026-11-06) a header parameter is written; a `content` header is refused as `contentSerialisedParameter`, and an untyped, object, list-of-objects or object-variant header as `headerParameterType` (owner F19 (M2)) ([pending work](../05-roadmap/pending-work.md) §2).

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F7](f07-models-and-naming.md), [F8](f08-openapi-extensions.md),
[F16](f16-errors.md)
**Applies:** [P2, P3, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-05 (D2, T3; fix round 1, ruling 2026-11-05): `readOnly` beside a `$ref` leaves request types.**
Rule 7 above was applied only when `readOnly: true` sat on the property's own schema. It is now also
read on the property's `allOf` entries, which write it beside the `$ref` (`allOf: [{$ref: Id},
{readOnly: true}]`, or `allOf: [{$ref: Id, readOnly: true}]`), so a request body's params type and its nested inline types leave such a property out.
Before, the benchmark's rulesets params types had `id: string & string` and `version: string & string`
as required fields from that form. A `readOnly` reached only through a `$ref`'s target is **not** read
(user ruling 2026-11-05): a reused component such as `tunnel_tunnel_id` marked `readOnly` for its
responses keeps `tunnel_id` in `POST …/teamnet/routes` and the 30 other benchmark operations that need
such an id. This is a public-surface (P2) change to request types: the fields marked beside their
`$ref` leave the params types. The reading is stainlex's own, UNCONFIRMED against Stainless. A
declared model and a normalizer-V2 shared type still keep the property, typed for both sides, and mark
it `IPropertyModel.isReadOnly`; a generated test leaves an optional one out of what it sends, and keeps
one the model's type requires, because the test would not compile without it (left for later: such a
value can still be refused by a mock that closes the object with `additionalProperties: false`). The
mock spec (`scripts/mock-spec.json`) drops from each `required` list the names its sibling
`properties` mark `readOnly` by the same reading (`isRequestReadOnly`, one predicate for both),
following OpenAPI 3.0's reading that such a requirement holds for responses only; Stainless's
equivalent is UNCONFIRMED. Example values are copied as written.

**2026-11-06 (M2a task 51, M2-Q40, D79): one optional type for `readOnly` and `writeOnly` in shared types; `useDefault` checked on models.**
A declared model and a normalizer-V2 shared type are typed for both sides of the wire, so a property marked `readOnly` or `writeOnly` is written optional (`id?: string`, `password?: string`) in them, as one type; `IPropertyModel.isWriteOnly` joins `isReadOnly` to carry the mark. This is P2-visible: **a response field the schema requires becomes optional in the shared type** (a model with `required: [id]` and a `readOnly` `id` writes `id?: string`, so a caller reading a response must narrow it). A split into a request type and a response type is the alternative; it is revisited with D76 in M2c (M2-Q29, D2-a). Inline request types still drop `readOnly` properties, an inline response type still drops `writeOnly` ones and keeps the rest as the schema requires, and a generated test leaves an optional `readOnly` property out of a request, as before. A `x-stainless-useDefault` default is now checked against a declared model's own schema, typed as `ModelDefinitionService` types it, and against a composed object's properties merged with those of the models it composes; a default that does not fit raises `OAS/InvalidDefault` (Note) and is ignored, as for an inline type. A model that cannot be resolved, or a composition with a part no object can merge, still accepts any default. That Stainless checks defaults this way is UNCONFIRMED (D38).

**2026-11-07 (M2a tasks 47 and 48, M2-Q38, D80): every `query_settings` format is sent; contract 3 amended for `null`.**
- **Contract 3 amendment (D80, PR-1).** A `null` query value is sent as `key=`, following Anthropic 0.85.0's `stringifyQuery` and the M1 runtime; an omitted (`undefined`) value is still not sent. The contract text above ("a query value that is null or omitted is not sent") is read with this amendment.
- **Honoured (supersedes ruling R22).** Every `array_format` (`comma`, `repeat`, `indices`, `brackets`) and `nested_format` (`brackets`, `dots`) is honoured; none raises `Config/NotYetHonoured`. The SDK model carries them as `querySettings` (`IQuerySettingsModel`, defaults `comma` and `brackets`, CR:114-115).
- **The style check reads the format.** `comma` agrees with `style: form, explode: false`, `repeat` with `form, explode: true`, nested `brackets` with `deepObject, explode: true`. `indices`, array `brackets` and `dots` have no OpenAPI style, so any written `style` or `explode` on such a value raises `Parameter/StyleNotHonoured`, naming what is sent.
- **Bracket-named parameters.** A query parameter named `ids[]` is the SDK field `ids` under every format. Under the `brackets` array format its wire name loses the `[]` too, because the runtime adds it back (`Parameter/NameHasBrackets`, Note), and an array query parameter without `[]` beside one with it is `Parameter/MissingBrackets` (Error). Under any other format the wire name stays `ids[]` (`Parameter/BracketsFormatNotSet`, Warning). When Stainless raises each code is UNCONFIRMED (S9 names the codes only, D38).
- **The runtime encoder** (`internal/utils/query.ts`, M2-Q38: the runtime's own, no vendored `qs`, superseded in part on 2026-12-05 below; that departure from O7's `internal/qs/` is UNCONFIRMED surface) takes `{ arrayFormat, nestedFormat }`. Each pair is `encodeURIComponent(key)=encodeURIComponent(value)` joined by `&` in key order, as Anthropic's is, so a space is now `%20` where the M1 runtime's `URLSearchParams` wrote `+`, and `!'()~` are no longer escaped. `repeat` pairs are never collapsed (Review Focus 3). An object inside an array is encoded only under `indices` (`items[0][name]=x`); every other format throws the client's error. The format reaches the runtime through the query template's own slot set, `QueryFormatSlot` (`queryArrayFormat`, `queryNestedFormat`; ruling 21-a), filled from `querySettings`; a default config fills exactly the stand-ins, so its generated `client.ts` changes only in the `stringifyQuery` call and its import. Stainlex's own choices, UNCONFIRMED (D38):
  - a `null` array item is empty under `comma` and `key=` under the other formats;
  - an `undefined` array item is an empty slot under `comma` and dropped under the other formats;
  - an empty array is `key=` under `comma` (the M1 behaviour) and sends nothing otherwise, which differs from `qs`, which sends nothing under every format;
  - `indices` with `dots` writes `items[0].name`;
  - a nested array is flattened under `repeat` and written `k[][]=b` under `brackets`.
- **Review Focus 4, reworded.** For a default config the requests are semantically identical (the decoded pairs are equal), not byte-identical: a space is `%20` where it was `+`, and `!'()~` are now sent literally.
- **Fix round 1 (ruling OD-18).** Under the `brackets` array format, a `[]` name loses the brackets from its wire name only when its value is always an array. That is read from the resolved schema, so a `$ref` to an array component counts. A union counts only when every non-null variant is an array. Any other bracket-named parameter keeps its wire name exactly as the spec writes it, still with the `Parameter/NameHasBrackets` Note, so a string `ids[]` sends `ids[]=x`. `Parameter/MissingBrackets` uses the same reading. `positional_params` names a parameter as the spec writes it (`ids[]`) under every format. A bare `ids` beside an array `ids[]` under `brackets` gives two fields named `ids`, which the TypeScript writer refuses as `duplicateParamsField` (UNCONFIRMED corner).

**2026-11-07 (M2a task 52, M2-Q18, D79): acceptance 5's strict half does not apply to TypeScript.**
Acceptance 5 reads "in strict mode it raises the response-validation error". TypeScript has no runtime
validation (per-language surface above; F20 policy rule 5 and appendix D), so no strict mode exists to test
there. Only the lenient half is tested: a response missing a required field is the result as sent, with no
error (`f19-acceptance-5`). The strict half stays in the contract for the languages that validate; it is
tested when the first of them lands.

**2026-11-07 (M2a task 52): M2a status.** The conformance suite's `serialisation` row has thirteen scenarios
over two fixtures (`serialisation`, default formats; `serialisation-repeat-dots`, `repeat` and `dots`), and
all pass against the TypeScript target:
- **Acceptance 1 to 5.** `1-a` and `1-b` pin the exact raw query (`ids=a%2Cb&filter%5Bstatus%5D=open`, then
  `ids=a&ids=b&filter.status=open`). `2-a` and `2-b` pin an omitted and a `null` `nickname` in the body.
  `3-a` and `3-b` pin an unsent default and a sent `x-stainless-useDefault` default (`limit=10`). `4` returns
  an enum value outside the spec as sent. `5` is the lenient half only (above).
- **Beyond the acceptance list.** A boolean and an ISO 8601 date in a query; a `null` query value sent as
  `cursor=` beside an omitted `limit` that is not sent (PR-1, D80); a header parameter, overridden by a
  request-option header; an `x-stainless-const` field filled with no argument; an undeclared response
  field kept.
- **Formats.** `comma`, `repeat`, `indices` and `brackets` arrays and `brackets` and `dots` nesting are
  honoured (tasks 47 and 48); `indices` and `brackets` are proved by the runtime's own tests, not a fixture.
- **Header parameters** are written and sent (task 49). **Rulings.** M2-Q40 (task 51): a `readOnly` or
  `writeOnly` property of a shared declared model is one type, written optional. M2-Q46 (task 50): a schema-less
  JSON body becomes `unknown`, and a `content: application/json` query parameter is sent JSON-stringified.
- **Still refused or open.** A header or path parameter serialised with `content` is still refused
  (`contentSerialisedParameter`); only a query one is sent, JSON-stringified. Cookie parameters (phase 2), ruling R34's bodies (`jsonBodyWithoutFields` with
  properties beside `additionalProperties`; phase 2), and `pathParameterType` (a list or object path
  parameter, M2). Which of these Stainless supports is UNCONFIRMED (D38).

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass as the conformance scenarios `f19-acceptance-1-a` to `-5` (`serialisation` row); the strict half of acceptance 5 applies to a language that validates, which TypeScript does not (M2-Q18). Phase 2 and not holding the page: cookie parameters, ruling R34's bodies (`jsonBodyWithoutFields`), `pathParameterType`, `contentSerialisedParameter`, `headerParameterType` (OD-62) and the `+json` request body media type (OD-76).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- Default query `style` and `explode`: PARTIAL (R5 §9). The docs say comma and brackets. Python's base default is repeat and brackets in all four SDKs read (CF-PY `_qs.py:26-27`), which contradicts the docs (UNCONFIRMED); Go v1's enum zero value is comma (LI-GO and OA-GO `internal/apiquery/query.go`); TS writes the configured setting. No SDK reads per-parameter `style`/`explode`. Owner: settled by W3 per language; M5a (Python) and M5b (Go) rows.

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- Path, header and cookie parameters still refused (`pathParameterType`, `contentSerialisedParameter`, `headerParameterType`, cookie parameters) and the `+json` request media type: **phase 3.** No spec was paired with a generated SDK (live spec URLs return 404), and no bannered SDK read has a cookie parameter or a `+json` body. The refusals stay.

**2026-12-05 (M7 parity round 2, TypeScript; supersedes M2-Q38 in part): the vendored qs for non-primitive query parameters.**
TypeScript now vendors qs as `internal/qs` for an SDK with a non-primitive query parameter (an object, a map, a declared object model, an array of those, or a union with such a variant), and encodes that SDK's query strings through it as hypeman-ts `22f83f9d` does (`internal/utils/query.ts`: `qs.stringify(query, { arrayFormat })`). Every other SDK keeps the runtime's own encoder and carries no qs, byte for byte as before. The trigger is UNCONFIRMED (D38), an inference from three pins: hypeman has `deepObject` query parameters and ships qs; anthropic-sdk-typescript 0.85.0 and believe-typescript `e335bef3` have only primitive query parameters and ship none (believe's `src/internal/utils/query.ts` calls itself a re-implementation of `qs.stringify` for primitive types).
- **What ships.** `src/internal/qs/` (`formats.ts`, `index.ts`, `stringify.ts`, `types.ts`, `utils.ts`, and neoqs's
  BSD-3 `LICENSE.md` and its `README.md`, byte for byte as hypeman ships them, with no generated-file header), the qs
  encoder `runtime/src/internal/utils/query-qs.ts` written at `src/internal/utils/query.ts`, and its own test template
  `runtime/tests/stringifyQuery-qs.test.ts` written at `tests/stringifyQuery.test.ts`. The rule is
  `isQueryStringLibraryShipped`; a `content`-serialised (JSON string) query parameter does not count.
- **The encoder keeps the template's shape.** It keeps `QueryFormat`, `queryFormat` and its two `QueryFormatSlot`
  slots, and `stringifyQuery(query, format = queryFormat)`, so the client base and a form-encoded body call it
  unchanged. The array format goes to qs as it is; `nested_format: dots` is qs's `allowDots` (UNCONFIRMED: no pinned
  qs SDK sets it). The bytes differ from the runtime encoder's in qs's own ways: `!'()*` are percent-encoded, and an
  object inside an array is not refused. Four conformance fixtures now encode through qs, because each has the inline
  object query parameter `filter`: `serialisation`, `serialisation-plain`, `serialisation-plain-repeat-dots` and
  `serialisation-repeat-dots`; the two `-repeat-dots` ones exercise the UNCONFIRMED `allowDots` mapping, and their
  scenarios pass.
- **The port, and why it may be one.** The qs files are neoqs (BSD-3), not Stainless runtime code, so G20's
  never-copied rule does not apply to them, as for Go's vendored `encoding/json`
  ([F23, 2026-11-14](f23-go.md), `m5-go-plan-v1.md` task 447). `formats.ts`, `index.ts`, `types.ts`, the licence and
  the README are hypeman's; `formats.ts` gains one return type and `types.ts` writes `PropertyKey[]` for
  `Array<PropertyKey>`. `stringify.ts` and `utils.ts` are a typed port that keeps every exported name and signature the
  pin's `tests/qs/` import (`stringify`, `encode`, `StringifyOptions`, `combine`, `merge`, `is_buffer`,
  `assign_single_source`), passes those 116 tests on the pin's own toolchain (TypeScript 5.8.3), and meets the
  runtime's correctness lint (conventions §0) with no `@ts-ignore`. Stainless's edit, importing `isArray` from
  `../utils/values`, is replaced by qs's own `isArray` in `utils.ts`, so `internal/qs` reads nothing from the shared
  runtime and no file every SDK ships changes. `encode`'s optional parameters let it be passed as the
  `DefaultEncoder` it is, where the pin used `@ts-expect-error`. Corners that differ only on invalid input:
  `assign_single_source` returns a non-object target as it came, and a cycle check or `merge` key is read without
  throwing for a symbol or a primitive. The pin's `tests/qs/*` are not written into the SDK (they need `iconv-lite`).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**2027-01-01 (F46, TypeScript): an SDK whose query parameters are plain values alone refuses anything else.** isaacus-ts's own test
holds its encoder to throwing for a list, an object and a date; stainlex wrote them. The pins without an object query parameter
(AN 0.85.0, believe `e335bef3`, isaacus-ts `3c85fd30`) ship an encoder "for primitive types", and hypeman-ts, which has one, ships qs:
the same split as in the note of 2025-12-05. So such an SDK now ships `runtime/src/internal/utils/query-scalar.ts` at
`src/internal/utils/query.ts`, with its own test. The rule is `isScalarQueryEncoderShipped`, UNCONFIRMED (D38):
- It holds when every query parameter of every written method is a scalar, an enum, a constant, a union or a model of those, or one JSON
  string (`content`); an API with no query parameter at all counts.
- Not when there is a list of plain values, a value with no type, a form-urlencoded body or a websocket method, which all go through the
  same encoder: those SDKs keep the runtime's own, which writes lists and objects. No pin's test shows an API with a list.
- **What changes for a caller:** in such an SDK an undocumented list or object passed through `options.query` or `defaultQuery` now
  throws, as it does in the pins; it was sent before. Documented parameters are sent as they were.

Specs: `query-string-library.constant.spec.ts`, `query-string-library.acceptance.spec.ts` ("refuses an array, an object and a date").
