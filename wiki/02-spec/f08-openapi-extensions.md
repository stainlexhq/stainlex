---
id: F8
title: x-stainless-* OpenAPI extensions
status: built
area: core
phase: 1
depends_on: [F1, F6, F7]
stainless_keys: [x-stainless-override-schema, x-stainless-only]
open_in_later_phase:
  - criterion: `x-stainless-param: false`: no source
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F8 — `x-stainless-*` OpenAPI extensions

**Area: core · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. An **`x-stainless-*` extension** is a vendor key placed in the OpenAPI spec rather than in the
config. API teams use these keys to keep SDK decisions next to the schema they affect. This feature reads
every documented extension, validates where it is placed and what shape it has, and hands it to the
feature that acts on it. Stainless customers' specs already carry these keys. Stainlex must honour them
unchanged, because many customers cannot edit an upstream spec (P1).

**Must do**
- **Read every extension in the catalogue below**, at its documented placement only.
  - The same extension at an undocumented placement is a Warning naming the valid placements.
  - Extensions survive [transforms (F5)](f05-openapi-transforms.md), so a transform can add or remove
    them.
- **Config wins over spec.**
  - When config and an extension both configure the same thing, the config wins and a diagnostic is
    raised.
  - For methods, an extension on an already-configured operation is `Method/XStainlessAlreadyConfigured`
    (Warning).
  - The same `x-stainless-method` value on two operations is `Method/XStainlessDuplicate` (Warning).
  - A malformed value is `Method/XStainlessInvalidSyntax` (Warning) or `Method/XStainlessInvalid`
    (Error). Models get the matching `Model/XStainless*` codes.
- **Unknown extensions are never dropped silently (P1).** An `x-stainless-*` key that is not in the
  catalogue raises `Config/UndocumentedKey` (Warning, [F4](f04-diagnostics.md)) naming the key and the
  closest documented one. Stainlex's own extensions use the `x-stainlex-` prefix, and an unknown
  `x-stainlex-` key is treated the same way; there is no alias between the two prefixes (D186).
- **Foreign extensions are not read.** `x-fern-*` and `x-speakeasy-*` annotations are converted to
  config once, at import; `build` raises one `Import/ForeignAnnotationsUnread` Note per prefix with
  their count, so a spec that gains one later is never silently ignored (D186).
- **Strip extensions from emitted artefacts** that are not meant to carry them. The decorated spec of
  [F32](f32-openapi-target.md) keeps them only when configured to.

**Catalogue.** Placement and shape follow S1. The **Owner** column names the feature that acts on the
extension; it matches the [key mapping](../04-migration/key-mapping-extensions.md), which is canonical.

| Extension | Placement | Shape | Effect | Owner |
|---|---|---|---|---|
| `x-stainless-method` | Operation | `"res.sub.method"` / `"$client.x"`, or `{path, …method options}` | Binds the operation to a resource method from the spec side | [F6](f06-resources-and-methods.md) |
| `x-stainless-deprecation-message` | Operation, Schema | string | Message shown with `deprecated: true` | F6 (schema placement applied by [F7](f07-models-and-naming.md)) |
| `x-stainless-model` | Schema | `"res.model"` / `"$shared.x"`, or `{path}` | Declares a model from the spec side | F7 |
| `x-stainless-skip` | Schema | bool or language list | Skips generating the schema | F7 |
| `x-stainless-model-skip` | Schema | bool or language list | No named model; the type is still generated inline | F7 |
| `x-stainless-model-only` | Schema | language list | Generates the named model only in the listed languages | F7 |
| `x-stainless-override-schema` | Schema | Schema Object | Replaces the schema for generation only | F8 |
| `x-stainless-param` | Request-body schema, Parameter, a parameter's schema (erratum 40-R1) | `false` or a name string | `false`: no named params type; string: names it, or renames the parameter | F7 |
| `x-stainless-empty-object` | Schema, Parameter | bool | An empty object, not an unknown type | [F19](f19-serialisation-and-presence.md) |
| `x-stainless-any` | Schema | `true` | Accepts any JSON; silences the bare-`{}` note | F7 |
| `x-stainless-naming` | Schema (any, inline variants and array `items` included; erratum 33-R1) | language → category (e.g. `type_name`) → name | Per-language name override | F7 |
| `x-stainless-variantName` | `oneOf`/`anyOf` variant | string | Names a variant without making it a model | F7 |
| `x-stainless-renameMap` | Enum schema | new name → original value | Renames enum members, including non-identifier values | F7 |
| `x-stainless-const` | Single-value enum | bool | The value never widens; the SDK sets it automatically | F7 |
| `x-stainless-nominal` | Enum schema | bool | A distinct type rather than an alias (Go only today) | [F23](f23-go.md) |
| `x-stainless-enum-deprecations` | Enum schema | array parallel to `enum`: `false`, `true` or a message | Per-member deprecation | F7 |
| `x-stainless-pagination-property` | Property in a pagination scheme | `{purpose, from_header?, is_top_level_array?, required?}` | Assigns a pagination purpose | [F13](f13-pagination.md) |
| `x-stainless-useDefault` | Parameter (top-level) | bool | Sends the schema `default` when the caller omits the value | F19 |
| `x-stainless-soft-required` | Parameter | bool | Required in the signature, not enforced on the wire | F6 |
| `x-stainless-typescript-use-array-suffix` | Schema | `true` | Legacy: appends `Item` to a type used in an array (an inline item; on a declared model not honoured, erratum 33-R2) | [F21](f21-typescript.md) |
| `x-stainless-go-rename-response-model` | Schema | `true` | Keeps a model's earlier Go name once it appears in responses; advised by `Go/AddedParamsSuffix` (S9) | [F23](f23-go.md) |
| `x-stainless-only` | Media Type Object | language list | Restricts that content type to the listed languages | F8 |
| `x-stainless-snippets` | Operation | language → snippet | Hand-written snippets override the generated docs examples | [F36](f36-code-samples.md) |
| `x-stainless-examples` | Operation | `{title, request (per-language), response}` | Custom examples | [F45](f45-docs-site.md) |
| `x-stainless-terraform-configurability` | Property | `required`, `computed`, `optional`, `computed_optional` | Whether a Terraform user can set the attribute | [F29](f29-terraform.md) |
| `x-stainless-collection-type` | Array property | `list` (default) or `set` | Terraform collection kind | F29 |
| `x-stainless-terraform-always-send` | Property | bool | Always sent on update (computed attributes only) | F29 |
| `x-stainless-auth` | `security_schemes` entry | `{scheme_keyword?, disable_base64?}` | Auth prefix keyword and Basic encoding | [F11](f11-authentication.md) |
| `x-enum-descriptions` | Enum schema | array of strings | Member descriptions (not a Stainless-prefixed key) | F7 |

- S1 also has a Webhooks section, and it is empty.
- S1 documents no extension on security schemes or at the document root.
  - `x-stainless-auth` is documented only inside the config's `security_schemes` (S3).
  - Whether it is also read from `components.securitySchemes` is UNCONFIRMED. Stainlex reads it in both
    places, with config winning.
- **Two placements are widened beyond S1's table, from real usage (UNCONFIRMED, D38).** The Anthropic
  OpenAPI spec the parity gate uses (`test/parity/anthropic-0.85.0`, SDK 0.85.0) carries both:
  - `x-stainless-nominal` on `{const, description}` union variants: a `const` schema holds the enum
    and single-value-enum placements.
  - `x-stainless-pagination-property` on request query-parameter schemas: a parameter's schema holds
    the pagination-property placement. Any property also does, because the pagination scheme is in
    the config.
- **`Config/NotYetHonoured` for an extension follows F2's tiers by reach.** An extension on a node no
  generated target writes (nothing under a configured method's operation or a declared model, `$ref`s
  followed) is a Note. Only a reachable one takes the output-effect tier.

**Stainless behaviour honoured**
- The catalogue, placements and shapes come from S1. `x-enum-descriptions` comes from S11, and
  `x-stainless-go-rename-response-model` and the diagnostic codes from S9.
- S1's purpose list for `x-stainless-pagination-property` omits `has_next_page`, `max_per_page` and
  `previous_cursor_param`, which S3 lists. Stainlex accepts the union of the two lists.
- Reference: [OpenAPI extensions](../03-stainless-reference/openapi-extensions.md).

**Out of scope**
- The behaviour each extension triggers. That is specified on its owner's page.
- Extensions from other generators (`x-speakeasy-*`, `x-fern-*`). Importing them is not planned.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S1: https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S11: https://www.stainless.com/docs/openapi/requirements/, retrieved 2026-10-28.

**Acceptance**
1. A spec using every catalogue extension at its documented placement builds with no extension
   diagnostics, and each extension changes the output as its owner page specifies.
2. `x-stainless-method: accounts.list` on an operation that the config already binds raises exactly one
   `Method/XStainlessAlreadyConfigured`, and the config binding is used.
3. `x-stainless-modle` (a typo) raises a Warning suggesting `x-stainless-model`.
4. `x-stainless-skip: [go]` on a schema removes it from the Go SDK only.

**M1a status** (2026-11-01, `in-progress`). M1a task 14 built the catalogue, placement and shape
checks and acceptance 3; task 20 built acceptance 2 and the SDK-model half of acceptance 1, whose
output half waits on each owner (below). Every catalogued extension is now read into
an SDK-model field, the config winning where both set one (`OAS/ExtensionOverriddenByConfig` for
`x-stainless-auth`, `Model/DuplicateDefinition` for a model, `Method/XStainlessAlreadyConfigured`
for a method). The Go, Terraform, snippet and example fields are carried only ([D31](../06-decisions/decision-log-phase-1.md)).
A field that would change TypeScript output before its owner lands is refused by the TypeScript
writer: the auth keyword (F11), an empty object and a sent default (F19), and a request or success
response media type `x-stainless-only` keeps from TypeScript (owner F15 (M2): choosing another media
type needs a non-JSON encoder). The array suffix is read on any schema that is not a
declared model's: an inline array item is named its property's singular plus `Item`
(`Request.RequestItem`, erratum 33-R2, ruling R15). On a declared model, whose name the config
gives, its effect is UNCONFIRMED, so it is `Config/NotYetHonoured`. `x-stainless-naming` is read on
any schema and carried by the type, union variant or model built from it (M1b task 33). Each
schema's overrides have one carrier: the type built from it, else the union variant it is, else
none, and then they are `Config/NotYetHonoured`; this single-carrier rule is UNCONFIRMED (D38), since
only where an override may stand is researched (Q14). A
`typescript` `type_name` on a declared model renames it in TypeScript; every other TypeScript
override is refused, owner F7 (M2). An override nothing can carry, such as one on a string
property, is `Config/NotYetHonoured`: an Error for an entry of a generated target (`typescript`
today), else a Note. On an
operation it is `OAS/ExtensionMisplaced`, because no source places it there (erratum 33-R1,
ruling R14). A `type_name` is PascalCased with the SDK's casing, so
`custom_casings` and the initialisms win (UNCONFIRMED, M76).
`x-stainless-deprecation-message` is read on an operation, a declared model's schema, a property, a
union variant (M1b task 34, ruling R24) and a parameter's own schema other than a path parameter's
(M2a task 9); on an array item, a path parameter's schema, or a union entry the union collapses to, it
is `Config/NotYetHonoured`. A parameter written with `content` reads its first media type's schema as
its own (fix round 3). At each placement a message beside no `deprecated: true` is
`Schema/DeprecationMessageWithoutDeprecation` (Warning) and ignored. On an operation the method's
`deprecated` config wins over the spec; an alias keeps only its own config's deprecation, because how
Stainless treats an alias of a deprecated operation is UNCONFIRMED. The placement is honoured on every
operation and property node, including an operation no method binds and a property nothing reaches;
those are never read, so a message without `deprecated: true` there raises no warning, and no output
depends on them.
F13 (M1b task 43) reads `x-stainless-pagination-property` in a pagination scheme's `request` and
`response`: `purpose`, `from_header`, `is_top_level_array` and `required`. Decided under D38
(UNCONFIRMED):
- `x-stainless-method` must name a resource the config has (else `Method/XStainlessInvalid`, as for
  a model); its object form may not set `endpoint`, `to` or a `type` other than `http`;
- a config `x-stainless-auth` replaces the spec's as a whole block, not key by key;
- `x-stainless-snippets`, an example's `request` and `x-stainless-naming` accept the config's
  language names as keys;
- `x-stainless-terraform-always-send` beside `required` or `optional` is
  `Terraform/XStainlessAlwaysSendInvalid`; beside no configurability it is kept;
- `x-stainless-empty-object` makes a schema without a `type` an object; on a schema of another
  type (a 3.1 type list naming `object` is an object) it is `OAS/ExtensionShapeInvalid`; on a
  parameter whose schema `$ref`s a declared model the parameter keeps the model, and the reference
  sets `isEmptyObject` (M58, F19, M1b task 39), carried data no writer reads yet: the TypeScript writer
  writes the model by name. It writes a named empty interface, `<Parent>.<Property>`, for an inline
  empty object (erratum 39-R1);
- `x-stainless-useDefault` is honoured on a top-level query parameter (F19, M1b task 39): the default
  is checked against the parameter's type, and one that does not fit is `OAS/InvalidDefault` (Note)
  and ignored; `x-stainless-const` on a required or soft-required parameter is filled in by the SDK
  (F19, M1b task 39);
- a valid `x-stainless-override-schema` is scanned as the schema it replaces, so its own
  extensions are checked and honoured as if they stood on its owner; an extension beside it, or
  anywhere beneath the schema it replaces, is `OAS/ExtensionMisplaced` (generation never reads
  it), and an override that is not a schema object is `OAS/ExtensionShapeInvalid` and ignored;
- a `x-stainless-pagination-property` purpose must be one of the documented purposes; on a spec
  schema its other keys are `Config/NotYetHonoured` (Note), because stainlex reads them only in a
  pagination scheme; a component schema a parameter's schema `$ref`s holds the placement, as the
  parameter's own schema does;
- the Terraform extensions of an inline request-body property, which a body parameter cannot
  carry, are `Config/NotYetHonoured` (ruling M52);
- an `x-stainless-naming` category must be a snake_case name.

M1b task 40 reads `x-stainless-only` on the media types of an operation's success response (its first
`2xx` or `2XX` status, inline or through `components.responses`) into `IMethodModel.responseMediaTypes`;
on another response it stays `Config/NotYetHonoured`. A string `x-stainless-param` on a parameter, or
on a parameter's own schema, renames the parameter: Anthropic's spec writes `x-stainless-param: betas`
inside the `x-stainless-override-schema` of its `anthropic-beta` header's schema, and the published SDK
names the argument `betas` (erratum 40-R1, evidence AN). So the placement "a parameter's schema" is
added beside the Parameter Object. The Parameter Object's name wins over its schema's (UNCONFIRMED,
D38). The rename holds in the SDK model for every location; the TypeScript writer names the params field
or argument by it and sends the value under the wire name. Header parameters stay refused. A string on
the schema of a request body sent whole, when no other parameter makes a params object, names nothing,
so the SDK model reports it `Config/NotYetHonoured` (Error, owner F8 (M2)), as `x-stainless-param: false`
is everywhere.

Still to build:
- acceptance 4, which needs the Go target ([F23](f23-go.md));
- the behaviour each carried field triggers, on its owner's page (F11, F13, F19, F21, F23, F29, F36,
  F45), and the TypeScript naming overrides other than a model's `type_name` (F7, M2);
- the Go rename on a schema that is not a declared model, and the array suffix on a declared model;
- the model extensions on a schema that is not a declared model, and `x-stainless-param` as `false`
  (owner F8 (M2));
- the `x-stainless-pagination-property` keys other than `purpose` on a spec schema, and
  request-body Terraform attributes (F13, F29).

**M1b status** (2026-11-04, task 48, `in-progress`, ruling M74). Acceptance 2 and 3 pass. Acceptance 4
passes at the SDK-model level (`f8-acceptance-4`), the standard D31 sets for a criterion that needs
Go and the one F6 acceptance 4 is held to; it is re-checked on Go output with F23.
Acceptance 1's SDK-model half passes too. Its output half now holds in TypeScript for the extensions whose owners
M1b built: the auth keyword (F11, task 42), the pagination property in a scheme (F13, task 43), the
empty object, sent default and filled constant (F19, task 39), the array suffix on an inline item and
`x-stainless-naming` `type_name` (F21 and F7, task 33), and the deprecation message (task 34). What
holds F8 at `in-progress`, with its owner:
- acceptance 1's output half for the carried-only extensions, proven at the SDK-model level (D31)
  and re-checked on each target's output: Go ([F23](f23-go.md)), Terraform
  ([F29](f29-terraform.md)), snippets ([F36](f36-code-samples.md)) and examples
  ([F45](f45-docs-site.md));
- `x-stainless-param: false`, and a string `x-stainless-param` that names nothing: F8 (M2);
- the TypeScript naming overrides other than a declared model's `type_name`: F7 (M2);
- the M1a note's other items: the Go rename on a schema that is not a declared model, the array
  suffix on a declared model, the model extensions on a schema that is not a declared model, the
  `x-stainless-pagination-property` keys other than `purpose` on a spec schema (F13), and request-body
  Terraform attributes (F29).

**2026-11-06 (M2a task 9; D73, D82): skip and deprecation on referenced components.** The
Cloudflare benchmark's 60 `Config/NotYetHonoured` Errors for `x-stainless-skip` and
`x-stainless-deprecation-message` sat on component schemas reached by `$ref`, on `allOf` entries and on
one request body. Both extensions, and `x-stainless-model-skip` and `x-stainless-model-only` beside the
skip, are now read there:
- on a component schema that is no declared model, when every use is a property, a union variant or
  a query, header or cookie parameter's schema that `$ref`s it directly or as its lone `allOf` entry.
  The use takes the component's skip, united with its own, and its deprecation when it has none (F-3,
  confirmed for a skip and a deprecation on a property, on Cloudflare's SDK v7.3.0; "own wins", the
  set union and `only` handling are UNCONFIRMED). A component also used anywhere else (a response root,
  an array item, a request body, a path parameter, or the sole non-null entry of a union, which
  collapses to it) stays `Config/NotYetHonoured`; its property, variant and parameter uses still take
  it. A skip or deprecation written inline on such a collapsed entry is `Config/NotYetHonoured` too,
  because no variant is built from it (fix round 2). Under normalizer V1, a union component that a variant `$ref`s is merged into the enclosing union,
  so its skip and deprecation are reported `Config/NotYetHonoured` where they are written (fix round
  1). The `$ref` is followed one hop;
- on a parameter's own schema; a path parameter's skip that leaves typescript out, and its deprecation,
  stay not honoured, because no source says how a URL segment is left out, and whether TypeScript
  tags one depends on whether the config makes it positional. The model carries neither;
- as `x-stainless-skip: true` on an `allOf` entry of a schema that is no declared model, which skips
  the whole schema it composes, so the property using it is absent (ruling 9-a, overturning F-4, D82). The list form there stays not
  honoured;
- on a request body's own schema, united into each body field or the whole-body parameter (F-5,
  UNCONFIRMED: Cloudflare's one instance is a `terraform` skip, which changes no TypeScript).

The Cloudflare lint now raises none of the 60; the 14 `OAS/ExtensionMisplaced` Warnings naming the two
extensions (on operations and Parameter Objects) are unchanged.


**Note 2026-11-10** (M3 task 235). `x-stainless-param: false` and a string `x-stainless-param`
that names nothing are re-owned to F8 (phase 2). This replaces the "F8 (M2)" owner given above,
which is left as first written. The code already names that owner (`honoured-extensions.constant.ts`,
`endpoint-shape-report.service.ts`), and each stays `Config/NotYetHonoured`.
- `false`: the sources give its meaning, "no named params type" (S1;
  [OpenAPI extensions](../03-stainless-reference/openapi-extensions.md)). None of them shows the
  TypeScript form. [TypeScript output observed](../03-stainless-reference/typescript-output-observed.md)
  lists it under "Not observed (UNCONFIRMED)", and raw 09 §11 records that [EX] never showed it.
  Writing a form would mean inventing an output shape, so it waits for a reference SDK that uses it.
- A string that names nothing, on a request body sent whole with no other params-object
  parameter: no source describes it.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F6](f06-resources-and-methods.md), [F7](f07-models-and-naming.md)
**Applies:** [P1, P6](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, round 3, D86, ruling M74): status `built`.** Every criterion the page owns passes.
- Acceptance 1: `f8-acceptance-1` (`every-extension.acceptance.spec.ts`, the aggregate test and one per extension field): every catalogue extension at its placement gives no extension diagnostics and sets its model field. The TypeScript output half is built for the extensions whose owners landed in M1b (the M1b status note above).
- Acceptance 2: `f8-acceptance-2`. Acceptance 3: `f8-acceptance-3`. Acceptance 4: `f8-acceptance-4`, at the SDK-model level, the D31 standard; it is re-checked on Go output with F23 (phase 2), as F6 acceptance 4 is.
- Owned by phase 2 or by another feature, and not holding the page: the output half of the carried-only extensions on Go, Terraform, snippets and examples ([F23](f23-go.md), [F29](f29-terraform.md), [F36](f36-code-samples.md), [F45](f45-docs-site.md)); `x-stainless-param: false` and a string `x-stainless-param` that names nothing, F8 (phase 2, task 235 note above); the TypeScript naming overrides other than a declared model's `type_name`, F7 (phase 2); the Go rename, the array suffix on a declared model and the model extensions on a schema that is no declared model; `x-stainless-pagination-property` keys other than `purpose` (F13, phase 2, D86); request-body Terraform attributes (F29).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `x-stainless-param` string form: EVIDENCE FOUND (R5 §7; CF-SPEC `R2 Bucket.json` line 5620 with CF-TS `r2/buckets/buckets.ts:203-209`, `storage_class` sent as header `cf-r2-storage-class`). A string on a nested schema property does not rename a header argument. Owner: M5c build row.
- `x-stainless-param: false`: NO SOURCE (R5 §7). Owner: phase 3.

**2026-11-10 (M5c task 498): the string form is built.** The R2 header parameters carry the string on the parameter's own schema (`cf-r2-storage-class`: `allOf` of the storage-class component, with `x-stainless-param: storage_class`). The SDK model already read that placement (erratum 40-R1), and the TypeScript writer writes it: the params field is `storage_class` and the header goes out as `cf-r2-storage-class`, as CF-TS `r2/buckets/buckets.ts:203-209` shows. Task 498 pins it with `x-stainless-param-header.acceptance.spec.ts`. The same spec's other R2 header, `cf-r2-jurisdiction`, takes the string through a `$ref` to a component schema (`r2_jurisdiction`); that placement is still `OAS/ExtensionMisplaced` and the header keeps its wire name, because no source here shows the SDK name for it (UNCONFIRMED, D38). `x-stainless-param: false` stays `Config/NotYetHonoured`, owner phase 3.

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**2026-12-25 (M8 task 721, D174): `x-stainless-snippets` and `x-stainless-examples` take effect.** The two fields are no longer carried only: SDKJSON (`@stainlex/sdk-json`, task 718, D172) writes a method's `x-stainless-snippets` entry verbatim as `snippets['<language>.default'][path].default`, in place of the generated snippet, and each `x-stainless-examples` entry adds `custom:<name>` to every language its `request` names and, when it shows a `response`, to `snippetResponses.http[path]`; `<name>` is the title, else `Example <n>` (U-5, UNCONFIRMED). SDKJSON is built only when a writer needs it (task 720), so no SDK's output changes. Proof: `packages/sdk-json/src/services/sdk-json.acceptance.spec.ts`.
