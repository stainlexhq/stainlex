---
id: F7
title: Models, naming and normalisation
status: built
area: core
phase: 1
depends_on: [F1, F3, F5]
stainless_keys: ["resources.*.models", "resources.*.models.*.type", "resources.*.models.*.openapi_uri", "resources.*.models.*.deduplicate", "resources.*.models.*.force_generation", "resources.*.models.*.force_params_generation", "resources.*.models.*.param_model", "resources.*.models.*.skip", "resources.*.models.*.only", "resources.*.models.*.deprecated", "resources.*.models.*.to", "resources.*.use_namespace_in_type_names", custom_casings, constants, constants.package, settings.normalizer, prefer_title_over_refnames, settings.prefer_title_over_refnames, settings.suggest_all_potential_models, "custom_casings.*", "custom_casings.*.initialism", "custom_casings.*.snake", "custom_casings.*.pascal", "custom_casings.*.capital", "custom_casings.*.camel", "custom_casings.*.singular", "custom_casings.*.plural", "resources.$shared", "resources.*.models.*", x-stainless-model, x-stainless-model.path, x-stainless-skip, x-stainless-model-skip, x-stainless-model-only, x-stainless-param, x-stainless-any, x-stainless-naming, "x-stainless-naming.*.type_name", x-stainless-variantName, x-stainless-renameMap, x-stainless-const, x-stainless-enum-deprecations, x-enum-descriptions, "settings.sort_schema_properties"]
open_in_later_phase:
  - criterion: `batch-params-type-reuse` (100 rows): one instance, and the same SDK writes it inline in beta
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
  - criterion: `X`/`XParam` (40 rows): Anthropic and Cloudflare contradict each other, so no both-sided rule is built
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
  - criterion: `param_model` and `force_params_generation`: no source
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F7 — Models, naming and normalisation

**Area: core · Phase 1 · Stainless parity: full (v1 naming parity is the main risk)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. The **normalizer** is the stage that names every schema, deduplicates shared shapes, resolves
unions and discriminators, and applies casing rules. It runs after [transforms (F5)](f05-openapi-transforms.md).
Type names are the largest part of an SDK's **public surface**, so this feature is where
[P2](../01-principles/principles.md) is won or lost. A Stainless customer's regenerated SDK must keep
every type name it had ([output parity](../04-migration/output-parity.md)).

**Must do**
- **Declared models.** `resources.<r>.models.<name>` binds a name to one schema. Every method that uses
  the schema then shares that one type, instead of each getting its own inline copy.
  - The value is a schema string: `"#/components/schemas/Card"`, the bare `Card`, or a JSONPath/JMESPath
    query that matches exactly one schema. Stainlex does not honour a JMESPath query yet: a value that
    names no component schema and holds `.`, `[` or `|` is `Config/NotYetHonoured` (Error). How
    Stainless tells a JMESPath value from a bare name is UNCONFIRMED (erratum 33-R3).
  - Alternatively, the value is a model object with `openapi_uri` (required), `deduplicate`,
    `force_generation` (default false), `force_params_generation`, `param_model`, `skip`, `only` and
    `deprecated`.
  - `skip` and `only` resolve as a resource's and a method's do (F6, D47): `skip` wins over `only`, and
    `Unsupported/SkipAndOnly` (Warning) is raised where both are set. The model's schema carries them too,
    as `x-stainless-skip`, `x-stainless-model-skip` and `x-stainless-model-only`; the config's and the
    schema's together give one inclusion, so a model whose config sets `only` and whose schema sets a
    skip is excluded by the skip alone. How Stainless combines a config key with a schema extension is
    UNCONFIRMED: stainlex adds the skips and intersects the `only` lists, then applies the one rule.
    The warning is raised at each place that sets both keys (the config entry, the schema), or at the
    config entry when each sets one. The same three extensions on a property or a union variant
    exclude it from the listed targets. TypeScript omits an excluded property, body field or variant
    from its types, params types and test values, and keeps one that only other targets skip (for
    example Anthropic's `anyOf` variants skipped for `go` and `cli`). A union all of whose variants
    TypeScript omits is refused as an unwritable shape (owner F7, M2); what Stainless writes then is
    UNCONFIRMED.
  - `deprecated` is a message or a per-language map; the map's `default` is the message of every
    language it does not list, and a map with no `default` deprecates only the languages it lists
    (UNCONFIRMED, D38). The config wins over the schema's `deprecated: true` and its
    `x-stainless-deprecation-message`. The same schema keys deprecate a property and a union
    variant. TypeScript writes `@deprecated <message>` on a deprecated property and a union variant
    writes nothing, both observed in Anthropic's SDK ([TypeScript output observed](../03-stainless-reference/typescript-output-observed.md)).
    The `@deprecated` form on a model is UNCONFIRMED: no model is observed deprecated, so stainlex
    follows the property's form, with the `typescript` entry's message, else the default. Writing the
    description before the tag on a model property is UNCONFIRMED too (M1b task 34).
  - `$shared` models are for types used across resources ([F6](f06-resources-and-methods.md)).
  - A declared model covers only the `$ref`s to its schema. An inline copy of the schema is an inline
    type with its inferred name, unless the model's `deduplicate` lists it (erratum 33-R3(1), ruling
    R8; Stainless's config reference).
- **Alias models.** `type: alias, to: <resource>.<model>` re-exports a model under a second name, and
  the target may be in another resource. Targets that cannot express an alias raise their own code, such
  as `Java/UnsupportedAliasModel` (Error).
- **Deduplication.**
  - `deduplicate` lists schemas that render as this model even when they are not `$ref`-identical.
    Stainlex reads an entry as a reference (`#/components/schemas/LegacyAccount`, or the JSON pointer
    of an inline copy) or as a bare schema name; both forms are UNCONFIRMED (ruling R9). The schema it
    names renders as the model at every `$ref` to it and where it is written inline; a copy it does
    not list keeps its own type. An entry is looked up without following a `$ref`. A JSONPath or
    JMESPath entry, a schema entry whose node is itself a `$ref` (its fix names the target when the
    target is a schema) and an alias's entry are `Config/NotYetHonoured` (Error); an entry that names
    nothing, or a node that is not at a schema's place even when it is a `$ref`, is `Model/NotFound`
    (Error); none of them is read (M1b task 36, ruling T36-a). An entry's fragment is
    percent-decoded once (M1b final fix wave). Two models that cover one schema, by their own
    reference or a `deduplicate` entry, are `Model/DuplicateDefinition`, and the first holds the
    schema's uses.
  - `force_generation` emits a model no endpoint uses.
  - `force_params_generation` does the same for the params form. It is read into the SDK model
    (`isParamsForced`); no target writes a params form of a model yet, so TypeScript output does not
    change (research follow-up 36-R1, M1b task 36).
  - `param_model: <resource>.<model>` links a response model to its params counterpart and generates
    conversion helpers.
- **Recommendations, not silent sharing.**
  - A structurally repeated schema that is not declared raises `Model/Recommended` (Note).
  - `settings.suggest_all_potential_models: true` widens the set of candidates reported: every
    schema that could be a model, not only repeated ones, still as a Note (erratum 36-R2). Stainlex
    recommends each undeclared component schema that at least one method uses, where the default needs
    three; which schemas Stainless counts as candidates is UNCONFIRMED (M1b task 36).
  - Name conflicts are diagnosed:
    - `Model/DuplicateName` (Error)
    - `Model/GeneratedNameClash` (Error)
    - `Name/Collision` (Warning, a fallback name is used)
    - `Schema/PropertyNameCollision` (Error)
- **Inferred names.**
  - Undeclared request and response types are named from their position:
    - resource path + method + role (params, response)
    - nested types under their parent
  - The exact Stainless derivation is UNCONFIRMED. It is observed in generated `api.md` files, e.g.
    `CompletionCreateParams`.
  - `standalone_api: true` drops the ancestors' names from a resource's type names and keeps its own,
    even under `use_namespace_in_type_names: true`, as Isaacus's `UniversalCreateParams` shows
    (erratum 33-R3(3), ruling R16; UNCONFIRMED, since the config reference's Go example seems to
    disagree).
  - `use_namespace_in_type_names` controls ancestor prefixes on params and unnamed response types.
  - When no name can be inferred, a placeholder is used and `Schema/CannotInferName` (Warning) is
    raised.
- **Unions and composition.**
  - `oneOf` and `anyOf` both become a union.
  - `discriminator.propertyName` selects the variant at runtime. A variant missing the property raises
    `Schema/DiscriminatedUnionVariantMissingProperty` (Warning).
  - `allOf` flattens into one object unless an entry is a `$ref` model, in which case that model is used
    for composition.
  - Variant names come from the declared model's name, then `x-stainless-variantName`, then (from
    edition `2026-02-23`) the schema `title`, then the components name, then `UnionVariant<n>` from 0
    (the order is confirmed by the editions reference; the spelling of a derived name is UNCONFIRMED).
    A title is PascalCased word by word, so `CustomerPOBox` is `CustomerPoBox`.
  - A union variant that is an inline object is declared as a member of its parent's namespace, named
    for the variant: `Parent.Card | Parent.Bank`, as openai-node's `Custom.Text | Custom.Grammar`. It
    is not written in place (preflight ruling R13, erratum 27-R2). A variant that is a `$ref` is
    written as its model or inline type. A union of string literals and the string primitive writes
    the literals first and `(string & {})` last.
  - Under normalizer V1 a variant that `$ref`s a union contributes that union's variants to the
    enclosing union, and `Schema/NormalizerV1Difference` names V2, which keeps the reference. The
    difference kind is `inconsistentSimplification`, pinned and UNCONFIRMED (M75).
  - Top-level `prefer_title_over_refnames: false` restores ref-name-first. The same key under
    `settings` is honoured too, with `Migration/AmbiguousPlacement` (Note), because the Stainless docs
    never stated its section; the top-level value wins if both are set.
  - Unnameable variants raise `Schema/CannotInferUnionVariantName` (Warning).
- **Recursion.** A recursive schema must be a declared model. Otherwise it raises
  `Schema/RecursiveMustBeModel` (Error).
- **Enums are open** and are covered at runtime by [F19](f19-serialisation-and-presence.md).
  - `x-stainless-renameMap` renames members.
  - `x-stainless-const` marks a single-value enum that the SDK fills in automatically.
  - `x-enum-descriptions` documents members.
  - Inconsistent member types raise `Schema/InconsistentEnumMembers` (Error).
- **Casing.**
  - Config names are snake_case. Each target writer converts them to its language's casings.
  - `custom_casings.<word>` overrides one word, in one of three forms:
    - `{initialism: true|false}`. `false` removes a default initialism.
    - `{snake, pascal, capital, camel}`.
    - `{singular, plural}`.
  - The default initialism set is the documented one: 3ds, ach, acl, ai, api, ats, cpu, crm, db, dns,
    e2e, eeoc, gb, gpu, hd, hris, html, http, https, id, ip, iso, jsonl, kb, kyb, kyc, lfs, mb, mp3, mp4,
    nft, saml, sdk, sku, sms, ss, ssh, sso, url.
- **Normalizer versions.**
  - Two normalizers are implemented: **v1**, and **v2** from edition `2026-05-06`.
  - v2 shares `$ref`'d types instead of duplicating them, and fixes several v1 bugs.
  - `settings.normalizer: v1` keeps v1 under the newer edition.
  - The full list of v1/v2 differences is UNCONFIRMED.
  - Reproducing v1 exactly is required for migrating existing customers, who are on the older editions.
    The method is reverse-engineering from published SDKs, checked by
    [output parity](../04-migration/output-parity.md). Parity is judged on the public surface ([D15](../06-decisions/decision-log.md)).
- **Constants.**
  - `constants.package` exports named values from the root package.
  - This works in Python and TypeScript only. Other targets raise a Note that the constant was not
    emitted.
- **Determinism (P3).** The name of a type depends only on the spec, the config and the edition. It
  never depends on traversal order or hash order.

**Builder's rulings (M1a task 16, D38).** Each is UNCONFIRMED until a Stainless source settles it.
- ~~Moving a schema between `$ref` and inline never renames it.~~ Superseded by erratum 33-R3(1): a
  model covers only `$ref`s to its schema (M14 superseded; `deduplicate` lists copies, M1b task 36).
- Without `use_namespace_in_type_names: true`, only a resource's own name prefixes its inferred types, as in
  Anthropic's `BatchCreateParams` for `messages.batches`.
- A `Name/Collision` fallback appends the next free number from 2 (`AccountCreateParams2`).
- The `Schema/CannotInferName` placeholder is `Unnamed<Role>` (`UnnamedParams`, `UnnamedResponse`).
- A nested type is named for the property that holds it, under its parent (`AccountCreateParams.Address` in
  TypeScript); an array property's item is named for the property's singular (`scopes` gives `Scope`, as
  OpenAI's `ChatCompletion.Choice`). A map stays inline. An array response's inline item is
  `<Response>Item`, a member of the response type (Cloudflare's
  `ScanBulkCreateResponse.ScanBulkCreateResponseItem`; erratum 33-R3(2), superseding M30 in part), and
  an inline object in a union is a member named for its variant (erratum 27-R2).
- A nested name a sibling or an ancestor already has gets the same numbered fallback, with `Name/Collision`
  (`scope` and `scopes` give `Scope` and `Scope2`; an `address` inside model `Address` gives `Address2`).
  So does a nested name equal to a global type the writer names in members (TypeScript's `Array`, `Record`).

**Builder's rulings (M1a task 17, D34, D38, D42).** The normalizers. Each is UNCONFIRMED until a Stainless
source settles it.
- Six V1/V2 differences are listed (the editions reference's six fixes, retrieved 2026-11-01). Two are
  pinned. The other four have no source showing what output they change, so V1 and V2 behave alike for
  them: changed meaning, inconsistent simplification, dropped intersection members and orphaned
  diagnostic locations.
- **Duplicated inlined types.** V1 writes a `$ref`'d component schema that is not a model as its own inline
  type at each use, and raises `Schema/NormalizerV1Difference` there. V2 writes one shared type named
  after the schema (PascalCased), declared under `$shared`, and uses it at every use. A single use counts
  too, because the reference says V2 "always" uses shared references.
  - Only an object schema with properties is shared. The root of a method's params or response type is
    never shared, so it keeps its inferred name, and neither is an `allOf` entry, which is merged.
    Union variants stay inline.
  - A clash gets the numbered fallback, with `Name/Collision`.
- **Generic metadata wins.** V1 documents a property written `anyOf: [{$ref}, {type: null}]` with the
  referenced schema's description, and raises `Schema/NormalizerV1Difference` when the property's own
  description differs. V2 keeps the property's own. Under both normalizers, a property written
  `{$ref, description}` keeps its own description, and a reference with no description takes the
  referenced one.
  - Source: the Anthropic 0.85.0 SDK, which is V1 output. `ModelInfo.capabilities`, `Message.container`
    and `Message.stop_details` show the referenced schema's description, and `ModelCapabilities.batch`
    shows its own.
- While V2 is on, `Config/NormalizerV2Unverified` (Warning, D34) is raised once, at the edition key.
- A plain-string `custom_casings` entry is the term's PascalCase and Capital Words spelling.
- Every declared model is still written whether or not an endpoint uses it, so `force_generation` changes
  no TypeScript output yet.

**Stainless behaviour honoured**
- The model, alias, casing and constants keys come from S3.
- The model guidance (one per resource, consider a model at 3+ uses) comes from S15.
- The union and `allOf` rules come from S11, the edition switches from S10 and the codes from S9.
- `prefer_title_over_refnames` is top-level (S10). It is not in the config reference, which raw 01 noted
  ([raw 01 §2](../99-method/raw/01-config-schema.md)).
- Reference: [config reference](../03-stainless-reference/config-reference.md),
  [editions](../03-stainless-reference/editions.md).

**Out of scope**
- Per-language reserved-word renames such as `Python/NameNotAllowed`. Each target page specifies its own.
- Spec-side naming extensions, which are catalogued in [F8](f08-openapi-extensions.md). This page only
  consumes them.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S10: https://www.stainless.com/docs/reference/editions/, retrieved 2026-10-28.
- S11: https://www.stainless.com/docs/openapi/requirements/, retrieved 2026-10-28.
- S15: https://www.stainless.com/docs/sdks/configure/, retrieved 2026-10-28.

**Acceptance**
1. Declaring `accounts.models.account: Account` makes `retrieve`, `create` and `list` all return the
   same `Account` type in every target.
2. A declared model covers only `$ref`s to its schema: inlining `Account` in the spec, with no config
   change, gives each inline copy its inferred name (`AccountRetrieveResponse`, and
   `AccountListResponse.AccountListResponseItem` for the list's item). Listing a copy in the model's
   `deduplicate` renders it as `Account` again (M1b task 36). This replaces
   "byte-identical output", which rested on ruling M14 (erratum 33-R3(1)).
3. `custom_casings: {acme: {pascal: ACME}}` renders `AcmeClient` as `ACMEClient`.
4. A union whose variants carry `title: Card` and `title: Bank` gets variants named `Card` and `Bank`
   under edition `2026-02-23`, and the ref names under `prefer_title_over_refnames: false`.
5. For three published Stainless SDKs on edition `2025-10-08`, stainlex's v1 normalizer reproduces every
   exported type name listed in their `api.md`. In M1 this is checked two ways
   ([M1 design §9](../07-implementation/phase-1/m1-design-v1.md)):
   - on the synthetic fixture `test/fixtures/acme/m1/`, whose exported type names equal the committed
     list `exported-type-names.json`, each row naming the F7 rule it comes from;
   - on Anthropic's `api.md`, as the parity case `surface.api-md-type-names` (M1b).

**M1a status** (2026-11-02, `in-progress`). M1a tasks 15–17 built the type references (primitives,
objects, arrays, unions, enums and constants), declared, shared, alias and `x-stainless-model` models,
inferred and nested names, `custom_casings`, title versus ref naming, and normalizers V1 and V2.
Acceptance 1, 3 and 4 pass as tests named `f7-acceptance-N`, and so does acceptance 5's synthetic
half. Both halves of acceptance 2 pass as `f7-acceptance-2` tests: the inferred names since M1b task
33, and `deduplicate` listing the three inline copies since M1b task 36. The
synthetic fixture builds with its `stainless.buildable.yml`; its `stainless.yml` also binds shapes
TypeScript writes only from M1b, for the M1a end-to-end test. Still to build:
- acceptance 5's parity half, Anthropic's `api.md` names (`surface.api-md-type-names`, M1b);
- in TypeScript, unions and enums ([F21](f21-typescript.md)) and properties beside
  `additionalProperties` (D41), M1b; until then the writer refuses each with
  `Unsupported/NotYetWritten`. M1b task 33 honours a declared model's `x-stainless-naming`
  `typescript` `type_name`, which renames the model at every use; any other TypeScript override is
  refused until M2. The `type_name` is PascalCased with the SDK's casing, as every type name is,
  so `custom_casings` and the initialisms win (`api` is `API`; UNCONFIRMED, M76 and Q14, "config
  wins"). Within one word only the first letter is re-cased (`iOSDevice` is `IOSDevice`);
- models declared under a subresource are read (M1b task 31, superseding rulings M41 and M43), at any
  depth, named by their config key with no ancestor prefix. Only `<resource>.<model>` is cited for an
  alias `to`, a `param_model` and an `x-stainless-model` path: `$resource.$model` for `to` and
  `param_model` in the [config reference for resources](../03-stainless-reference/config-reference-resources.md),
  and a dotted `resource.model` for `x-stainless-model` in the
  [extensions reference](../03-stainless-reference/openapi-extensions.md), each citing its Stainless
  page with its retrieval date. The nested spelling `<resource>.<subresource>.<model>` that stainlex
  accepts for all three appears in neither, so it is UNCONFIRMED (D38, ruling T31-a/b);
- the four V1/V2 differences that no source pins yet (task 17's rulings above).

**M1b status** (2026-11-04, task 48, `in-progress`, ruling M74). All five acceptance criteria pass, acceptance 5 the two
ways M1 checks it (phase 1 plan errata): its parity half passes as the parity case `surface.api-md-type-names` (task 45), and the
synthetic fixture now builds from its own `stainless.yml`: task 48 removed `stainless.buildable.yml`
(ruling R28). M1b wrote in TypeScript what the M1a note left: enums and unions (tasks 26 and 27),
properties beside `additionalProperties` (task 30), models under sub-resources (task 31), a declared
model's `type_name` (task 33), deprecation and target inclusion (tasks 34 and 35), and `deduplicate`
(task 36). A declared model whose schema collapses to another declared model (a lone `allOf` part, or
an `anyOf` of the model and `null`) is written as a type alias of it, `export type OnlyCard = Card`
(task 48; UNCONFIRMED, D38, [Q33](../06-decisions/open-questions.md)). What holds F7 at `in-progress`, each owned by F7 for M2
([pending work](../05-roadmap/pending-work.md) §2):
- the TypeScript naming overrides other than a declared model's `type_name` (`namingOverride`);
- a union all of whose variants TypeScript omits (`emptyUnion`);
- `param_model`'s conversion helpers: TypeScript swaps in the params model at request positions
  (task 29) but writes no helper, and no TypeScript form is observed
  ([Q29](../06-decisions/open-questions.md));
- a params form for `force_params_generation`, which is read and writes nothing (36-R1).

The four V1/V2 differences no source pins stay as task 17 ruled (Q11, M75).

**M1b close, review** (2026-11-04, task 48 fix round 1). The alias form for a lone `allOf` part is a
choice for the user ([Q33](../06-decisions/open-questions.md)): an `allOf` with a model entry is
observed as `interface X extends Model`, so `interface OnlyCard extends Card {}` is the other
candidate. An `anyOf` of a model and `null` stays `Card | null`. Two declared models whose aliases lead
back to each other are refused as `aliasCycle`, owner F21 (M2).

**2026-11-06 (M2a task 9; D73, D82): referenced skips and deprecations.** A property or union variant
that `$ref`s a component schema that is no declared model, directly or as its lone `allOf` entry, takes
the component's `x-stainless-skip` (and model skip and only) and its deprecation, as
[F8](f08-openapi-extensions.md) records; a declared model still carries its own, so a union member that
names one writes no tag (Cloudflare's `SettingsAPI.Mirage`). An `allOf` entry with
`x-stainless-skip: true` excludes the property or variant using that composition from every target
(ruling 9-a): Cloudflare's `ServiceToken` has no `created_at`, `updated_at` or `last_seen_at`, while
`expires_at`, a direct `$ref` to the same timestamp, is kept.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F3](f03-editions.md), [F5](f05-openapi-transforms.md)
**Applies:** [P2, P3, P6, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-05 (D2, T2 and fix rounds 1 and 2): keywords beside a lone `allOf`.** The scalar keywords
beside a lone `allOf` entry apply to the entry's type, the strictest of each bound winning
(`mergeStrictestConstraints`, the one copy of that rule). A `pattern` or `format` beside an entry that
has a different one, and a scalar keyword beside a declared model or shared type, are not applied and
raise the stainlex-only Warning `Schema/SiblingKeywordNotApplied` ([F4](f04-diagnostics.md), owner F7).
A `required` beside a lone `allOf` of a declared model leaves a declared model that is that `allOf`
the alias of D56 (`type X = Model`, `type X = Model | null` when nullable, `aliasCycle` as before); only
its generated test values fill the required names. All are stainlex's own readings, UNCONFIRMED
against Stainless.

**2026-11-05 (D3, T8a and D2-e): union exclusivity and required-only alternatives.** A union carries
`isExclusive`: `true` for a `oneOf`, `false` for an `anyOf`. A union normalizer V1 merges a `$ref`'d
union into is exclusive when either union is, the stricter reading, so a value that satisfies it
satisfies the spec as written. A `oneOf` or `anyOf` whose every entry is an untyped `{required: [...]}`
(no `type`), beside an object's fields or as an `allOf` entry, adds no union part: the object keeps
its properties and its type has no `& (unknown | unknown)`; the sets are carried as
`objectConstraints.requiredAlternatives` (T5). An entry with `type: object` is still typed as an object
variant and merged, so no written type changes. Both are stainlex's own readings, UNCONFIRMED against
Stainless. The types change no written output; before D2-e such an object blocked the target as an
`unsatisfiableComposition`.

**2026-11-05 (D3 fix round 1, I3): closed objects.** An object type and a model definition carry
`isClosed`: `true` when `additionalProperties: false` is on its own schema or on an `allOf` entry merged
into it. Such an entry closes the object to its own names, so at least to the names `properties`
lists, which is the reading a test value is judged by. No written type changes. Stainlex's own reading,
UNCONFIRMED against Stainless; the name `isClosed` is provisional.

**2026-11-06 (D5, T18; user ruling 2026-11-06): fields beside `type: string`.** A schema with `type: string`
that also lists `properties` or `additionalProperties` follows its `type`: it is typed, sent and tested
as a string, never as an object. Each ignored keyword raises the stainlex-only Warning
`Schema/KeywordIgnoredForType` ([F4](f04-diagnostics.md)), naming the keyword and the type. The benchmark
has one such schema (load-balancer pools `PATCH`). Other keyword and type pairs are not checked: no evidence
for them. The rule is stainlex's own, UNCONFIRMED against Stainless.

**2026-11-08 (M2c task 116, status note): `namingOverride` is re-owned to F7 (phase 2); `emptyUnion` is deleted.**
- A `typescript` entry of `x-stainless-naming` on a schema TypeScript writes inline, a non-`type_name` category on
  a declared model, or a `type_name` that clashes with another written name stays refused as `namingOverride`.
  No source shows its effect (erratum 33-R1), so the owner is F7 (phase 2), not M2. UNCONFIRMED (D38).
- This supersedes the list above that names `emptyUnion` as refused. A union whose every variant TypeScript omits
  is not refused: its holder is omitted from the written model as an excluded member is, and the kind is gone. No
  observed instance exists.
- `paramVariantTypeNameClash` (F7, phase 2, OD-58.2) is unchanged.

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass (`f7-acceptance-1` to `-5`, with `surface.api-md-type-names` for 5). Re-owned to phase 2 and not holding the page (ruling M74, D86): `param_model` conversion helpers and `force_params_generation` (no TypeScript form is sourced, Q29, 36-R1), `namingOverride` and `paramVariantTypeNameClash` (task 116, OD-58.2).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `paginated-response-naming` (39 rows): EVIDENCE FOUND in four SDKs (corrected 2026-11-11: the page-class rule holds in three, AN, LI and CF; OA's alias ends in `Page`, see the M5 task 493 note below) (R4 §3; AN `models.ts:55`, `beta/skills/skills.ts:132`; LI `disputes-v2.ts:29`; OA `audit-logs.ts:38`; CF `bgp-prefixes.ts:154`). The page alias is the item name pluralised plus the page class; an inferred item is `<Method>Response`. Owner: M5c build row; the exception cases rest on few instances and stay provisional.
- Per-resource method-name scope (388 rows): EVIDENCE FOUND (R4 §7; AN `MessageCreateParams` in `messages/messages.ts:2662` and `beta/messages/messages.ts:3531`; CF `zones/settings.ts:1566,2331` for the one numbered case). Names are scoped per resource, and a numbered fallback appears only between siblings of one parent. This contradicts D38's SDK-wide name set. Owner: M5c build row with its own mini-design, which amends D38; gate on the Cloudflare benchmark.
- `batch-params-type-reuse` (100 rows): PARTIAL (R4 §1). One instance (AN `messages/batches.ts:375`); the same SDK writes it inline in beta (`beta/messages/batches.ts:445`), so the rule is not recoverable. Owner: phase 3.
- `X`/`XParam` (40 rows): PARTIAL, with a contradiction (R4 §2). One schema used on both sides gives a Param twin in CF (`policies.ts:893,910`) and none in AN. Nobody should build "both-sided means Param". Owner: phase 3.
- `param_model` and `force_params_generation`: NO SOURCE (R4 §4). Owner: phase 3.
- `nested-deprecated-model-alias` (2 rows): hand-written, not generator output (R4 §5; AN `messages.ts:2521-2528`, added by human commit b88834fc, #706). Moved to [F37](f37-custom-code-preservation.md); dropped from F7.

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- `namingOverride` and `paramVariantTypeNameClash`: **phase 3.** No generated output paired with a spec shows either (the M4 task 308 reads cover method-name scope and paginated naming, not these). The refusals stay.

**2026-11-10 (M5 task 493): paginated response naming built (TypeScript).** The R4 evidence above is honoured. A paginated method declares no list body: an inline item takes the method's inferred response name (`SkillListResponse`) with its nested objects under it (`SkillListResponse.Source`), and a declared-model item keeps its model. The page alias is the plural of the item name, then the page class (`SkillListResponsesPageCursor`, `ModelInfosPage`, `DisputeV2sCursorPage`, `BGPPrefixesSinglePage`). Against Anthropic 0.85.0 the 39 `paginated-response-naming` rows close: 37 leave the list and 2 (`FileListResponse`) move to `response-model-name-uses`, the real config's `FileMetadata` giving that name. The exception cases stay provisional, and the Cloudflare benchmark has no name expectation to update. **Correction (fix round 1):** the page-class rule rests on three SDKs (AN, LI, CF), not the four R4 §3 lists. OpenAI is an observed exception: its pinned source (cf810ed5) ends the alias in `Page` whatever the class (`audit-logs.ts:38` `AuditLogListResponsesPage = ConversationCursorPage<...>`, `batches.ts:56` `BatchesPage = CursorPage<Batch>`); the cause (a config option or the generator vintage) is UNCONFIRMED, and stainlex follows the three SDKs that agree.

**2026-11-11 (M5 task 492, D38 amended by ON-24): the per-resource method-name scope built.** An inferred
method type name (params, response, stream event and split params) must be free only in its method's two
resource families: its resource's parent's family and its resource's own. A method of `$client` is in the
root family only. Otherwise the name gets the numbered fallback `<name><n>` from 2, as before. These stay
SDK-wide: declared model names, normalizer V2 shared names and the nested-type ruling. Numbering within a
family is UNCONFIRMED (D38). See the
[M5c design](../07-implementation/phase-2/m5c-method-scope-design-v1.md). In the AN parity derivation,
Beta's ten numbered names lose their number.

- **Known limitation (Task 493 review M1; ruling ON-32, option C).**
  - **What happens.** A paginated method whose item is a declared model declares no list body
    (`findDeclaredResponseType`). The SDK model still claims its `<Method>Response` name in the method's
    families, because names are claimed when methods are bound and pagination is decided after every
    binding.
  - **Effect.** A later inferred name of the same family could be numbered against a type that is never
    written.
  - **Measured.** On 2026-11-11 the effect was 0. The AN compile derivation has 2 such names and 0
    method-level `Name/Collision` findings on them. The CF benchmark lint config has none.
  - **Fixed in the writer.** The TypeScript writer's naming-override clash check skips these names.
  - **Fixing the SDK model** would mean deciding pagination at binding. That is left for a measured case.

Later dated notes: [Models and naming dated notes](f07-models-and-naming-notes.md).

**Update, 2026-12-23 (M18 task 1368, field order).** The SDK model orders the fields of every declared model, of the inline objects of models, parameters and responses, and of every method's non-path parameters as Stainless does, for every target (`orderSchemaFields`, `applySchemaPropertyOrder` in `packages/sdk-model/src/constants/schema-property-order.constant.ts`): required first, then optional; in each group `id` and then `token` lead, then the rest by wire name. Positional and path parameters keep their place first; the others are sorted one location block at a time, query, then body, then header (fix round 1, re-rule R32: grid-js-sdk `417cbde7` writes its `Header param` block after the `Body param` one, `transfer-in.ts:76-98`, `quotes.ts:391-477`; H writes query before body, `resources/workspaces/sessions/messages.py:185-194`). `settings.sort_schema_properties: false` keeps spec order (the key is F7's; `ISdkModel.sortsSchemaProperties`). Seen: hypeman-ts `22f83f9d` `instances.ts:743-769`, grid-js-sdk `417cbde7` `quotes.ts:391-471` (body fields; its header block follows at `:473-477`), hypeman-go `0.21.0` `instance.go:1299-1350`, onebusaway-go `1.16.0` `agency.go:94-104`, lithic-go `0.116.0` `account.go:129-149` (`token` leads), honcho-python-core `9be4f056`, lithic-python `0.130.0`; isaacus-python `12b6674c` and isaacus-typescript `3c85fd30` keep spec order under `false`. Python's own pass (task 1329) and Go's `orderGoFields` are gone. UNCONFIRMED: which of `id` and `token` leads when both appear; query before body in one TypeScript params type (no TS pin has both); and the sort key: fields sort by wire name, so a field `x-stainless-param` renames sorts by its wire name, not the written one (no pin shows a rename that reorders).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 3 open entries in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.
