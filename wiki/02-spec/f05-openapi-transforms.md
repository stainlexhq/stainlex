---
id: F5
title: OpenAPI transforms
status: built
area: core
phase: 1
depends_on: [F1, F4]
stainless_keys: [openapi.transforms, openapi, "openapi.transforms[].command", "openapi.transforms[].reason", "openapi.transforms[].args", "openapi.transforms[].args.target", "openapi.transforms[].args.target[].matches_schema", "openapi.transforms[].args.target[].ignore", "openapi.transforms[].args.value", "openapi.transforms[].args.template", "openapi.transforms[].args.keys", "openapi.transforms[].args.from", "openapi.transforms[].args.to", openapi.transformations, "openapi.transformations[].command", "openapi.transformations[].reason", "openapi.transformations[].args", "openapi.transformations[].args.target", "openapi.transformations[].args.target[].matches_schema", "openapi.transformations[].args.target[].ignore", "openapi.transformations[].args.value", "openapi.transformations[].args.template", "openapi.transformations[].args.keys", "openapi.transformations[].args.from", "openapi.transformations[].args.to"]
---

# F5 — OpenAPI transforms

**Area: core · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. A **transform** is an ordered edit to the OpenAPI spec, declared in `openapi.transforms`. It
lets an SDK owner fix or reshape a spec they cannot change at the source. For example, they can hide an
internal field, rename a property, or add a missing `discriminator`. Transforms run after
[ingestion (F1)](f01-openapi-ingestion.md) and before [normalisation (F7)](f07-models-and-naming.md), so
every later stage sees only the transformed spec.

**Must do**
- **Run every entry in declared order.**
  - Each entry is `{command, reason, args}`.
  - Every entry sees the output of the previous one.
  - All values are deep-cloned, so no two nodes share identity after a transform.
- **Support exactly the six Stainless commands, with their arguments:**

| Command | Args | Semantics |
|---|---|---|
| `update` | `target`, `value`, optional `template` | Replace the value at existing paths. With `template: true`, `value` is a string containing `{{value}}`, which is substituted with each target's current string value. Fails if a path does not exist |
| `append` | `target`, `value` | Push items onto arrays, or add properties to objects. Fails if an added object property already exists, in which case use `merge` instead |
| `merge` | `target`, `value` (object) | Deep-merge into each target object. Existing properties are overwritten and nested objects are merged recursively |
| `remove` | `target`, optional `keys` | Delete the matched nodes, or only the listed keys of matched objects. Array items are removed in descending index order |
| `copy` | `from`, `to` (string or list) | `from` must match exactly one node. A destination is created if its parent exists. Cannot create array indices |
| `move` | `from`, `to` | `from` must match exactly one node. If both are under the same parent, the key is renamed. Otherwise the node is copied and the source removed |

- **Targets are JSONPath-Plus expressions.**
  - A target can be one string or a list.
  - Supported syntax: bracket keys (`$.paths["/users/{id}"].get`), wildcards, recursive descent (`..`),
    indices and filters (`[?(@.in == "query")]`).
  - The JSONPath dialect must match JSONPath-Plus semantics exactly, because existing configs were
    written against it.
- **Schema matching.**
  - An `update` target may be `{matches_schema: <path>, ignore: <path>}`.
  - It selects every schema that deep-equals the schema at `matches_schema`, excluding the `ignore`
    path.
- **Fail loudly (P6).**
  - A transform that cannot apply is `Transform/Failed` (Error) and stops the transform stage.
  - The diagnostic names the entry's index, its `reason`, the config line, and the specific failure:
    - no node matched
    - the property already exists
    - the target is not an object
    - an array index cannot be created
    - the document root cannot be updated
- **Report useless transforms.** An entry whose application leaves the document unchanged is
  `Transform/Useless` (Note), so dead transforms are found after the upstream spec is fixed.
- **Keep provenance.**
  - Every node a transform writes records the transform's config location as its origin.
  - A diagnostic about that node can then point at the config line that introduced it, as well as the
    spec.
- **Expose the transformed spec.**
  - `stainlex spec --transformed` writes it out.
  - The [OpenAPI target (F32)](f32-openapi-target.md) publishes it as `openapi.with-transforms.yml`.
  - The language server shows it live ([F44](f44-language-server.md)).
- **Be deterministic (P3).** No transform reads the clock, the environment or the network.

**Stainless behaviour honoured**
- The command set, argument names, `template`/`{{value}}`, `matches_schema`/`ignore`, the deep-clone
  rule, the failure cases and the JSONPath-Plus dialect all follow S12.
- The config reference shows entries without `command`, but the transforms reference includes it
  ([raw 01 §2](../99-method/raw/01-config-schema.md)). Stainlex requires `command`.
  - An entry without `command` is an Error that suggests the inferred command, but only when exactly one
    command fits its `args`.
  - Whether Stainless inferred the command is UNCONFIRMED.
- `Transform/Failed` (Error) and `Transform/Useless` (Note) (S9).
- Reference: [config reference](../03-stainless-reference/config-reference.md),
  [diagnostics catalogue](../03-stainless-reference/diagnostics-catalogue.md).

**Beyond Stainless**
- Per-node provenance from config to spec.
- The CLI flag that exports the transformed spec, without needing a hosted "live transformed spec" view.

**Out of scope**
- Any command beyond the six.
- Scripting, loops and conditionals.
- Changing the input file on disk. Transforms only ever change the in-memory document.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S12: https://www.stainless.com/docs/openapi/transforms/reference/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.

**Acceptance** (5 is met by 32 fixtures in `test/fixtures/transforms/s12/`, rebuilt in stainlex's own names from the 2026-05-10 captures of the
reference and the guide; `31-remove-useless-after-upstream-fix` is built from F5's table, as no capture shows `Transform/Useless`)
1. `{command: remove, reason: hide internal, args: {target: "$.components.schemas.Account.properties.internal"}}`
   removes the property from every generated SDK type.
2. `update` with `template: true` and `value: "Acme {{value}}"` rewrites every matched `description`.
3. `append` adding an existing property fails with `Transform/Failed`, pointing at the entry's config line
   and suggesting `merge`.
4. A `remove` whose target no longer exists after an upstream fix raises `Transform/Useless`, not an
   Error.
5. Every worked example on the Stainless transforms reference (S12), rebuilt as a fixture, produces the
   result the reference describes.

**Open item (from M1a task 4):** real configs use transform commands the reference does not list: `extractToRefs`
(scaleapi/scale-agentex `stainless/stainless.yml`), `mergeObject` and `guessDiscriminantUnions` (Stainless's
docs-platform `sample-configs/stainless-v0/stainless.yml`). The config schema accepts any command name, so F5 decides
whether each is honoured or reported (UNCONFIRMED, D38).

**Resolved for now (M1a spec plan, Task 12, ruling S1, researched 2026-10-31):** none of the three commands is
documented anywhere stainlex can cite, so each is reported, not honoured.
- Searched every archive.org capture from 2026-01 to 2026-05-18:
  - the transforms reference: 20260414085526, 20260414092616 (both digest `7OVNRXYWLZY4ZJM2AVIYQ3EL2PBHNPXZ`) and
    20260510150431 (`T372TCARKLFVU26KQIKH2S4X246SEEEY`). The two digests differ only in the page's chat widget; the
    reference text is identical;
  - the transforms guide: 20260312225846, 20260414083557 and 20260510143433.
  - None of the five distinct captures mentions `extractToRefs`, `mergeObject` or `guessDiscriminantUnions`. All of
    them list exactly the six commands in the table above.
- The source repositories only use the commands; they never define them:
  - scaleapi/scale-agentex writes `extractToRefs` with an undocumented argument shape, `args.ref.{target, name}`;
  - stainless/docs-platform's v0 sample writes `mergeObject` with `args.target` and `args.object`, and
    `guessDiscriminantUnions` with no `args`. That sample uses the deprecated `openapi.transformations` spelling.
  - A GitHub code search finds only copies of those two files.
- So each of the three raises `Config/NotYetHonoured` (Error) at the entry's `command` key, naming F5, and the entry is
  skipped; the later entries still run. If Stainless documents one of them, it is implemented with a test then.

**Implementation choices the reference does not settle (UNCONFIRMED, D38):**
- `append` with a list `value` onto an array pushes each item. The reference says "Item(s) to push".
- A `copy` or `move` destination that does not exist is created under every node its parent expression selects,
  provided its last segment names one key and is not a pattern such as `*`, `..` or a filter.
- Every item of an `update`, `append` or `merge` target list must match, or the entry fails with "no node matched".
  `remove` instead removes whatever matches, and is `Transform/Useless` when nothing does.
- An expression that JSONPath-Plus cannot parse, or a filter its `safe` evaluator refuses, fails the entry as "no node
  matched", with the evaluator's reason in the message.
- `template: true` on a target that is not a string fails as "the target is not an object", with a message that names
  the string requirement. The reference gives this case no failure of its own.
- A `from` that matches nothing fails as "no node matched", and one that matches several fails as "not a single
  match".
- `remove` with `keys` on a match that is not an object fails as "the target is not an object", as `merge` and
  `append` do. The reference says such a node is removed whole, but deleting a whole node because a key list did not
  apply would lose data without a word, against P1.
- A `move` whose `to` lies inside its own `from` fails as "not a single match", with a message saying the move would
  remove what it moved. Run as a copy and then a removal, it would silently delete the node.
- A `move` whose `to` contains its own `from` (an ancestor) fails as "not a single match", with a message saying the
  copy would overwrite what it moves from. Run as a copy and then a removal, it would delete from the copied content.
- A target that puts a wildcard inside a path key, such as `$.paths./beta/*.get.summary`, selects nothing: JSONPath-Plus
  reads `/beta/*` as one literal key (checked against the library). The transforms reference writes one example this
  way, so stainlex fails it as "no node matched" (fixture `32-update-wildcard-inside-a-path-key-matches-nothing`), and
  the rebuilt wildcard example uses `$.paths.*.get.summary`. If Stainless expands such keys, this is a dialect gap to close.
- A node a transform wrote has no spec position, because no spec file holds it. Its findings name the transform entry
  as their config location, and the nearest node that came from the spec as their spec location. A node a transform
  copied or moved keeps the lines it was copied from.
- When `openapi.transforms` and `openapi.transformations` are both set, the old list is not applied, and its
  `Config/Deprecated` note says it is ignored.
- An entry without `command` whose arguments fit only `update` (`target`, `value` and `template`) is told to use `update`.
  This follows the same exactly-one-fit rule as `remove`.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F4](f04-diagnostics.md)
**Applies:** [P3, P6](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
