---
id: F29
title: Terraform provider target
status: specified
area: target
phase: 6
depends_on: [F6, F20, F23, F34, F38, F39]
stainless_keys: [targets.terraform, targets.terraform.provider_name, targets.terraform.options.infer_all_services, targets.terraform.options.go_sdk_package, targets.terraform.options.go_sdk_version, targets.terraform.options.go_module_path_override, targets.terraform.options.go_language_version, targets.terraform.options.generate_docs, targets.terraform.options.timeouts, targets.terraform.options.data_source, targets.terraform.options.data_source.filtering.find_one_by_property_name, targets.terraform.options.data_source.response_items.collection_property_name, targets.terraform.options.data_source.response_items.default_max_rows, targets.terraform.options.data_source.response_items.max_rows_property_name, "resources.*.terraform", "resources.*.terraform.name", "resources.*.terraform.timeouts", "resources.*.terraform.resource", "resources.*.terraform.data_source", "resources.*.terraform.unsupported_delete_behavior", "resources.*.terraform.skip_tests_reason", "resources.*.terraform.version", "resources.*.methods.*.terraform", "resources.*.methods.*.terraform.method", "resources.*.methods.*.terraform.id_path_param", "resources.*.methods.*.terraform.id_property", "resources.*.methods.*.terraform.update_behavior", "resources.*.methods.*.terraform.default_timeout", x-stainless-terraform-configurability, x-stainless-collection-type, x-stainless-terraform-always-send, targets.terraform.options.timeouts.name, targets.terraform.options.timeouts.default, "resources.*.terraform.timeouts.name", "resources.*.terraform.timeouts.default", "resources.*.terraform.data_source.filtering.find_one_by_property_name", "resources.*.terraform.data_source.response_items.collection_property_name", "resources.*.terraform.data_source.response_items.default_max_rows", "resources.*.terraform.data_source.response_items.max_rows_property_name"]
---

# F29 — Terraform provider target

**Area: target · Phase 5 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates a **Terraform provider** in Go, built on the
[Go SDK](f23-go.md) and the HashiCorp plugin framework. Each API resource that behaves like CRUD becomes a
Terraform resource, a singular data source and a plural list data source, with generated docs, examples
and acceptance-test scaffolding. It serves API owners whose customers manage infrastructure as code.

**Must do**
- **Prerequisites.** The `go` target must be enabled; without it the build is an Error. The production
  repo must be named `terraform-provider-<name>` ([Terraform docs](https://www.stainless.com/docs/terraform/)).
- **Provider identity.** `provider_name` is the name users write in `required_providers`. The
  Terraform guide shows `targets.terraform.package_name` instead, which the config reference does not
  list (**UNCONFIRMED**). Stainlex owns `provider_name`, reads `package_name` as an alias, and raises a
  Warning.
- **Service inference.** `options.infer_all_services: true` maps every eligible resource; when false or
  absent, only resources with an explicit `terraform` block are generated
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- **Resource mapping.** `resources.*.terraform` is `true`/`false` or an object with `name`, `timeouts`,
  `resource` (bool), `data_source` (bool or the filtering/response-items object),
  `unsupported_delete_behavior` (`warning` or `no_warning`), `skip_tests_reason`, and `version` (the
  schema version, which drives state migrations).
- **Method mapping.** `resources.*.methods.*.terraform.method` is `create`, `read`, `list`, `update`,
  `upsert`, `delete` or `skip`. `id_property` names the id in the create response; `id_path_param` names
  the id parameter for read, update and delete. `update_behavior` is `put` or `json_merge_patch`
  (default: merge-patch for PATCH, put otherwise). `default_timeout` sets the operation timeout.
- **Attribute configurability.** `x-stainless-terraform-configurability` is `required`, `optional`,
  `computed` or `computed_optional`. When absent it is inferred: required in the create request means
  required; present only in responses or `readOnly` means computed; otherwise optional. The guide and the
  extensions page describe `optional` slightly differently (**UNCONFIRMED** which is exact; stainlex
  follows the extensions page) ([extensions](https://www.stainless.com/docs/openapi/extensions/)).
- **Collections.** `x-stainless-collection-type` is `list` (default) or `set` for array attributes.
  `x-stainless-terraform-always-send` sends a computed value on every update, falling back to state.
- **Data sources.** `options.data_source.filtering.find_one_by_property_name` configures singular
  lookups; `options.data_source.response_items.{collection_property_name (default items),
  default_max_rows, max_rows_property_name}` configures list data sources, which auto-paginate up to a
  `max_items` limit.
- **Timeouts.** `options.timeouts` (bool, or `{name, default}` in ms or ISO 8601) adds Terraform operation
  timeouts. It does not change SDK request timeouts.
- **Go plumbing.** `options.go_sdk_package`, `go_sdk_version`, `go_module_path_override` and
  `go_language_version` point the provider at the Go SDK and set its own module.
- **Layout**, matching the Cloudflare provider: `main.go`; `internal/services/<svc>/` with `resource.go`,
  `schema.go`, `model.go`, `data_source*.go`, `list_data_source*.go`, `migrations.go` and tests;
  shared `internal/` runtime packages; `docs/`, `examples/` and `templates/`. Import is supported, with
  composite ids parsed from `a/b` strings.
- **Docs.** `options.generate_docs` runs tfplugindocs to produce registry docs.
- **Tests.** Generate acceptance-test scaffolding with sweepers, run with `TF_ACC=1` against a real
  environment, plus schema tests that run offline. Stainless left acceptance-test bodies to the
  customer; stainlex does the same ([Terraform docs](https://www.stainless.com/docs/terraform/)).
- **Runtime behaviour.** The provider calls the Go SDK, so retries, timeouts, errors and pagination
  follow the [target contract](f20-target-contract.md) as implemented in F23.

**Stainless behaviour honoured**
- Every key and extension listed in the front-matter, as above. Maturity: the docs call the target
  experimental while a May 2025 Stainless blog post called it GA (conflict noted in
  [raw 02 §2](../99-method/raw/02-sdk-runtime-and-targets.md)).
- Publishing to the Terraform Registry (`publish.hashicorp_registry`, GPG keys, GoReleaser) is owned by
  [F39](f39-publishing.md). Tags come from [F38](f38-versioning-and-release.md).
- References: [Terraform target](../03-stainless-reference/targets/terraform.md),
  [OpenAPI extensions](../03-stainless-reference/openapi-extensions.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- Operation timeouts are `options.timeouts.{name, default}` for the whole provider and
  `resources.*.terraform.timeouts.{name, default}` per resource (attribute name default `timeouts`).
  Per-resource `data_source.filtering.find_one_by_property_name` and
  `data_source.response_items.{collection_property_name, default_max_rows, max_rows_property_name}`
  override the target-level `options.data_source` values (defaults `find_one_by`, `items`, 1000,
  `max_items`) ([machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)).

**Out of scope**
- OpenTofu-specific behaviour (**UNCONFIRMED** whether Stainless addressed it). The provider protocol is
  shared, so it is expected to work.
- Writing acceptance-test bodies for a customer's real environment.

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/terraform/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28.
- https://github.com/cloudflare/terraform-provider-cloudflare, retrieved 2026-10-28.
- Notes: [raw 06 §9](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. A CRUD fixture API produces a provider whose schema tests pass and whose `apply`, `import` and
   `destroy` cycle succeeds against a stateful fixture server for that API (a spec mock cannot hold
   state, so [F35](f35-tests-and-mock-server.md) alone is not enough here).
2. A property marked `x-stainless-collection-type: set` is a set attribute; reordering it causes no diff.
3. Raising `resources.x.terraform.version` from 1 to 2 generates a state-migration stub.
4. Enabling `terraform` without `go` fails with an Error naming the missing target.
5. `tfplugindocs validate` passes on the generated docs.

---

**Depends on:** [F6](f06-resources-and-methods.md), [F20](f20-target-contract.md), [F23](f23-go.md),
[F34](f34-readme-and-repo-scaffolding.md), [F38](f38-versioning-and-release.md), [F39](f39-publishing.md)
**Applies:** [P1, P2, P4](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
