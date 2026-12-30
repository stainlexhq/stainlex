---
id: F9
title: Config bootstrap (stainlex init)
status: built
area: core
phase: 2
depends_on: [F1, F2, F3, F4, F6, F7, F10, F11, F13]
stainless_keys: []
---

# F9 — Config bootstrap (`stainlex init`)

**Area: core · Phase 2 · Stainless parity: functional (deterministic in place of LLM-drafted)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. Someone starting from a bare OpenAPI spec needs a first config. This feature writes one:
`stainlex init` reads the spec and proposes the resources, methods, models, pagination, auth and
environments. The user then refines the result with diagnostics. Stainless customers who are migrating
already have a config and use [F46](f46-stainless-migration.md) instead.

F9 owns no config key. It *writes* keys that other features own.

**Must do**
- **Deterministic guess (P3).** The same spec always produces the same config, byte for byte. No network
  call is made and no model is consulted, unless the user has explicitly enabled the optional LLM
  assist plugin, which is off by default ([D13](../06-decisions/decision-log.md)).
- **Resources and methods** ([F6](f06-resources-and-methods.md)):
  - Group operations by their first non-parameter path segment. Fall back to the first tag when paths
    are flat.
  - Nest further segments as `subresources`.
  - Name methods by REST shape:
    - `get` on a collection becomes `list`
    - `get` on an item becomes `retrieve`
    - `post` on a collection becomes `create`
    - `put`/`patch` on an item becomes `update`
    - `delete` becomes `delete`
    - anything else uses the snake_cased `operationId`
  - Name collisions are resolved deterministically and each is reported as a Note.
- **Models** ([F7](f07-models-and-naming.md)):
  - Declare one model per resource from the item schema its `retrieve`/`create` returns.
  - Also declare a model for every component schema referenced from three or more places.
  - Put cross-resource models in `$shared`.
  - Every other candidate is left to `Model/Recommended`.
- **Pagination** ([F13](f13-pagination.md)): for `list` methods, match response shapes against the six
  scheme types and propose one named scheme per distinct shape, with its purposes filled in. A shape
  that matches no type is left out and reported, not guessed.
- **Auth and client options** ([F10](f10-client-and-environments.md), [F11](f11-authentication.md)):
  - Turn each `components.securitySchemes` entry into a client option with `auth.security_scheme`.
  - Basic auth gets `username`/`password` roles. OAuth2 client credentials gets `client_id`/`client_secret`
    roles.
  - Each option gets `read_env: <ORG>_<NAME>`.
- **Environments:** one entry per `servers[]` URL, named from its `description` where there is one. The
  first server becomes the default.
- **Editions:** write the newest top-level edition and the newest edition for each enabled target
  ([F3](f03-editions.md)). Unlike a missing edition, which means the oldest, a new project starts
  current.
- **Explain itself.**
  - Every guessed block carries a YAML comment saying which rule produced it.
  - `init` then runs a full diagnostic pass and prints the result, so the user starts from a known list
    of things to refine.
- **Import before guessing.** A Stainless, Fern, Speakeasy or Mintlify project in the directory is imported
  into `stainlex.yml` ([F46](f46-stainless-migration.md)). Only a directory with none of them is guessed from the spec.
- **Never overwrite.** In a project that already has its `stainlex.yml`, `init` changes nothing and says so. A
  `--target` or `--org` it did not apply is named in a Warning.
- **Workspace.** `init` also writes the stainlex workspace file ([F2](f02-config-file.md)), with the spec
  path, the config path and one `output_path` per target.

**Stainless behaviour honoured**
- Stainless drafted the first config with an LLM on first generation. The same capability was exposed as
  the `Configs Guess` API and the GitHub Action's `guess_config` input. `stl init` was a wizard that
  created or linked a project ([raw 03 §1–2](../99-method/raw/03-platform-and-workflow.md)).
- The model guidance (one model per resource, consider a model at three or more uses) comes from S15.
- Reference: [platform workflow](../03-stainless-reference/platform-workflow.md).

**Beyond Stainless**
- The guess runs offline and is reproducible.
- Each guessed block is annotated with its reason.

**Out of scope**
- LLM-drafted configs and naming suggestions in the default path. They exist only through the optional
  assist plugin ([D13](../06-decisions/decision-log.md)): opt-in, user-supplied key, never run in CI by default.
- Interactive wizards for project linking. Stainlex has no hosted projects (P8).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- `Configs Guess` and `guess_config`: https://www.stainless.com/docs/llms.txt and
  https://github.com/stainless-api/upload-openapi-spec-action, retrieved 2026-10-28.
- `stl init`: https://www.stainless.com/docs/quickstart-cli/, retrieved 2026-10-28.
- S15: https://www.stainless.com/docs/sdks/configure/, retrieved 2026-10-28.

**Acceptance**
1. `stainlex init` on the Petstore spec writes a config that builds with zero Errors. Running `init`
   twice gives byte-identical files.
2. A spec with `GET /accounts`, `GET /accounts/{id}` and `POST /accounts` produces
   `accounts.methods.{list, retrieve, create}` and an `accounts.models.account` model.
3. A cursor-paginated list response with `data` and `next_cursor` produces a `cursor` scheme with the
   `items` and `next_cursor_field` purposes.
4. Running `init` where `stainless.yml` exists imports it: the file is renamed to `stainlex.yml`, and the printed
   undo restores it.

**Note (2026-11-10, M7 task 601, ON-13 item 5).** A name collision during `init` raises `Name/Collision` at Stainless's Warning severity, not Error. The acceptance criteria above are unchanged.

**Note (2026-11-11, M7 task 604).** Two `init` details are stainlex's own choices, not Stainless behaviour. The shared-prefix strip never removes a path's last literal segment, so a single path `/v1/accounts` loses only `/v1`. Resources are listed in the order the sorted operation walk first meets them, not alphabetically. The acceptance criteria are unchanged.

**Note (2026-11-11, M7 task 605).** Four method-naming details are stainlex's own choices, not Stainless behaviour. A path is an item path when its last segment is a parameter, so `POST /a/{id}/close` is `create` in the `close` subresource. An operation with no `operationId` that F9's table does not name is called `<method>_<last literal segment>`. On a duplicate name the first operation in the sorted walk keeps it and each later one falls back to its `operationId`. A method still clashing gets `_2`, `_3` appended to its shape name. Each renamed method raises one `Name/Collision` warning. The acceptance criteria are unchanged.

**Note (2026-11-11, M7 task 606).** Model selection has six details that are stainlex's own choices, not Stainless behaviour. A reference location is one `$ref` in `paths` (path-level parameters included) or in `components` (schemas, parameters, request bodies, responses); a schema's `$ref` to itself is not a location, and webhooks are not counted. A resource uses a component when one of its own operations references it directly, and a nested resource is a different resource from its parent, so a component shared by a parent and its child goes to `$shared`. A component referenced three or more times that no resource uses directly also goes to `$shared`, because no single resource owns it. The item schema is the first three-digit `2xx` response in code-point order whose chosen media type (`application/json`, else the first in code-point order) has a direct `$ref` schema; a local `components.responses` `$ref` response is followed one level, and `create` is read only when `retrieve` gave none. A model is named by the snake_cased component name, and when two components in one scope snake to the same name the first in component-name order keeps it. `init` raises no `Model/Recommended` itself: F7's pass raises it for what is left. The acceptance criteria are unchanged.

**Note (2026-11-11, M7 task 608).** Auth, environments and editions details that are stainlex's own choices, not Stainless behaviour. A scheme that is not Basic or OAuth2 client credentials (bearer, API key, the other OAuth2 flows, OpenID Connect, a `$ref` entry) gets one `value` option. Options are named after their scheme (`<scheme>_username`, `<scheme>_password`, `<scheme>_client_id`, `<scheme>_client_secret`, or just `<scheme>`; task 609 adds `_value` where a shipped target's client already uses the name), schemes are listed in code-point order, and an option name an earlier scheme took gets `_2`, `_3`. `<ORG>` is the `--org` value or `info.title`, each run of non-alphanumerics made one `_`, upper-cased. An environment is named from its `description` as snake_case words, `environment_<n>` (1-based position) when it has none, with `_<n>` appended on a repeated name; URLs are kept as written, and each `{variable}` in them gets one `server_variable` client option (F10), named after the variable, with `default` and `description` taken from the server's `variables` entry (the first server to mention a variable wins, `enum` is not written because F10 has no key for it), so the fresh config has no `Environment/InvalidURL`. A target's edition is the newest *verified* row of the edition registry for it (`EditionService.newestVerifiedEdition`); a later unverified row, such as the later Go editions, is skipped so `init` never writes an edition that raises `Config/UnverifiedEdition`. The acceptance criteria are unchanged.

**Note (2026-11-11, M7 task 607).** Pagination matching is stainlex's own table, not Stainless behaviour: Stainless published no matcher for `init`, so the wire names (`data`, `next_cursor`, `starting_after`, `offset`, `page` and the rest, in `init-pagination-matchers.constant.ts`) are common API conventions chosen here; the purposes and the `request`/`response` split are F13's. Only a `get` method named `list` is matched, inside a resource or at the top level. A response that is itself an array has no fields, so it stays unmatched. A type is proposed when every purpose F13 requires of it is found by name and JSON type, query parameters and `components.parameters` `$ref`s included, and the response body's direct properties (one `$ref` hop) are the fields. Types are tried in the order `cursor_id`, `cursor`, `offset`, `page_number`, `cursor_url`, and the first fit wins. Lists of one type, field names and field types share one scheme, named `<type>_page`, then `_2`, `_3`. `fake_page` and `max_per_page` are never proposed (both UNCONFIRMED in F13). A list that fits nothing gets no scheme, and `init` raises nothing for it itself: the emitter writes `paginated: true` on that method, so F13's pass raises `Method/PaginatedWithoutMatchingScheme` (Warning) for it, once per method, and nothing is dropped silently. F13's pass raises that code only for a method with `paginated` set. The acceptance criteria are unchanged.

**Note (2026-12-25, M19 R40).** "Never overwrite" still holds, but `init` no longer writes `stainlex.init.yml`. On a project
that already has `stainlex.yml` it changes nothing, says so and exits 0. Acceptance 4 becomes: `init` on a project that is
already set up leaves every file untouched. A lone `stainless.yml` is now imported (M19, D183).

**Note (2026-11-11, M7 task 609).** Emitter, write path and command details that are stainlex's own choices, not Stainless behaviour. Every key `init` writes is one the config schema models. The config opens with a `# init: <rule id>` comment above `organization`, `edition`, `environments`, `client_settings` (and each option), `targets`, `pagination`, each resource, each `methods` and `models` map (a model's id names the rule that declared it) and each list left unmatched; rule ids are stainlex's own names. `organization.name` is `--org`, else `info.title`, as written, and `targets.typescript.package_name`, which the schema requires, is that name in kebab-case; no other target gets a `package_name`. Methods are the shorthand `"<verb> <path>"` with the path as the spec writes it (after no prefix strip); top-level methods go under `resources.$client`, shared models under `resources.$shared`; a list that fits no pagination scheme is the object form `{ endpoint, paginated: true }`, so F13 raises `Method/PaginatedWithoutMatchingScheme`. An operation whose only response is `default` is left out of the resources and written under `unspecified_endpoints` with a `# init: default-only-response` comment, because binding it raises `Response/OnlyDefaultResponse` (Error); F6's `Endpoint/IsIgnored` (Note) reports it, deleting its line undoes the choice, and the Petstore builds with zero Errors. A server whose URL is relative (`/api/v3`) is kept as written under `environments` with a `# init: server-url-relative` comment asking for an absolute URL, and raises one `Init/RelativeServerUrl` Note (M18 task 1363; `init` reads a file, so there is no base to resolve it against, and lint reports `Environment/InvalidURL` until the user makes it absolute). A client option (a scheme's or a server variable's) whose name a shipped target's client already uses gets `_value` appended, then `_2`, `_3`: each writer's language profile says which names are taken (`isClientOptionNameFree`), so the TypeScript client's members, constructor names (`environment`, `opts`, `timeout`, `fetch`, `logger`, `console`) and `<scheme>Auth` helpers are covered (`petstore_auth` gives `petstore_auth_value`). Every name-keyed map is printed in the documented order (`$shared`, `$client`, then walk order; code-point order for options and environments), including an integer-like name such as `2`, which a plain JavaScript object would list first. `init` reads one spec (`--spec`, else `openapi.yml` or `openapi.json`) with no transforms and enables the targets `--target <name>` names (repeatable; M18 task 1362, H-23), TypeScript only by default; a name with no writer exits 2 (`targetSelectionInvalid`) before anything is written. `--config` is refused on `init` (exit 2), since `init` writes a config and does not read one. The `sdks/<target>` output path is for the workspace file only; D36 is unaffected, because `build` still refuses a target with no `output_path`. Where no config exists it writes `stainlex.yml` and `.stainless/workspace.json` (the spec, the config and `sdks/<target>` output paths); a workspace file that already exists is left as it is. Where a config exists it writes `stainlex.init.yml` beside it and prints the changed lines (`-` only in the existing file, `+` only in the new one), writes no workspace file (one naming the new file would redirect discovery away from the user's config), and refuses with exit 2 when `stainlex.init.yml` exists too. Files are created with an exclusive write, never over another. The proposed config is loaded and validated from its bytes before anything is written; one that fails is a stainlex bug (exit 1) and nothing is written. The diagnostic pass is `lint` over the written config, merged with the guess's own findings (`Name/Collision`, located at the operation in the spec). A workspace write that fails removes the config this run wrote, so a rerun takes the same branch. The assist seam (`IAssistProvider`) receives a copy of the finished config (`IInitConfig`) and may return comment text per key; each line becomes a whole `#` line above that key, so the data written is byte-identical with or without a provider, and none is registered by default. `--format json` prints the same document as `lint`. The acceptance criteria are unchanged.

**Note (2026-11-11, M7 task 610).** The four acceptance criteria are now named tests, `f09-acceptance-1` to `f09-acceptance-4` in `packages/core/src/services/init.acceptance.spec.ts` (core, not bootstrap, because the specs run the real `IStainlexCore.init` and core depends on bootstrap). Each runs `init` on a fixture spec in a temporary directory: the Petstore `openapi3.yaml` gives 0 Errors and identical SHA-256s for every written file over two runs, and the Swagger 2 `swagger.json` (raising `OAS/Swagger2Upgraded`) gives the same config; an accounts spec gives `list`, `retrieve`, `create` and the `account` model; a `data` plus `next_cursor` list gives a `cursor` scheme with the `items` and `next_cursor_field` purposes; an existing `stainless.yml` keeps its SHA-256, `stainlex.init.yml` is written, and a second run exits 2. Every Must-do and acceptance criterion the page owns now passes (tasks 604 to 610), so the page is `built`. The acceptance criteria are unchanged.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F2](f02-config-file.md), [F3](f03-editions.md),
[F4](f04-diagnostics.md), [F6](f06-resources-and-methods.md), [F7](f07-models-and-naming.md),
[F10](f10-client-and-environments.md), [F11](f11-authentication.md), [F13](f13-pagination.md)
**Applies:** [P3, P6, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Note (2026-12-05, task 520-P, controller ruling).** `init` writes only the targets on the allow-list `initTargets` (TypeScript), not every shipped writer, so the claim "enables every shipped target" above reads "enables every target on that list". Python is shipped but is left off: on the Petstore it gives 13 `Unsupported/NotYetWritten` Errors, which would break acceptance 1. The follow-up `520-P-init` (owner F22 and F9) has the Python writer handle those shapes, then `init` adds Python with a snake_case `package_name` guessed from the title: stainlex's own heuristic, UNCONFIRMED against Stainless.

**Note (2026-12-05, task 520-P-init).** The Python writer now writes two of the Petstore shapes, each a composition of pinned rules labelled UNCONFIRMED: a camelCase body field (cased, sent under its wire name through the params type's `PropertyInfo(alias=...)`, as O does a query parameter) and a map-of-scalars response (`Dict[str, int]`, H's map alias with a scalar value). The Petstore with Python enabled and a snake_case `package_name` measured 13 `Unsupported/NotYetWritten` Errors before and 12 after: casing the body fields exposed refusals the first-reason report had hidden. What remains has no pinned Python SDK behind it, so it stays refused, owner F22: an integer positional path parameter (6 methods: no cached pinned spec has one and every pinned SDK path argument is `str`, and the empty guard and the `test_path_params` value an `int` takes are unshown), a `$shared` params twin (Category, Tag, and the `pet.create`/`pet.update_pet` bodies: only openai-python 2.54.0 shows `types/shared_params/`, Castiron-bannered, and its 2.53.0 copy cannot be checked offline), a camelCase date-time body field (`shipDate`, an alias on a formatted value) and a path parameter named like a body field (`user.update`'s `username`; no cached pinned spec has one). So `initTargets` stays TypeScript only and acceptance 1 holds as before; Python joins `init` once F22 writes those shapes.

**Status note (2026-12-06, M7 task 646).** The page stays `built` at e05a2e37: acceptance 1 to 4 are the named tests `f09-acceptance-1` to `f09-acceptance-4` (task 610; all four exist in `packages/core/src/services/init.acceptance.spec.ts`, checked 2026-12-06), and nothing since has changed them. Two things are not part of that claim. `init` writes TypeScript only (`initTargets`); adding Python waits on the F22 shapes in the task 520-P-init note above, owner F22, so "enables every shipped target" still reads as that note says.


**Note (2026-12-06, task 520-G).** The Go writer is shipped and, like Python, is left off `initTargets`. The Petstore with a Go target added (`go_module_path_override: example.invalid/swagger-petstore-go`) measured 15 `Unsupported/NotYetWritten` Errors on v1, the default surface, and 21 with `enable_v2: true`: integer path parameters, a header parameter, a form body, a map-of-scalars response, and a shared model on v1, none of which a pinned Go SDK shows (owner F23). `init` would also have to guess a Go module path, which a spec does not give. So `init` stays TypeScript only and acceptance 1 holds.

**Note (2026-12-23, M18 task 1366, maintainer ruling).** `init` no longer writes a model that `Name/Collision` would rename (`Pet2`, `Order2` on the Petstore v3), and this supersedes the 2026-11-11 placement rule that a component a parent and its nested resource both use goes to `$shared`. A component goes to the resource that owns it: the one resource using it, or the deepest common ancestor of the resources using it (`pet` for Pet, used by `pet` and `pet.find_by_status`). One used by resources with no common ancestor, or by none (a repeated component), goes to `$shared`, as before. A model whose class name would be that of a resource class in its owner's scope (the SDK model's rule: a top-level resource's own model keeps its name, any other clash is renamed) falls back to `$shared`, and one that also clashes there (a top-level resource class of the same name) is left undeclared, so F7 raises `Model/Recommended` for it. No resource is renamed. `$shared` stays closed over what it uses: init declares no model beyond the ones above, so `Model/SharedUsesUnshared` (task 1333) is not raised on the Petstore. The acceptance criteria are unchanged.

**Note (2026-12-24, M18 task 1430, maintainer ruling M2).** The generated test client sets a credential for a root security `[scheme, {}]` on every target, not Python alone (R51): every Stainless-generated test sets one, so the TypeScript and Go tests changing with it is intended. Pinned for TypeScript by `typescript-optional-security.acceptance.spec.ts`.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): `init` takes `--target` (task 1362), resolves a relative server URL (1363) and writes no model that `Name/Collision` would rename (1366). The Petstore v3 keeps `$shared` closed by `lint --fix` on a copy, not by the generator (R50), and `lint --fix` reports what it changed (1365). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

**Note, 2026-12-25 (M19): `init` imports, and `stainlex.init.yml` is gone.** The Must do and acceptance 4 above are
rewritten (D183, R40).

**Note, 2026-12-25 (M8 task 738): a guessed config builds for every target `--target` can name.** Python and Go need
keys TypeScript does not: a package name, for Go a module path, and a first environment. `init` guesses each and
raises one `Import/Guessed` Note per guess: the package name from the organization, the Go module as
`github.com/<org>/<org>-go` (`options.go_module_path_override`, so no repository is named that may not exist), and,
where the spec names no server, `https://api.example.com`, a host reserved for examples.

**Note, 2026-12-25 (M19, user ruling N2): hand-written `x-codeSamples` become snippets once.** Where `init` guesses,
or imports a Fern, Speakeasy or Mintlify project, each operation's `x-codeSamples` (or `x-code-samples`) is written
as one `openapi.transforms` entry that sets `x-stainless-snippets` ([F36](f36-code-samples.md)). The first sample of a
language wins. A sample in a language with no snippet key, such as `curl`, is counted in one `Import/PartialMapping`
Warning. Converted snippets are printed as written and never type-checked (R36). A Stainless import converts nothing,
because it must build the same SDK as before.

**Note, 2026-12-26 (M19 L11 review, I3, I4, I6, M4).**
- Each converted sample's transform targets `$.paths` and holds the path as a key, so a path JSONPath cannot select, such
  as `/users('{id}')`, stops nothing.
- `init` guesses no config while git tracks a Stainless config in a folder below. It stops with `Migration/NotMigrated`
  and gives `stainlex init --config <file>`, which imports that file (R69).
- A guessed name is one the targets accept, by each language profile's own check (`isClientNameWritable`,
  `isPackageNameWritable`). A title that gives none gets `sdk` added, or is `sdk`, with an `Import/Guessed` Note.

**Note (2026-12-27, M10 R92).** An import also sets up an enabled `cli`, `docs` or `openapi` target, which 0.3 ignored: it adds
the output path `sdks/<target>` to a workspace file, or sets `skip: true` on a CLI with no Go SDK or no repository for its
module. When it skips a CLI, `migrate` judges the planned config rather than the user's own file, so its verdict is `init`'s.

**Note (2026-12-29): `init` closes `$shared` over what it uses.** The 2026-12-23 note (task 1366) said that `$shared` stays closed,
but it was so on the Petstore only: a model that one resource uses stayed there when a `$shared` model used it too, and the
next `build` refused the config with `Model/SharedUsesUnshared`. Now every declared model that a `$shared` model uses,
directly or through other components, goes to `$shared` as well. `init` still declares no further models, and one whose
name clashes with a top-level resource class is still left undeclared.

**Note (2026-12-30): a new Go SDK starts on V2, and no guessed model takes a name of the SDK itself.** Two details, both
stainlex's own choices.
- `init` writes `targets.go.options.enable_v2: true` when `--target go` starts a new project, with a Note of its own,
  `Init/GoVersionSet`, so that it is printed and not folded into the count of `Import/Guessed`. The key's default is `false` and stays so: a config without it still gets V1 (P9). V2 is the current
  generator, and it is not backward compatible ([Go](../03-stainless-reference/targets/go.md)), so an SDK that began on V1 could leave it only by breaking its users.
  An import from Fern or Speakeasy adds the key too: nobody uses the Go SDK in this shape yet. An import from
  Stainless keeps what its config says, and `init` changes no config that exists: there `Init/OptionNotApplied` says
  that Go needs its version chosen.
- A model whose name an enabled target's SDK declares itself (`ILanguageProfile.isModelNameFree`) gets `_model` added. In Go
  that is a schema named `Error`, `File`, `Client` or another name of the root package: `error` becomes `error_model`, class
  `ErrorModel`. When another schema has that name (`ErrorModel` beside `Error`), it is `error_model_2`. The same holds for the models an import guesses. With no Go target the name is as before.
