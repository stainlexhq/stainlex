---
id: F35
title: Generated tests and mock server status notes
status: notes
area: artefact
phase: 1
depends_on: [F35]
stainless_keys: []
---

# Generated tests and mock server status notes

Dated status notes, rulings and fix rounds moved out of [Generated tests and mock server](f35-tests-and-mock-server.md) on 2026-11-10 (M3 task 200) to keep that page under the 400-line budget. Words such as "above" in these notes refer to the main page. Front matter and `stainless_keys` stay on the main page.

**M0 status** (2026-10-29, `in-progress`). Rulings G*n* are in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`.
- **Built:** two tests per method, the Prism adapter, `scripts/test` and `scripts/mock` with the bundled
  `scripts/mock-spec.json` (G28), and `LinterCommandError` and `TestCommandError` naming the target.
- **Test values respect the spec (M1b, D41).** Test values come from the SDK model, from a valid spec
  example first (M2c task 123, below), but the model carries each scalar's format, bounds, lengths and `pattern`, and each list's
  `minItems`/`maxItems`, so a value satisfies them. These are stainlex's own values; test literals are not
  public surface (D15). The parity gate's `dropBoundsExcludingZero` adaptation is gone.
  - **Numbers:** `0` when in bounds, else the nearest bound that holds: an inclusive bound itself, an
    exclusive bound plus 1 for an integer, the midpoint for a number (the bound plus 1 with one bound).
  - **Strings:** the parameter name, padded with `x` to `minLength` and cut to `maxLength`. A `format` of
    `uri`, `email`, `uuid`, `date` or `date-time` gives `https://example.com`, `user@example.com`,
    `00000000-0000-4000-8000-000000000000`, `2024-01-01` or `2024-01-01T00:00:00Z`; a format of `hostname`,
    `ipv4`, `ipv6` or `byte` is covered below; any other format falls back to the name. A `pattern` wins
    over a format, with two rules that are stainlex's own, UNCONFIRMED against Stainless (T9):
    - When the format is one stainlex fills and the pattern accepts its value, the value is the format's, so
      a sibling `format` is never broken. When the format has no value of ours (or none the pattern accepts),
      the pattern's match is used.
    - When the schema has no such format and the pattern accepts the name within the lengths, the value is the
      name. Otherwise the generator takes the first alternative, the first member of each class (a negated
      class gives the first printable ASCII outside it) and each quantifier's minimum, then raises the first
      unbounded quantifier until `minLength` holds (when the pattern has none, the bounded quantifiers toward
      their maximum, in order), and keeps the value only if the pattern itself accepts it.
    - A match that would be empty is raised once instead, so a path parameter is not empty. It stays `''`
      when that raise gives nothing longer that the pattern accepts, when `maxLength` is `0`, or when the
      pattern's first alternative is empty (`^(|[a-z]+)$`), because the walk never leaves the first
      alternative.
  - **Unions:** the first variant that can be filled without a `testValue` refusal (T10, stainlex's own
    rule, UNCONFIRMED against Stainless). A variant that records any `testValue` refusal is skipped for the
    next variant, not only one that needs a model already being filled: a required list of such a model, a
    pattern no value can match, or lengths that cross. For a recursive group the next variant may be the leaf
    the recursion ends in. When no variant is clean, the first with a value is written and records the
    refusal. A recursive schema that is not a declared model is typed `unknown` by the SDK model
    (`Schema/RecursiveMustBeModel`), and its slot still takes the property name. The ruling (D1-a) is that
    such a slot becomes a no-derivable-value case, handled like the other T11 cases in batch D4; users are
    not asked to declare the model.
  - **Lists:** `max(minItems, 1)` copies of the item's value, cut to `maxItems`; `maxItems: 0` gives `[]`.
  - **Compositions of scalars:** the primitive parts take the strictest bounds and lengths of them all, and
    their format (an integer part makes the value an integer).
  - **Compositions of lists** (an `allOf` of arrays, written `A[] & B[]`): one list whose items are the
    compositions of the parts' scalar items, with the largest `minItems` and the smallest `maxItems` of the
    parts. Items that share no value, or that differ and are not all scalars, are refused as `unsatisfiableComposition`; items of one and the same type are one list (2026-11-10, task 500, below).
  - **Refused, never guessed**, as `Unsupported/NotYetWritten` findings of kind `testValue` (owner F35, M2),
    located at the schema's parameter or model, so `lint` and `build` report them alike: a `pattern` with a
    lookaround (a back-reference and a Unicode property are derived since 2026-11-10, task 500, below), or lengths the generator cannot reach; crossed
    bounds, lengths or item counts (`minItems` above `maxItems`); a format whose value is outside the
    lengths; and a list that needs items whose item has no finite value (a required recursive list). A
    composition of scalars with two formats or two patterns is refused as `unsatisfiableComposition` (also F35, phase 2).
  - **2026-11-05 (D1, T9):** the pattern refusals above no longer apply when the property's name matches the
    pattern, because the name is tried first (the `u`-flag `RegExp` accepts a lookaround, so a name can match
    one the generator cannot walk). They still apply when the name does not match.
  - **Not modelled:** `multipleOf` and `uniqueItems`. A spec using either can make the
    mock reject a generated test, so `build` fails with `TestCommandError`, never silently. A format outside the five above and the four below falls back to the name, and a
    `uri` or `email` with lengths its value is outside is refused although a longer or shorter one exists.
    The values are stainlex's own, UNCONFIRMED against Stainless: `hostname` is `example.com`, `ipv4` is
    `192.0.2.1` (TEST-NET-1, RFC 5737), `ipv6` is `2001:db8::1` (RFC 3849), and `byte` is `A` repeated to whole
    groups of four, at least one group and at least `minLength` long, so it is valid base64. A `byte` whose
    `maxLength` is below its length is refused. Prism validates `byte`, `hostname`, `ipv4`, `ipv6` and `uri` on
    path, query and body (confirmed against the benchmark spec, 2026-11-05); whether it validates `time` is
    still UNCONFIRMED. A union of formatted strings (`anyOf` of `ipv4` and `ipv6`) takes its first variant. An
    enum or constant part of a composition ignores a sibling primitive's bounds and pattern.
- **The build's own test step** runs Prism on an OS-assigned free port, so it never collides with a
  mock already running. The generated SDK's own scripts keep `127.0.0.1:4010` (G36).
- **`scripts/mock` passes `--multiprocess=false`** to Prism, a deliberate divergence from Stainless's
  script: `scripts/test` stops Prism by its PID, which needs Prism to be one process. Scripts are not
  public surface (G50).
- **Working in the generated SDK** (`scripts/test`, an install, a build) leaves files the next
  `stainlex build` refuses to replace. In M0, build into a directory you do not work in; see the M0
  contract on [F42](f42-stainlex-cli.md).

**M1b status** (2026-11-04, task 48). Test values respect the spec (task 44, above), and the acme M1
SDK's 18 generated tests pass against Prism (`test/e2e/m1b-real-apis.e2e.spec.ts`). No `f35-acceptance-N` test exists yet. Left,
owner F35: the shapes refused as `unsatisfiableComposition` (phase 2) and `testValue` (M2); test values from examples
(M2); a required property that refers back to a model being filled, which is left out of the test
value with no finding (M2); a scalar composition that only a request body composes (M2).
Since M2c task 124 the last two and a scalar composed with an object, array, union or model part are handled: see the note below.

**M1b composition refusals** (2026-11-04, task 47 fix rounds, UNCONFIRMED, D38). The test-value rule for an `allOf` is stainlex's own, since no Stainless source gives one. Besides scalars, a composition of lists only is one list (merged items, largest `minItems`, smallest `maxItems`); and a composition no object literal can satisfy is refused, never written as `{}`: a list beside own properties, two unions of non-objects, a list beside a union, lists whose items share no value or are not all scalars. All are recorded as `scalarComposition` (owner F35 (M2) then; `unsatisfiableComposition`, F35 (phase 2), since task 124), a name that now covers more than scalars and is to be renamed once the user picks one.

**M1b close, after the benchmark fixes** (2026-11-04, task 48 fix round 1). The array and composition
test values the pruned benchmark build wrote as `{}` are fixed (rulings P9 and P9-a, merged as
01d2fd6), as the composition note above records: a composition of lists is one list, and one no value
satisfies is refused as `scalarComposition`. The benchmark's TypeScript lint step passes since. Still
left for M2, owner F35: the kinds above, test values from examples, the required self-reference and
the body-only scalar composition ([pending work](../05-roadmap/pending-work.md) §2); and, with F11 and F20, a client whose credential options
are all `nullable` sent nothing in its generated tests (ruling P12-c, [pending work](../05-roadmap/pending-work.md) §2); fixed in M2c task 122.

**Ruling 2026-11-05** (M1b names page, [D57](../06-decisions/decision-log-phase-1.md)). The kind the
2026-11-04 entries above call `scalarComposition` is renamed `unsatisfiableComposition`, since it covers
lists and non-object parts too (owner F35 (M2), unchanged).

**2026-11-05 (D2, T2 to T7): object keywords in test values.** Each rule is stainlex's own, UNCONFIRMED
against Stainless (D41), and a fixed function of the schema in spec order (P3):
- **Keywords beside compositions (T2).** A lone `allOf` entry keeps the scalar keywords beside it, the
  strictest of each bound winning (`{allOf: [{maxLength: 32}], minLength: 32}` is 32 characters), by the
  one strictest-wins rule `mergeStrictestConstraints` that an `allOf` of scalars also uses. A `pattern`
  or `format` beside an entry with a different one, and a scalar keyword beside a declared model, are
  not applied and raise `Schema/SiblingKeywordNotApplied` (stainlex-only Warning, F7). A `required`
  beside a lone `allOf`, a `oneOf` or an `anyOf`, or in any `allOf` entry, makes the property required,
  of a declared model or shared type too (through the test value only). A `required` name no entry
  declares adds no property: the object's value is refused as `testValue` (an Error until T11), and a
  union takes its next variant instead, as for any `testValue` refusal. Whether a union variant
  declares a name is decided from that variant's own entry, so a variant that lacks it is skipped
  (fix round 1, I3).
- **`readOnly` (T3).** A request value leaves out an optional property marked `readOnly` on itself or
  beside its `$ref`, never through it; see the F19 note of the same date for the type and the mock-spec
  change.
- **`minProperties` / `maxProperties` (T4).** Below the minimum, unfilled properties are added in spec
  order, skipping a `readOnly` one and one that would complete a forbidden set; above the maximum,
  optional ones are left out from the last. Too few properties, or more required ones than the maximum,
  is refused as `testValue`. The rule also applies to a request body whose fields are params fields.
  Only an object's own properties are counted, not its composed models' entries.
- **Alternative required sets (T5).** A `oneOf` or `anyOf` whose entries only list `required` names
  (model field `requiredAlternatives`) fills the first set whose properties exist and, for a `oneOf`,
  that does not complete another set; each other set of a `oneOf` becomes a forbidden set.
- **`not` (T6).** Only `not: {required: [...]}` is modelled (beside at most `type: object`, `properties`,
  `description` and `title`): when the value would hold every listed property, the last optional one in
  spec order is left out; a set of required properties alone is refused. The reading is conservative:
  the `not`'s `properties` may forbid less than all the names being present. A `not` whose body is an
  `anyOf` of such forbidden sets is modelled too (2026-11-06, ruling R2): `not (A or B)` is `not A and
  not B`, so each alternative becomes its own forbidden set and the value leaves those properties out
  (a `not` of a `oneOf` allows both together, a different meaning, and is not modelled). Any other `not` raises
  `Unsupported/NotKeyword`, a stainlex-only Warning owned by F35 ([F4](f04-diagnostics.md)), and is not
  applied, so a generated test may still match it.
- **Own property wins (T7).** A union of objects an object composes beside its own fields is merged into
  the value as one variant: the first whose entries record no `testValue` refusal, else the first. Its
  properties come first; an own property of the same name replaces the variant's entry, takes a value
  that satisfies both (two scalars are composed as an `allOf`; a variant enum or constant narrows the
  own type), and is written even when it is optional. The variant's keywords (its `not` above all) apply
  to the whole value, and a discriminated union sets the variant's discriminator value. The value is one
  object literal, no longer a spread of the variant (`{ ...{ url: 'url' } }`). A composed declared
  model's entry is likewise replaced by an own property of the same key even when that property is
  optional.

**2026-11-05 (D3, T8a, T8b, D2-e, m6): structured test values and exclusive unions.** Each rule is
stainlex's own, UNCONFIRMED against Stainless (D41), and a fixed function of the schema in spec order
(P3):
- **Structured values (T8a).** A test value is derived as structured JSON (scalar, list, object with
  ordered entries keyed by wire name) and written as TypeScript last. The written text is unchanged,
  except that a part no object can merge whose value is an object is merged in by key rather than
  spread.
- **One derivation per variant (m6).** Each variant of a union is derived once, against a scratch
  findings collector, and the chosen variant's findings are replayed rather than derived again, so
  nested unions whose variants all refuse cost one derivation per variant and level, not 2^depth.
- **`oneOf` (T8b).** A `oneOf`'s value must match exactly one variant, as the mock validates it. Of its
  variants in spec order, the value is the first candidate that may match its own variant (and the
  object it is merged into) and certainly matches no other. The candidates of a variant are its value
  as derived (so a value already exclusive is unchanged), then: an object's required entries only;
  those plus one optional enum or constant property; for a map, one entry `key`; for a string, padded
  with `x` to one past another variant's `maxLength`; for a string, one character appended that may fall
  outside another variant's pattern (a space first, never `/`, `?`, `#` or `%`). The check is
  structural and ignores `discriminator`, as Prism does. It only calls a value refused when it certainly
  is: an unknown format, a pattern that does not compile, a model not found and a nested `oneOf` (read
  as an `anyOf`) all accept; `additionalProperties: false` reads as open, because the SDK model does not
  carry it; a `readOnly` property is not required, as in the mock spec (T3). An `anyOf` is unchanged.
- **No exclusive value (U1).** When no candidate matches one variant alone, the value is the one an
  `anyOf` would take, marked ambiguous (the variants it matches, and where it is) and never refused;
  D4 turns the mark into `Test/ValueOmitted`, leaving the property out or skipping the test. Whether
  Steady refuses such a value is UNCONFIRMED; Prism does.
- **Untyped alternatives (D2-e).** An object whose `oneOf` or `anyOf` lists untyped `{required: [x]}`
  entries is filled as its properties with the first set (see the F7 note of the same date); it no
  longer blocks the target.
- **Fix round 1 (D3 review).** A `oneOf` value merged into an object from a part (a union of declared
  models beside the fields) keeps its entries when it is ambiguous, and the object carries its mark,
  as does an object a declared model composes (I1, m4). A path, query, header or cookie parameter is
  judged as the text the mock receives: Prism 5.16.0 validates parameters with ajv's `coerceTypes`
  and bodies without it, so `0` for `oneOf[integer, string]` matches both and the string variant's
  value is taken instead (I2); Steady's coercion is UNCONFIRMED. A closed object
  (`additionalProperties: false`, F7 `isClosed`) refuses a property it does not declare, so a value
  a closed variant refuses can be exclusive (I3). The character appended to leave another variant's
  pattern is now a dot first and a space last (a header loses a trailing space), and lengths are
  counted by code point.

**2026-11-06 (D4a, T11, D2-c): values with no valid derivation.** Each rule is stainlex's own,
UNCONFIRMED against Stainless (ruling T11, 2026-11-05).
- **Omit or skip.** A test value that nothing valid satisfies is left out with its nearest optional
  property or params field, in the test with optional params. When every holder up to the parameter is
  required (a path parameter, a required field, the body as a whole), the test is generated as skipped:
  a `// skipped: <reason>` comment above `test.skip('<title>', async () => {});`, with no body. Whether
  this matches what Stainless writes for `skip_test_reason` is UNCONFIRMED.
- **Warning.** Each left-out entry and each skipped test raises the stainlex-only Warning
  `Test/ValueOmitted` (F4), once per subject, at the value's spec node. It never blocks the target: a
  target writer reports it from `ITargetWriter.inspect`, the same pass that lists its unwritable
  shapes; a target blocked by a shape reports none.
- **What has no derivation.** A `oneOf` value no candidate makes match one variant alone (U1, the D3
  mark), and, by ruling D2-c, an object whose `required` names a property it does not declare, whose
  `minProperties` it cannot reach, or whose required properties outnumber `maxProperties`. Inside a
  union, such a variant is skipped for the next one, as a refused variant is (T2); when every
  variant is such, the union takes the first variant's value, which is then left out or skips the
  test. Every other `testValue` refusal still blocks the target.
- **Limits.** A list holds no optional entry, so a value in a list blocks its holder, unless the list
  may be empty: then it is sent as `[]`. A field the object's keywords need (a chosen required
  alternative, or one that reaches `minProperties`) counts as required, so it blocks its object
  rather than being left out of it. A `oneOf` value is judged exclusive as it is sent, after what has
  no derivation is taken out. (D4a review, 2026-11-06.)

**2026-11-06 (D4b; rulings D1-a, D4-a, D4-b; T15, T16, T17): more values with no valid derivation.**
Each rule is stainlex's own, UNCONFIRMED against Stainless. All use the D4a omit/skip mechanism and
the Warning `Test/ValueOmitted`; no new code was added.
- **Recursion cut (D1-a).** A recursive schema that is not a model is cut to `unknown` where it
  recurs (`Schema/RecursiveMustBeModel`, F7). The SDK model now marks that `unknown`
  (`isRecursionCut`), and its test value has no valid derivation. In a union, the variant holding it is
  skipped for the next one, so the live-tail filters get a leaf filter and no warning. A schema that is
  its own `$ref` (`Schema/DirectlyReferencesSelf`) and a dangling `$ref` are not marked. The generated
  types do not change. The cut is marked wherever the cycle closes: through a property or `items`, on
  a union variant, or on an `allOf` `$ref`, each keeping a `nullable` beside the `$ref` (review I2,
  fix round 1).
- **Never silent (D4-a).** An optional property whose type has no finite value (a declared model that
  contains itself, cut at its second appearance) was left out with no warning. It now raises the
  warning. A recursive model with an optional property of its own type therefore warns once,
  however many operations send it: warnings are kept once across a target's methods (review M1).
- **No more whole-target refusals (D4-b).** A set of required alternatives that no property gives
  (T5), required properties that a `not` forbids together (T6), `minItems` above `maxItems`, a list
  that needs items whose item has no finite value, and a required property with no finite value now
  have no valid derivation instead of blocking the target. A pattern or lengths that no value is
  derived for still block it: that is a limit of the generator, not proof that no value exists.
- **Query lists of objects (T15).** The runtime refuses an object inside an array in a query string,
  and that refusal stays. A query parameter whose value lists objects, at any depth, has no valid
  derivation. An optional one is left out; a required one skips the test.
- **Operations no mock answers with success (T16).** An operation that declares responses, none of
  them a `2xx`, `2XX` or `default`, has both its tests generated as skipped: only error responses, or
  a `101` WebSocket upgrade. The SDK model carries the declared statuses (`responseStatuses`).
- **No authentication (T17, F11; user ruling I1, 2026-11-06).** An operation whose only security
  alternative is `{}` (`security: [{}]`) has both its tests generated as skipped: the test client
  sends the configured credentials, which the mock refuses. An operation that also accepts
  credentials (`[{}, {bearer: []}]`) keeps its tests. The runtime is unchanged in both cases.
- **Skips name the operation.** An operation-level skip reads
  `// skipped: the operation is <reason>`. It warns once, at the operation's pointer.

**2026-11-06 (D5, T14): the mock spec has no GET or HEAD bodies.** `scripts/mock-spec.json` drops the
`requestBody` of every `GET` and `HEAD` operation, which the SDK never sends
([F6](f06-resources-and-methods.md), `Method/RequestBodyNotSupported`). Prism 5 answers a request
without a body that the spec marks `required` with 422 "Body parameter is required" (checked
2026-11-06). The endpoint tests of such a method pass no body. Stainless's equivalent is UNCONFIRMED.

**2026-11-06 (D6, ruling 6): the mock spec has no `readOnly` on a component schema.**
`scripts/mock-spec.json` drops `readOnly` from the top level of every `components.schemas` entry. A
`readOnly` reached only through a `$ref` target is ignored for requests (T3), but Prism reads it as the
referencing property's own, drops the property from the request schema, and `additionalProperties: false`
then refuses it with 422 ("found 'id'"). The markers the SDK honours (on the property, beside its `$ref`,
in an `allOf` entry beside it) stay. Responses are unaffected. Stainless's equivalent is UNCONFIRMED.

**2026-11-07 (M2c task 121; TS-7, TS-12): the test keys are honoured.** Each wording and precedence
below is stainlex's own, UNCONFIRMED against Stainless.
- **`disable_tests` raises a Note, not a Warning (TS-7).** The sentence above saying stainlex "raises a
  Warning" for `settings.disable_tests` is amended: it raises `Config/Deprecated` at its catalogued
  severity, a Note ([F4](f04-diagnostics.md)), and is read as `settings.disable_mock_tests`.
- **`skip_test_reason`.** The string, or the per-language map's `typescript` entry, else its `node`
  entry, writes both of the method's endpoint tests as skipped, in the D4a form: `// skipped: <reason>`
  above `test.skip('<title>', async () => {});`. A reason over several lines is joined onto one. A map
  naming neither language skips nothing in TypeScript, and a `default` key is not read (no source
  documents one). An alias reads its own `skip_test_reason`, not its target's.
- **`disable_mock_tests`** (or `disable_tests`) writes every `tests/api-resources/**` test as skipped,
  with the reason `mock server tests are disabled`; client-core unit tests are never skipped by it (TS-8).
  A method's own reason wins over it.
- **A configured skip derives no test value**, so it raises no `Test/ValueOmitted` and no `testValue`
  finding for that method; it wins over a D4 or operation-level skip. Every skip, configured or not, is
  written by one renderer, so one marker form is used (M2b's stream skips included). Removing the key
  brings the method's `testValue` findings and `Test/ValueOmitted` Warnings back, since its values are
  derived again.
- **Only `http` and `alias` methods take `skip_test_reason`** (OD-52). On a `websocket` or
  `webhook_unwrap` method it raises `Config/KeyNotApplicable` (D49), because stainlex writes no endpoint
  test for one. Whether Stainless tests such methods is UNCONFIRMED; if it does, the code becomes
  `Config/NotYetHonoured`.
- **`mock_server: steady`** raises `Config/MockServerSubstituted` (Note): stainlex runs upstream Prism
  behind `scripts/mock` (D11).
- **`organization.upload_spec`** is honoured as "bundle the spec" whatever its value (TS-12, P8):
  `scripts/mock-spec.json` is written either way. Because the key was tied to Stainless's hosted spec
  storage, it also raises `Migration/HostedServiceKey` (Note) stating that local meaning (OD-52). The
  substituted `mock_server` does not: it names a local mock command, not a hosted service.
- **2026-11-07 (M2c task 122, M2-Q17, D79, P12-c):** `client_settings.opts.*.required_in_tests` is honoured
  (`IClientOptionModel.isRequiredInTests`, `false` when unset). The generated test client sets every
  required option, every `required_in_tests` option and every option named by
  `IClientModel.testCredentialOptionNames`, so a client whose credential options are all `nullable` now
  sends one satisfiable alternative in its tests. Each is set to its placeholder (`'My Api Key'`). That
  Stainless fills one alternative in its own tests, and the rule for choosing it, stay UNCONFIRMED (D38).
- **2026-11-08 (task 138): more operation skips (Prism 5.16.0).** A success body of a media type Prism serves only as JSON, XML or `text/*`, whose schema is not a string (`isResponseSchemaMaybeString`), gets 500 "Cannot find serializer" (`prism-http-server` `serialize.js`); and a required form body with no required field is sent empty, which Prism refuses (422 "Body parameter is required"), so only that test is skipped. A `Content-Type` or `Content-Length` header parameter is left out (D4). F15 has the multipart skip.
- **2026-11-08 (task 138, amends the above):** the test client now sets, per root list and written operation in order, the first suppliable alternative's options unless one is already met (`{}` needs none), so every operation passes Prism's security check (one alternative left about 540 Cloudflare tests at 401 before Prism crashed; task-138-fix3-report). Stainless's Cloudflare tests set only `apiKey` and `apiEmail` (`cloudflare-typescript@6dbe1fc4`): a deliberate deviation, UNCONFIRMED (D38).
- **2026-11-07 (M2c task 123, M2-Q43, D3):** a test value takes a valid spec example first.
  `IParameterModel.example` and `IPropertyModel.example` are the Parameter Object's `example`, else the
  schema's `example`, else the first of a 3.1 schema's `examples` (a parameter also reads the schema its
  `$ref` chain ends at; a property reads its own schema, else the schema its bare `$ref` chain ends at, OD-57:
  for a property naming a declared model that is the model's own example, a whole-model value the match check still
  guards). A literal `null` example reads as none. The example is the value when the
  exclusive-match check accepts it for the type (bounds, lengths, format, pattern, enum), a `oneOf` accepting
  it only when exactly one variant matches; else the value is derived from the type as before. A `oneOf`
  nested inside an example's object is judged the same way, as strictly as the match check can judge (a variant it cannot
  judge counts as a match). A Parameter Object's `examples` map is not read yet (follow-up). The match check does not
  model `multipleOf`, `uniqueItems` or a format missing from `formatShapePatterns`, so an example that breaks one of
  them is still taken; whether Prism rejects it is UNCONFIRMED. Examples never reach the mock spec or a generated type. That Stainless takes examples into its tests
  at all, and this precedence, stay UNCONFIRMED (D38).

**2026-11-07, M2c task 124 (UNCONFIRMED, D38; each rule is stainlex's own, as D4a's).** A scalar composed with an
object, array, union or model part has no valid derivation: it is a value left out of the test with its nearest
optional holder, or it skips the test, with the stainlex-only Warning `Test/ValueOmitted` (D4a's mechanism), and
no longer blocks the target as `unsatisfiableComposition`. That frees the Cloudflare `saved_queries` and `shared`
methods. `unsatisfiableComposition` keeps what still blocks (scalars of different types or formats, enums with no
common value, list compositions, parts that are not all objects, lists or scalars), owner F35 (phase 2). A required
property that refers back to a model being filled is left out with the same warning (it is not silent), and a scalar
composition that only a request body composes is written the same way as any other (its warning names `body`).

**M2c status (2026-11-08).** Branch `m2c-typescript`; the notes above for tasks 121 to 124 are not repeated. Hashes are lane commits; `task-NNN-report` is under `.superpowers/sdd/m2c-typescript-plan-tasks-*-v1/`. **Built:** `TestValueListService` split (102; UNCONFIRMED name); client-core tests I, `index` and `buildHeaders` (125; TS-8, `42a2529d`, 54 of 54); II, `retries`, `stringifyQuery`, `idempotency`, `pagination` and `logging` (126; `ed49274f`, 109 tests over 5 suites, `responses.test.ts` renamed `pagination.test.ts`); strict-compile and e2e harness fixes (`85ab4334`, OD-68). **Acceptance** `f35-acceptance-1` to `-5` pass (127; `d4f23ada`, 60 tests with 58 passed and 2 pending; acceptance 3 is fail-closed on 54 unit tests; `test/fixtures/endpoints-30`); proof run and the 3 Prism-422 tests of the compile case (OD-51.5, unmeasured in task-122-report): [parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §15 and [M1b benchmark page](../07-implementation/phase-1/m1b-benchmark-v1.md).
**UNCONFIRMED:** the client-core test contents are paraphrased from the Anthropic reference tests (task-126-report); the earlier rulings above stand. **Re-owned:** `unsatisfiableComposition` and `testValue` to F35 (phase 2; task-124-report, OD-62); OD-60 names none. **Open:** whether a shared required-option predicate landed (task 126 left a one-line `length > 0` inline; nothing else is recorded); names `EndpointTestSkipService`, `testSettings`, `resolveScalarRefusal`.

**2026-11-10 (M5c task 500): the remaining `testValue` refusals, derived or kept.** Every rule below is
stainlex's own, UNCONFIRMED against Stainless, and a fixed function of the schema (P3). Measured on the
pinned Cloudflare spec (`37e7a4ae`) with `stainlex lint` over the full derived config: 23
`Unsupported/NotYetWritten` errors before, 21 after. Both F35-owned ones (kind `unsatisfiableComposition`;
the benchmark had no `testValue`-kind refusal) are gone: `worker_script.worker_script_patch_settings` and
`workers_for_platforms.namespace_worker_patch_script_settings`. No other benchmark refusal is F35's.
- **Derived: lists that declare the same item type.** An `allOf` of arrays whose items are one and the same
  type (`A[] & A[]`, Cloudflare's `bindings`) is one list of `A`, with the largest `minItems` and the
  smallest `maxItems`. An item that satisfies one of two identical schemas satisfies both. Lists whose items
  differ and are not all scalars stay refused as `unsatisfiableComposition`.
- **Derived: a back-reference** (`\1`, `\k<name>`) writes the text its group wrote, groups numbered by their
  opening parenthesis. A reference to no group stays refused. The value is still checked against the whole
  pattern, so a wrong guess is never written.
- **Derived: a Unicode property** (`\p{...}`, `\P{...}`, also inside a class) writes the first printable ASCII
  character it matches, else the first code point above ASCII (not a surrogate). An unknown property stays
  refused. The refusal's wording now names only a lookaround or a construct the generator writes no value for.
- **Derived: a `uri` or an `email` with a `minLength` above its value.** A `uri` takes a path of `a` after its
  first slash (`https://example.com/aaaa`), an `email` takes `x` at the end of its local part. A `maxLength`
  below the value stays refused (a shorter value needs a format-specific minimal form no rule here picks), as
  does an `email` that would need a local part above the 64 characters RFC 5321 allows.
- **Kept, with the reason:** a lookahead or lookbehind (the value must be searched for, not walked); crossed
  `minLength`/`maxLength`, `minimum`/`maximum`, or `minItems`/`maxItems` (no value exists); lists whose items
  share no value, a list beside own properties (no JSON value is both); an `allOf` of two unions of scalars
  (satisfiable by intersecting the variants, no spec in the fixtures or the benchmark needs it); a `byte`
  whose `maxLength` is below four; a pattern whose lengths no raise reaches. A group repeated no times writes
  no text for a back-reference to it (`^x(a)?\1$` is `x`). A required list of a model that
  contains itself and an undeclared `required` name are not refusals since T11: they are omitted or skipped
  with `Test/ValueOmitted`.

**2026-11-15 (M5a task 431): the generated Python tests against Prism.** `test/e2e/m5-python-generated-tests.e2e.spec.ts`
runs the generated pytest suite of `client-core` and `pagination` on the seeded CPython 3.14.3 under Pydantic v2 (one
cell per language in `pnpm check`; v1 passed too when run, and the process specs cover it), against stainlex's Prism on each fixture's own spec through `TEST_API_BASE_URL`, offline. Steady is never run. Every
collected test runs, the `aiohttp` client's among them (the `-k "not aiohttp"` deselect is gone from
`runGeneratedPytest`). Each fixture must pass exactly its count, with none skipped, failed or errored: neither sets
`skip_test_reason` or `disable_mock_tests`, so this page documents no skip for either (Python writes no D4a skip; a
blocked method gets no test). A control run of the resource tests with `TEST_API_BASE_URL` naming an address nothing
serves must fail, so the suite proves it reaches Prism through that variable and not a mock on the default port.
- **Result:** `client-core` exactly 68 passed; `pagination` exactly 108 passed; 0 skipped, failed or errored.
- **Open coverage gap: both fixtures run as reductions.** The Python writer refuses both conformance fixtures whole
  ([F22](f22-python-status.md)), so 431 does not prove their full generated suites.
  - `client-core` runs as the M4 Python reduction (`test/fixtures/target-python/client-core`): one GET,
    `cards.retrieve`. The full fixture's server variables are refused, so its environments, header options,
    idempotency and the `list`, `create` and `export` methods have no generated test here.
  - `pagination` covers 3 of its 8 schemes: `cursor_id_page`, `cursor_page` and `search_page`, with the resources that
    page by them (`cards`, `accounts`, `charges`). The 5 refused under F22 are untested: `link_page` (`cursor_url`),
    `offset_page` (`offset`), `numbered_page` (a `page_number` scheme with no current page field), `single_page`
    (a top-level-array body) and `continuing_page` (`continue_on_empty_items`). The reduction filters the model after
    the real pipeline, so it bypasses the writer's refusal rather than proving it. Nothing is added to either model,
    so Prism serves the spec the SDK was built from.
  - Full-fixture coverage waits on the Python writer lifting those refusals. Owner: the F22 refused-shape carries
    (ON-65), recorded by task 432 with the re-owned items ([F22 after M5a](f22-python-m5a.md): phase 3).
- **Carried from the task 474 re-review.** Writer-kit exports `noFiniteValueReason` and `describeUndeclaredRequired`,
  which Python's specs read instead of copied text. An omitted value carries `source`, the object keywords or the
  property type it was derived from, by identity; Python's `rewordCause` rewords only the constraints and emptied
  unions its type reader built, so a spec's own undeclared required name keeps the deriver's words. A TypeScript spec
  proves the plain-call keyword block: a `minProperties` field with only an ambiguous `oneOf` value skips the test.

**2026-12-06 (M5b task 466): the generated Go tests.** The Go writer writes `<resource>_test.go`, `client_test.go` and
`usage_test.go` ([F23](f23-go-status.md)); `test/e2e/m5-go-generated-tests.e2e.spec.ts` runs them against Prism.
- **Values** come from the writer-kit deriver for untagged scalar fields only, a divergence from H's and A's fully filled
  literals. Any other value is left out or skips the test (`Test/ValueOmitted`), and a value no value satisfies is a
  `testValue` shape, as for the other targets.
- **`Test/NotWritten`** (Note, new, name to confirm) marks a test or test file left out. It covers `client_test.go` or
  `usage_test.go` whose README example is unset (located at `readme.example_requests`), names a method the tests cannot
  call (at the slot), or gives a path param no text (at the param). It also covers the two streaming client tests of a
  streaming SDK, and an endpoint test whose path argument has no value (at the method's spec node).
- **Mock skips in process specs.** The Go process specs' `runGoOffline` sets `SKIP_MOCK_TESTS=true` by default, so a
  generated mock test skips there with no mock running. A spec that must see one pass sets it to `false`, as the e2e
  does.

**2026-12-06 (M5b task 469): the Go runtime's own unit tests are not written.** The pinned Go SDKs ship tests for
their runtime packages (`internal/apijson/*_test.go`, `packages/param/*_test.go` and others; 11 in H `8dd4897`, 5 in
O `f279718`, listed in the [F23](f23-go-status.md) checklist fixtures). stainlex writes none. Owner: **phase 3**
(controller ruling), as they change neither the SDK's surface nor its behaviour.

**2026-12-13 (release 0.1, task 1100): Prism bundles with esbuild, observed.** Throwaway script in `.cache/spike-1100/`.
- **Command.** esbuild 0.28.2 API: `@stoplight/prism-cli@5.16.0/dist/index.js`, `bundle`, `platform: node`, `format: cjs`,
  `target: node24`, `metafile`, one `onResolve` sending `jsonc-parser` to its `lib/esm/main.js`. Then `node prism.cjs mock
  -p 4010 -h 127.0.0.1 packages/conformance/fixtures/basic/openapi.yml`. Outcome: **pass**, 10,738,386 bytes, `GET /accounts/tego`
  returned 200 (401 without the bearer header). No `@scarf/scarf` input. The plugin is needed: `jsonc-parser`'s UMD entry
  fails at start otherwise. Unresolved dynamic requires are runtime-only (yargs config-file `require`s, lodash probes).

**Note, 2026-12-23 (M18 task 1358): the Python check environment lock is hardened.** (F1) A stale lock that could not be read is taken over only while the file is still the one found stale (inode, size and modification time, without the inode on Windows), so a waiter that stalled never overwrites a new lock. (F2) A successful hold removes takeover files older than 1 h that a crash left behind. (F3) A same-host lock whose PID is alive is also stale when its recorded process start time differs from the live process (`/proc` start ticks on Linux, `ps lstart` on macOS, PowerShell creation time on Windows); where either start time cannot be read it is stale after 1 h. Stainlex own design, UNCONFIRMED against any Stainless behaviour. Tested: `check-environment-lock.function.spec.ts`, `process-start-time.function.spec.ts`. No status change.
