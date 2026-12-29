---
title: Terraform provider target (Stainless reference)
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/terraform/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/openapi/extensions/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/changelog/terraform-provider-general-availability
retrieved: 2026-10-28
---

# Terraform provider target — `targets.terraform`

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on; this page records exactly what the Stainless **Terraform** target
generated and how it was configured, so that [F29](../../02-spec/f29-terraform.md) can reproduce it.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [TF] | https://www.stainless.com/docs/terraform/ |
| [R] | https://www.stainless.com/docs/reference/config/ (sections `targets.terraform`, `resources.*`, `resources.*.methods.*`) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [X] | https://www.stainless.com/docs/openapi/extensions/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [GA] | https://www.stainless.com/changelog/terraform-provider-general-availability |

Archive copies are at `https://web.archive.org/web/2026*/<url>`, because the Stainless docs may disappear
with the wind-down.

---

## Maturity

- **Two Stainless sources disagree.** The docs page opens by calling the Terraform generator
  experimental, and it links that word to a changelog entry [TF]. The linked entry, dated 2025-05-06,
  announces that the generator is generally available [GA].
- **Recorded status: GA as of 2025-05-06, with a lingering "experimental" banner in the docs.** The
  changelog is the dated, more specific statement. The banner may simply be stale, but that is
  **UNCONFIRMED**.
- Reference provider named in the docs: `cloudflare/terraform-provider-cloudflare` [TF].

## Requirements

- **The Go target is required.** The provider is built on top of the generated Go SDK, so `targets.go`
  must also be enabled [TF]. The GA changelog adds that Stainless switched the Go SDK on automatically
  if it was missing [GA].
- **Repo naming.** The production repo must be named `terraform-provider-<name>`, which is a Terraform
  Registry rule [TF][R].
- **An API that is close to CRUD.** The fewer configuration overrides are needed, the more each
  resource's create, read and update calls share one request/response shape and field names [TF].
- **Go toolchain.** For local testing, `./scripts/bootstrap` installs Go and the dependencies, and
  `go build` produces `terraform-provider-<name>` [TF]. The minimum Go version is **UNCONFIRMED**; it
  follows `targets.terraform.options.go_language_version` or the Go target's own version.

## What is generated

**Resources and data sources**
- Each enabled Stainless resource can become:
  - a Terraform **resource**;
  - **data sources**: a singular lookup and a list form, the latter paged up to a configurable maximum
    row count [TF][R].
- `targets.terraform.options.infer_all_services: true` turns on every resource and data source the
  generator can infer. The docs say this is set for all new projects. When it is false or absent, nothing
  is generated unless a resource opts in with `resources.*.terraform` [TF].

**CRUD mapping**
- Every method is assigned a Terraform role (`resources.*.methods.*.terraform.method`) [R]:
  - `create` must be a POST;
  - `read` and `list` must be a GET;
  - `update` must be a PUT or PATCH;
  - `delete` must be a DELETE;
  - `upsert` creates or updates, via PUT or PATCH;
  - `skip` excludes the method.
- **Identity** [TF][R]:
  - `id_property` names the request or response property that holds the ID; it is used on create.
  - `id_path_param` names the path parameter that carries the ID; it is used on read, update and delete.
- **Update encoding** (`update_behavior`) [R]:
  - `put` replaces the whole resource.
  - `json_merge_patch` sends only the changed fields.
  - When unset, PATCH endpoints use merge-patch and every other verb uses put.

**Configurability**
- Every attribute is required, optional, computed, or computed-and-optional [TF].
- Inference rules [TF]:
  - Required in the create request body → **required**.
  - Not required → **optional**.
  - Only present in create/update responses, or marked read-only → **computed**.
- The `x-stainless-terraform-configurability` extension overrides the inference [TF][X].

**Timeouts**
- `timeouts` adds a timeout attribute to resources. The block takes a custom attribute name and a default
  in milliseconds or ISO 8601 [R].
- It can be set on the target, on a resource, or per method through `default_timeout`.
- It governs the whole Terraform operation, not the per-request HTTP timeout [R].

**State versions and migrations**
- `resources.*.terraform.version` is the resource's schema version. It applies to resources only, not
  data sources, and is normally bumped by one per breaking schema change [R].
- The state migration itself is a hand-written Go function, kept through custom code [TF].
- The docs give examples of breaking changes: renaming a resource, renaming an attribute, removing an
  attribute [TF].

**Missing delete**
- If a resource has no delete endpoint, `unsupported_delete_behavior` decides whether users see a warning
  (`warning`) or nothing (`no_warning`) [R].
- If that key is unset, the diagnostic `Terraform/UnsupportedDeleteBehaviorUnspecified` fires [D].

**Docs and examples**
- Registry-format docs are written under `./docs/resources` and `./docs/data-sources`, with examples
  under `./examples` [TF].
- `targets.terraform.options.generate_docs` enables tfplugindocs output [R].

**Tests**
- **Acceptance tests are the customer's job.** Stainless recommends at least one per resource and data
  source, written with HashiCorp's acceptance-test framework against real infrastructure [TF].
- They run only when `TF_ACC=1` is set [TF].
- `resources.*.terraform.skip_tests_reason` skips generated tests and records why [R].

**Import**
- Whether generated resources support `terraform import` is **not documented** (**UNCONFIRMED**).

## Editions

| Edition | Change |
|---|---|
| `terraform.2025-10-08` | The initial Terraform edition, and the default when `edition` is absent [TF][R] |

The top-level edition does not cascade into this target. See [editions](../editions.md).

## Config keys

Every key below is documented in [R] unless a note says otherwise. Keys that every target shares
(`readme_title`, `screencast`, `skip`, `keep_files`, `publish.github.release_assets`, `publish.release.*`)
are listed once in [config reference — targets](../config-reference-targets.md).

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.terraform.edition` | string | oldest (`terraform.2025-10-08`) | Target edition |
| `targets.terraform.production_repo` | string \| null (required) | — | Repo the Registry publishes from. Must be named `terraform-provider-<name>` |
| `targets.terraform.provider_name` | string (required) | — | Provider name that users import. Usually one word, prefixed by the org name |
| `targets.terraform.publish.hashicorp_registry` | boolean (required) | — | Release to the Terraform Registry |
| `targets.terraform.options.go_module_path_override` | string | `{host}/{full_name}` of the repo | Custom Go module path |
| `targets.terraform.options.go_sdk_package` | string | — | Go SDK package to depend on |
| `targets.terraform.options.go_sdk_version` | string | — | Go SDK version to depend on |
| `targets.terraform.options.go_language_version` | string | — | Go version to build with |
| `targets.terraform.options.infer_all_services` | boolean | true for new projects; absent means off [TF] | Infer every resource and data source from the config |
| `targets.terraform.options.generate_docs` | boolean | `true` [SCH] | Generate tfplugindocs output |
| `targets.terraform.options.timeouts` | boolean \| object | — | Add a timeout attribute to resources |
| `targets.terraform.options.timeouts.name` | string | `timeouts` [SCH] | Attribute name for the timeout |
| `targets.terraform.options.timeouts.default` | number \| string | — | Default operation timeout, in ms or ISO 8601. Overridable per resource or method |
| `targets.terraform.options.data_source.filtering.find_one_by_property_name` | string | `find_one_by` [SCH] | Attribute for the find-one filter on singular data sources |
| `targets.terraform.options.data_source.response_items.collection_property_name` | string | `items` | Attribute holding the list data source's results |
| `targets.terraform.options.data_source.response_items.default_max_rows` | number | `1000` [SCH] | Rows fetched by default |
| `targets.terraform.options.data_source.response_items.max_rows_property_name` | string | `max_items` [SCH] | Attribute users set to cap the row count |
| `resources.*.terraform` | boolean \| object | — | Turn Terraform on or off for one resource, or configure it |
| `resources.*.terraform.name` | string | derived | Terraform resource name (prefixed by the org name) |
| `resources.*.terraform.resource` | boolean | — | Generate the Terraform resource |
| `resources.*.terraform.data_source` | boolean \| object | — | Generate data sources. Takes the same `filtering` / `response_items` object as the target option |
| `resources.*.terraform.timeouts` | boolean \| object (`name`, `default`) | — | Per-resource timeout attribute. Inherited by subresources |
| `resources.*.terraform.unsupported_delete_behavior` | `warning` \| `no_warning` | — | Behaviour when no delete endpoint exists |
| `resources.*.terraform.skip_tests_reason` | string | — | Skip generated tests, with a reason |
| `resources.*.terraform.version` | integer | — | Schema version used for state upgrades |
| `resources.*.methods.*.terraform.method` | `create` \| `read` \| `list` \| `upsert` \| `update` \| `delete` \| `skip` | inferred from verb and path | Terraform role of the endpoint |
| `resources.*.methods.*.terraform.id_path_param` | string | inferred | Path parameter that carries the resource ID |
| `resources.*.methods.*.terraform.id_property` | string | inferred | Property that represents the ID (path, body or response) |
| `resources.*.methods.*.terraform.update_behavior` | `put` \| `json_merge_patch` | merge-patch for PATCH, put otherwise | Update body encoding |
| `resources.*.methods.*.terraform.default_timeout` | number \| string | — | Whole-operation timeout for this method |

**Doc discrepancy.** The configuration example on [TF] writes `package_name` under `targets.terraform`.
The reference [R] lists `provider_name` and has no `package_name` for this target. Stainlex treats
`provider_name` as canonical; whether `package_name` was also accepted there is **UNCONFIRMED**.

## OpenAPI extensions used by this target

These belong in the spec, not the config. The full catalogue is [OpenAPI extensions](../openapi-extensions.md).

| Extension | Placed on | Value | Effect |
|---|---|---|---|
| x-stainless-terraform-configurability | schema property | `required` \| `optional` \| `computed` \| `computed_optional` | Overrides the inferred configurability [X][TF] |
| x-stainless-collection-type | array property | `list` (default) \| `set` | Renders the attribute as a Terraform list or set [X] |
| x-stainless-terraform-always-send | computed or computed-optional property | boolean | On update, always sends the value; if the user did not set it, the value comes from state [X] |
| x-stainless-skip | schema / parameter | `[terraform]` | Common pattern: hide pagination parameters from Terraform (example under the merge transform) [R] |

## Diagnostics specific to Terraform

There are 14 codes in the `Terraform/` category [D]. Each is listed in the
[diagnostics catalogue](../diagnostics-catalogue.md). In summary:

- Errors cover resources that cannot be inferred, untyped properties, unknown union variants, and
  attribute renderings that are not supported.
- Warnings cover unsupported request, response or query types; missing delete behaviour; naming
  collisions; request/response type mismatches on data sources; and invalid values for the three
  Terraform extensions.
- One note flags attributes that look like pagination parameters.

## Registry and secrets

- **Registry setup** [TF]:
  - Connect the production repo to the Terraform Registry through the HashiCorp GitHub App and its
    webhooks.
  - Generate a PGP key. Only RSA or DSA keys are accepted, not the default ECC type, and the public key
    must be published to a keyserver.
- **Repository secrets** [TF]:
  - `GPG_SIGNING_KEY`: the ASCII-armoured private key.
  - `GPG_SIGNING_PASSWORD`: its passphrase.
- **Release flow** [TF]:
  - Set `targets.terraform.publish.hashicorp_registry: true`.
  - Merging the release PR creates a tag. GoReleaser builds and attaches the artefacts, and the Registry
    then imports the release.
- **Beta releases.** The docs recommend a beta release once error diagnostics are cleared and resources
  are tested [TF].
- The general release mechanics are in [repo and release](../repo-and-release.md).

## Stainlex owner

- Feature: [F29 — Terraform provider target](../../02-spec/f29-terraform.md).
- It depends on the Go target, [F23](../../02-spec/f23-go.md).
- Key paths: [config reference — targets](../config-reference-targets.md) and
  [config reference — resources](../config-reference-resources.md).
- Free in stainlex ([P10](../../01-principles/principles.md)).

## Open items

- Whether the target is GA or experimental: the docs banner contradicts the 2025-05-06 changelog
  (**UNCONFIRMED** which reflects final status).
- `terraform import` support and OpenTofu compatibility (**UNCONFIRMED**, both undocumented).
- Defaults for `generate_docs` (`true`), `timeouts.name` (`timeouts`) and `default_max_rows` (`1000`): resolved from [SCH].
- Whether `package_name` is accepted on `targets.terraform` (**UNCONFIRMED**; the docs example only).
- The minimum Go version for the generated provider (**UNCONFIRMED**).
