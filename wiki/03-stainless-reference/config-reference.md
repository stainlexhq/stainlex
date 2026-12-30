---
title: Config reference — every stainless.yml key
sources:
  - https://www.stainless.com/docs/reference/config/
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/sdks/configure/
retrieved: 2026-10-28
---

# Config reference — every `stainless.yml` key

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page and its four sub-pages list every key Stainless documented, at
every nesting level. For each key they give the type, the default, what it does, and the stainlex feature
that owns it.

**Sources** (all retrieved 2026-10-28; archive copies are at `https://web.archive.org/web/2026*/<url>`):

| Key | Source |
|---|---|
| [R] | Config reference, https://www.stainless.com/docs/reference/config/ |
| [S] | The machine JSON schema, recovered from the Wayback capture https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (captured 2026-05-17). The live `https://app.stainless.com/config.schema.json` still returns HTTP 522. |
| [E] | Editions, https://www.stainless.com/docs/reference/editions/ |
| [G] | Configure guide, https://www.stainless.com/docs/sdks/configure/ |

Research notes: [raw 07](../99-method/raw/07-reference-research.md) and [raw 01](../99-method/raw/01-config-schema.md).

---

## How to read these tables

- **Path notation.**
  - `*` stands for a map key you choose (a resource name, an option name).
  - `[]` stands for an array element.
  - `targets.*.` marks a key that every target accepts.
  - The type and meaning of each method-variant key are on [config-reference-resources](config-reference-resources.md).
- **Req.** "yes" means the schema [S] lists the key as required inside its parent.
- **Default.** Values come from the schema [S] or the reference prose [R]. "—" means none was documented.
- **Owner.** The [stainlex feature](../02-spec/index.md) responsible for honouring the key. Under
  [P1](../01-principles/principles.md), a key that stainlex does not honour yet raises a diagnostic. It is
  never dropped silently.
- **Unconfirmed defaults are labelled UNCONFIRMED.** Every row is backed by [R] unless it names another source.

## Sub-pages

| Page | Covers |
|---|---|
| [Resources, methods and models](config-reference-resources.md) | `resources.*` and every method variant (`http`, `webhook_unwrap`, `websocket`, `alias`) and model variant |
| [Client, auth, pagination and streaming](config-reference-client-and-runtime.md) | `environments`, `security`, `security_schemes`, `client_settings`, `query_settings`, `multipart_settings`, `pagination`, `streaming` |
| [Targets](config-reference-targets.md) | Every `targets.<lang>` key, including the MCP server options |
| [Readme, settings and OpenAPI](config-reference-readme-openapi-settings.md) | `readme`, `settings`, `openapi` (transforms and code samples) |

---

## Top-level keys

The schema [S] requires four top-level keys: `organization`, `environments`, `resources` and `readme`. The
reference [R] marks only `organization` as non-optional, but its own example always includes the other
three.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `edition` | date string | no | oldest (`2025-10-08`) | The top-level edition: an opt-in to breaking changes in config interpretation. Accepted values are `2025-10-08`, `2025-10-10`, `2026-01-30`, `2026-02-23` and `2026-05-06`. The last appears in [S] and [E] but not in the enum in [R]. It does not cascade to targets. See [editions](editions.md). | [F3](../02-spec/f03-editions.md) |
| `prefer_title_over_refnames` | boolean | no | true from edition `2026-02-23` | A top-level opt-out. Set it to `false` to name union variants by schema-ref name rather than `title`. Documented only in [E]; it is absent from [R] and [S]. | [F7](../02-spec/f07-models-and-naming.md) |
| `organization` | object | yes | — | Organisation metadata rendered into the README and SECURITY.md. | [F2](../02-spec/f02-config-file.md) |
| `targets` | map of target → object | no | `{}` [S] | The outputs to generate and how to publish them. See [targets](config-reference-targets.md). | [F20](../02-spec/f20-target-contract.md) |
| `environments` | map name → URL | yes [S] | — | Named base URLs; the first is the default. | [F10](../02-spec/f10-client-and-environments.md) |
| `resources` | map name → Resource | yes [S] | — | The SDK structure. `$shared` holds models only and `$client` holds methods placed on the client. | [F6](../02-spec/f06-resources-and-methods.md) |
| `readme` | object | yes [S] | — | The README example snippets. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `settings` | object | no | `{}` [S] | SDK-wide generation settings. | [F2](../02-spec/f02-config-file.md) |
| `query_settings` | object | no | `{}` [S] | How nested objects and arrays are serialised in the query string. | [F19](../02-spec/f19-serialisation-and-presence.md) |
| `multipart_settings` | object | no | `{}` [S] | How arrays are serialised in multipart bodies. | [F19](../02-spec/f19-serialisation-and-presence.md) |
| `security` | array of `{scheme: [scopes]}` | no | the spec's top-level `security` | Overrides the security requirements in the OpenAPI spec. An empty object means auth is optional. | [F11](../02-spec/f11-authentication.md) |
| `security_schemes` | map | no | `components.securitySchemes` | Overrides the scheme definitions in the spec. | [F11](../02-spec/f11-authentication.md) |
| `client_settings` | object | no | `{}` [S] | Client constructor options, headers, retries, timeouts and idempotency. | [F10](../02-spec/f10-client-and-environments.md) |
| `pagination` | scheme or array of schemes | no | — | Named page schemes. | [F13](../02-spec/f13-pagination.md) |
| `unspecified_endpoints` | string[] | no | — | Endpoints, written `verb /path`, that are deliberately left out of every SDK. | [F6](../02-spec/f06-resources-and-methods.md) |
| `codeflow` | object | no | — | Release automation in GitHub. | [F38](../02-spec/f38-versioning-and-release.md) |
| `custom_casings` | map | no | `{}` [S] | Per-term casing and initialism overrides. | [F7](../02-spec/f07-models-and-naming.md) |
| `openapi` | object | no | — | Spec transforms and code-sample output. | [F5](../02-spec/f05-openapi-transforms.md) |
| `streaming` | object | no | — | Global SSE event handlers. | [F14](../02-spec/f14-streaming-and-websockets.md) |
| `constants` | object | no | — | Constants exported from the root package. Python and TypeScript only. | [F7](../02-spec/f07-models-and-naming.md) |
| `diagnostics` | object | no | — | Suppression of individual diagnostics. | [F4](../02-spec/f04-diagnostics.md) |

The reference [R] opens its example file with a `# yaml-language-server: $schema=…config.schema.json` comment.
Stainlex reads that comment as an editor hint only.

## `organization`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `organization.name` | string | yes | — | The lowercase organisation name. The client name defaults to it; use `custom_casings` to change its capitalisation. | [F10](../02-spec/f10-client-and-environments.md) |
| `organization.docs` | string | no | — | Link to the API documentation, shown in the README. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `organization.contact` | string | no | — | Support email, shown in the README. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `organization.security_contact` | string | no | `contact` | Email for reporting vulnerabilities, written into SECURITY.md. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `organization.security_policy_url` | string | no | — | Link to the security policy, written into SECURITY.md. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `organization.security_policy_terms` | string | no | — | Extra policy terms, written as their own section of SECURITY.md. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `organization.github_org` | string | no | `stainless-sdks` [S] | The GitHub organisation the production SDKs live in. | [F37](../02-spec/f37-custom-code-preservation.md) |
| `organization.upload_spec` | boolean | no | `true` [S] | Publishes the input spec with the SDK so that CI can run mock-server tests. Turning it off also stops tests running automatically in CI. | [F35](../02-spec/f35-tests-and-mock-server.md) |

## `codeflow`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `codeflow.release_environment` | string | no | — | The GitHub environment the release workflow runs in. | [F39](../02-spec/f39-publishing.md) |
| `codeflow.publish_packages` | boolean | no | `true` [S] | Whether the GitHub automation includes publishing to registries. | [F39](../02-spec/f39-publishing.md) |
| `codeflow.reviewers` | string[] | no | — | Default reviewers assigned to the release PR. | [F38](../02-spec/f38-versioning-and-release.md) |
| `codeflow.code_owners` | map glob → owners[] | no | — | The CODEOWNERS file content written into each SDK repo. An Enterprise feature at Stainless. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `codeflow.detect_breaking_changes` | boolean | no | — | Compiles the previous release's public-API tests against the new SDK and reports failures as likely breaking changes. An Enterprise feature at Stainless. | [F41](../02-spec/f41-breaking-change-detection.md) |

## `custom_casings`

Each entry is keyed by a term (`custom_casings.<term>`) and takes one of three shapes:

- an initialism config;
- a casing config;
- a `{singular, plural}` pair of casing configs, for terms whose pluralisation needs customising.

There are 39 built-in initialisms [R]: 3ds, ach, acl, ai, api, ats, cpu, crm, db, dns, e2e, eeoc, gb, gpu,
hd, hris, html, http, https, id, ip, iso, jsonl, kb, kyb, kyc, lfs, mb, mp3, mp4, nft, saml, sdk, sku, sms,
ss, ssh, sso and url.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `custom_casings.*.initialism` | boolean | yes, in this form | — | `true` treats the term as an abbreviation such as API or CPU. `false` removes a built-in initialism. | [F7](../02-spec/f07-models-and-naming.md) |
| `custom_casings.*.snake` | string | yes, in this form | — | How the term renders in snake_case. | [F7](../02-spec/f07-models-and-naming.md) |
| `custom_casings.*.pascal` | string | yes, in this form | — | How the term renders in PascalCase. | [F7](../02-spec/f07-models-and-naming.md) |
| `custom_casings.*.capital` | string | yes, in this form | — | How the term renders as spaced Capital Words. | [F7](../02-spec/f07-models-and-naming.md) |
| `custom_casings.*.camel` | string | yes, in this form | — | How the term renders in camelCase. | [F7](../02-spec/f07-models-and-naming.md) |
| `custom_casings.*.singular` | casing config | yes, in this form | — | Casings for the singular form. | [F7](../02-spec/f07-models-and-naming.md) |
| `custom_casings.*.plural` | casing config | yes, in this form | — | Casings for the plural form. | [F7](../02-spec/f07-models-and-naming.md) |

## `constants`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `constants.package` | map name → value | yes | — | Values exported from the SDK's root package. Python and TypeScript only. | [F7](../02-spec/f07-models-and-naming.md) |

## `diagnostics`

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `diagnostics.ignored` | map code → `true` or entry[] | yes | — | Suppresses a diagnostic code, such as `Model/NotFound`, everywhere (`true`) or only at listed places. Codes are listed in the [diagnostics catalogue](diagnostics-catalogue.md). | [F4](../02-spec/f04-diagnostics.md) |
| `diagnostics.ignored.*[].location` | string | yes, in this form | — | Suppresses the code only at this spec or config location. | [F4](../02-spec/f04-diagnostics.md) |
| `diagnostics.ignored.*[].target` | language | yes, in this form | — | Suppresses the code only for this target. | [F4](../02-spec/f04-diagnostics.md) |
| `diagnostics.ignored.*[].reason` | string | yes | — | Why the code is suppressed. A list entry may also be a plain string [R]. | [F4](../02-spec/f04-diagnostics.md) |

---

## Discrepancies and open items

- **Schema versus reference.**
  - [S] has five keys that [R] omits:
    - `targets.python.options.use_eager_iterables`
    - `targets.php.composer_repository_url`
    - `targets.typescript.options.mcp_server.enable_get_agentic_help_tool` (deprecated)
    - `targets.typescript.options.mcp_server.host.stainless` (deprecated)
    - `settings.disable_tests` (deprecated)
  - Each is listed on the relevant sub-page.
  - [S] also flags `openapi.transformations` as deprecated in favour of `openapi.transforms`.
- **Edition-only keys.** `settings.normalizer` and `prefer_title_over_refnames` are documented only in [E].
  The exact type of `settings.normalizer` (the value `v1` is shown) is UNCONFIRMED.
- **Named in prose but never defined.** These names appear in prose or diagnostic text but are not defined as
  keys, so they are not listed as keys here:
  - `no_params_suffix`
  - `run_check_in_path`
  - method `cli.error_format`
  - `streaming.param_type_name`
  - `targets.go.module_path`
  - the MCP docs blocks `code_exec_permissions` and `oauth_authorization_flow`

  They are UNCONFIRMED. See [raw 07](../99-method/raw/07-reference-research.md).
- **Doc slip.** The editions page example writes `settings.client_opts`. It means `client_settings.opts`.
