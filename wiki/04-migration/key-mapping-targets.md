---
title: Key mapping — targets
sources:
  - https://www.stainless.com/docs/reference/config/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/typescript/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/python/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/go/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/csharp/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/terraform/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/cli/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/mcp/ (retrieved 2026-10-28)
  - ../99-method/raw/01-config-schema.md
  - ../99-method/raw/02-sdk-runtime-and-targets.md
  - ../99-method/raw/08-migration-research.md
---

# Key mapping — targets

Stainlex is an open-source SDK generator with the full functionality of Stainless, and it reads an
unchanged `stainless.yml` natively. This page maps every documented key under `targets` to the stainlex
feature that owns it, and to the phase in which that feature ships. The legend, status values and
diagnostic codes are on the [key mapping hub](key-mapping.md).

**Sources:**

- Rows without a note come from the config reference, https://www.stainless.com/docs/reference/config/,
  retrieved 2026-10-28 ([raw 01 §2](../99-method/raw/01-config-schema.md)).
- Rows marked "raw 02" come from the per-target docs inventoried in
  [raw 02 §2](../99-method/raw/02-sdk-runtime-and-targets.md).
- Rows marked "raw 08" come from the target docs fetched for migration
  ([raw 08 §4](../99-method/raw/08-migration-research.md)).

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

**Phase and the v1 targets.** TypeScript, Python and Go are the v1 SDK targets
([D3](../06-decisions/decision-log.md)). Every other target's keys are accepted from day one. If one of
those targets is enabled before its writer ships, the build raises `Config/NotYetHonoured` as a
**Warning** that names the owning feature and phase, skips that target, and still builds every other
target. It never silently produces no output.

---

## Keys shared by every target

`targets.*` stands for any target name.

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.*.edition` | honoured | [F3](../02-spec/f03-editions.md) | 1 | For example `typescript.2025-10-10`. A missing value means the oldest target edition, with no cascade from the top level. |
| `targets.*.production_repo` | honoured | [F37](../02-spec/f37-custom-code-preservation.md) | 2 | `org/repo`, `org/repo#branch`, or `null`. The `#branch` suffix sets the release branch. |
| `targets.*.readme_title` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | The TypeScript README heading is `<Title> API Library`; a title already ending in `API Library` is kept as written (**UNCONFIRMED**: whether the config holds the name or the whole heading; M2c task 132). For Python (`targets.python.readme_title`) the title replaces `<Client> Python` in the heading and in the first sentence, so `honcho-ai` gives `# honcho-ai API library` (H `README.md:1,6@9be4f056`; M18 task 1328); for Go it is read the same way (**UNCONFIRMED**: no Go pin shows the key). |
| `targets.*.screencast` | honoured | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) | 1 | Rendered as a `<video>` element under the TypeScript README's title (**UNCONFIRMED** against how Stainless embeds it; M2c task 132). |
| `targets.*.skip` | honoured | [F20](../02-spec/f20-target-contract.md) | 1 | |
| `targets.*.keep_files` | honoured | [F37](../02-spec/f37-custom-code-preservation.md) | 2 | Paths that regeneration never deletes or overwrites. |
| `targets.*.publish.github.release_assets` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | |
| `targets.*.publish.github.release_assets[].name` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | Object form only. |
| `targets.*.publish.github.release_assets[].path` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | Relative to the repo root. |
| `targets.*.publish.release.branch` | honoured | [F38](../02-spec/f38-versioning-and-release.md) | 2 | Else `production_repo`'s `#branch`, else `main` (F38's order, UNCONFIRMED against Stainless). One resolver serves `build --integrate`, the `diff --sdk-repo` baseline and the release mode; `preview` reads the key alone (M6-H). |
| `targets.*.publish.release.prerelease` | honoured | [F38](../02-spec/f38-versioning-and-release.md) | 2 | |

---

## TypeScript and the MCP server

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.typescript` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | |
| `targets.typescript.package_name` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | The npm name, which is public surface. |
| `targets.typescript.publish.npm` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | A boolean or an object. |
| `targets.typescript.publish.npm.auth_method` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | access-token or oidc. Under oidc, the trusted publisher must name the customer's `publish-npm.yml` (raw 08). |
| `targets.typescript.publish.npm.release_environment` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | |
| `targets.typescript.publish.jsr` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | |
| `targets.typescript.publish.jsr.package_name` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | `@scope/name` (raw 08). |
| `targets.typescript.publish.jsr.use_access_token` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | Uses `JSR_TOKEN` instead of OIDC (raw 08). |
| `targets.typescript.publish.jsr.release_environment` | honoured | [F39](../02-spec/f39-publishing.md) | 2 |  |
| `targets.typescript.options.browser` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | Container for the browser-support keys. |
| `targets.typescript.options.browser.state` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | allow, disallow or dangerous_allow. |
| `targets.typescript.options.browser.message` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | The error text users see, so public surface. |
| `targets.typescript.options.browser.headers` | honoured | [F21](../02-spec/f21-typescript.md) | 1 |  |
| `targets.typescript.options.node_migration` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | **UNCONFIRMED** effect. Presumed to cover the migration from the deprecated `node` target. |
| `targets.typescript.options.node_migration.previous_version` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | Used in the generated migration guide. |
| `targets.typescript.options.node_migration.migrated_version` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | As above. |
| `targets.typescript.options.enable_treeshaking` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | |
| `targets.typescript.options.package_manager` | honoured | [F21](../02-spec/f21-typescript.md) | 1 | pnpm or yarn; raw 02 also lists npm. **UNCONFIRMED** placement: raw 02 places it directly under `targets.typescript`, so it is accepted at both locations with `Migration/AmbiguousPlacement`. |
| `targets.typescript.options.mcp_server` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | A boolean or an object. Output goes to `packages/mcp-server`, published as `<pkg>-mcp` at the SDK's version. |
| `targets.typescript.options.mcp_server.package_name` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `targets.typescript.options.mcp_server.enable_code_tool` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `targets.typescript.options.mcp_server.enable_docs_tool` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | Disabling both tools raises `MCP/NoToolsEnabled`. |
| `targets.typescript.options.mcp_server.enable_get_agentic_help_tool` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | Deprecated in the schema capture: the tool was removed. Accepted; no such tool is generated. |
| `targets.typescript.options.mcp_server.generate_cloudflare_worker` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | The self-hosted replacement for `*.stlmcp.com` ([publishing handover](publishing-handover.md)). |
| `targets.typescript.options.mcp_server.instructions` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `targets.typescript.options.mcp_server.oauth_resource_metadata` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | |
| `targets.typescript.options.mcp_server.oauth_resource_metadata.authorization_servers` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 |  |
| `targets.typescript.options.mcp_server.oauth_resource_metadata.scopes_supported` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 |  |
| `targets.typescript.options.mcp_server.code_exec_permissions` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | raw 02. **UNCONFIRMED** shape. |
| `targets.typescript.options.mcp_server.code_exec_permissions.allow_http_gets` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | From the MCP docs pages ([raw 06](../99-method/raw/06-spec-targets-workflow-research.md), [raw 07](../99-method/raw/07-reference-research.md)); absent from the config reference and the schema capture. **UNCONFIRMED** shape. |
| `targets.typescript.options.mcp_server.code_exec_permissions.allowed_methods` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | As above. |
| `targets.typescript.options.mcp_server.code_exec_permissions.blocked_methods` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | As above. |
| `targets.typescript.options.mcp_server.oauth_authorization_flow` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | From the MCP docs pages ([raw 06](../99-method/raw/06-spec-targets-workflow-research.md), [raw 07](../99-method/raw/07-reference-research.md)); absent from the config reference and the schema capture. **UNCONFIRMED** shape. |
| `targets.typescript.options.mcp_server.oauth_authorization_flow.token_url` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | As above. |
| `targets.typescript.options.mcp_server.oauth_authorization_flow.authorization_url` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | As above. |
| `targets.typescript.options.mcp_server.oauth_authorization_flow.scopes` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | As above. |
| `targets.typescript.options.mcp_server.publish.docker` | honoured | [F39](../02-spec/f39-publishing.md) | 3 | Uses `DOCKERHUB_TOKEN` and the `DOCKERHUB_USERNAME` variable. |
| `targets.typescript.options.mcp_server.publish.docker.image_name` | honoured | [F39](../02-spec/f39-publishing.md) | 3 |  |
| `targets.typescript.options.mcp_server.publish.docker.registry` | honoured | [F39](../02-spec/f39-publishing.md) | 3 | Defaults to `docker.io` in the schema capture. |
| `targets.typescript.options.mcp_server.publish.docker.release_environment` | honoured | [F39](../02-spec/f39-publishing.md) | 3 |  |
| `targets.typescript.options.mcp_server.publish.github.release_assets` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 | Release assets for the MCP package; same shape as the shared key. |
| `targets.typescript.options.mcp_server.publish.release.branch` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 |  |
| `targets.typescript.options.mcp_server.publish.release.prerelease` | honoured | [F31](../02-spec/f31-mcp-server.md) | 3 |  |
| `targets.typescript.options.mcp_server.host.stainless` | honoured (local) | [F31](../02-spec/f31-mcp-server.md) | 3 | Deprecated in the schema capture. In Stainless it published the server to Stainless hosting at `*.stlmcp.com`. Stainlex hosts nothing: the self-hosted Docker image or Cloudflare Worker replaces it ([publishing handover](publishing-handover.md)). Raises `Migration/HostedServiceKey`. |

---

## Deprecated `node`

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.node` | renamed → `targets.typescript` | [F21](../02-spec/f21-typescript.md) | 1 | Deprecated by Stainless in favour of `typescript`. Its sub-keys are read as `targets.typescript.*`. If both are present, the config is rejected, because stainlex cannot know which one is authoritative. Raises `Migration/DeprecatedTarget`. See [compatibility mode](compatibility-mode.md). |
| `targets.node.package_name` | renamed → `targets.typescript.package_name` | [F21](../02-spec/f21-typescript.md) | 1 | Read as the `targets.typescript` key of the same path, under the `targets.node` row above. |
| `targets.node.publish.npm` | renamed → `targets.typescript.publish.npm` | [F39](../02-spec/f39-publishing.md) | 2 | Read as the `targets.typescript` key of the same path, under the `targets.node` row above. Boolean only under `node`. |
| `targets.node.options.browser.state` | renamed → `targets.typescript.options.browser.state` | [F21](../02-spec/f21-typescript.md) | 1 | Read as the `targets.typescript` key of the same path, under the `targets.node` row above. |
| `targets.node.options.mcp_server` | renamed → `targets.typescript.options.mcp_server` | [F31](../02-spec/f31-mcp-server.md) | 3 | Read as the `targets.typescript` key of the same path, under the `targets.node` row above. |

---

## Python

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.python` | honoured | [F22](../02-spec/f22-python.md) | 2 | |
| `targets.python.package_name` | honoured | [F22](../02-spec/f22-python.md) | 2 | The import name, which is public surface. |
| `targets.python.project_name` | honoured | [F22](../02-spec/f22-python.md) | 2 | The PyPI distribution name. |
| `targets.python.publish.pypi` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | |
| `targets.python.publish.pypi.auth_method` | honoured | [F39](../02-spec/f39-publishing.md) | 2 | api-token or oidc. OIDC needs uv and edition `python.2025-11-20` or later; the trusted publisher names `publish-pypi.yml` (raw 08). |
| `targets.python.publish.pypi.release_environment` | honoured | [F39](../02-spec/f39-publishing.md) | 2 |  |
| `targets.python.publish.pypi.package_name` | renamed → `targets.python.project_name` | [F39](../02-spec/f39-publishing.md) | 2 | Deprecated by Stainless in favour of `project_name`; raises Stainless's `Python/PyPiPackageNameDeprecated` (Warning). |
| `targets.python.options.use_uv` | honoured | [F22](../02-spec/f22-python.md) | 2 | The default flips to uv at edition `python.2025-11-20`. |
| `targets.python.options.use_eager_iterables` | honoured | [F22](../02-spec/f22-python.md) | 2 | Found only in the schema capture. |
| `targets.python.options.python_version_range` | honoured | [F22](../02-spec/f22-python.md) | 2 | |
| `targets.python.options.websockets_extra_name` | honoured | [F22](../02-spec/f22-python.md) | 2 | The extra's name is public surface (`pip install pkg[name]`). |
| `targets.python.options.standardwebhooks_extra_name` | honoured | [F22](../02-spec/f22-python.md) | 2 | As above. |

---

## Go

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.go` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.package_name` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.module_path` | honoured | [F23](../02-spec/f23-go.md) | 2 | raw 02 writes "`module_path`/`package_name`". **UNCONFIRMED** whether this is a separate key; it is accepted and must agree with `go_module_path_override` if both are set. |
| `targets.go.options.go_module_path_override` | honoured | [F23](../02-spec/f23-go.md) | 2 | The module path is public surface. |
| `targets.go.options.option_package_name` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.client_name` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.go_language_version` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.code_style` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.enable_v2` | honoured | [F23](../02-spec/f23-go.md) | 2 | Selects the v2 generator's surface (`param.Opt[T]` and related types). |
| `targets.go.options.union_property_getters` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.subtle_union_naming` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.remove_params_suffix` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.path_param_encoding` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.escape_html_in_json` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.nullable_map_items` | honoured | [F23](../02-spec/f23-go.md) | 2 | |
| `targets.go.options.back_compat_options_field_name` | honoured | [F23](../02-spec/f23-go.md) | 2 | |

---

## Java and Kotlin

Kotlin takes the same keys as Java (raw 02).

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.java` | honoured | [F24](../02-spec/f24-java.md) | 5 | |
| `targets.java.reverse_domain` | honoured | [F24](../02-spec/f24-java.md) | 5 | The package root, which is public surface. |
| `targets.java.publish.maven` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.java.publish.maven.group_id` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | Maven coordinates are public surface. |
| `targets.java.publish.maven.artifact_id` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.java.publish.maven.sonatype_platform` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | portal or ossrh. |
| `targets.java.publish.maven.sonatype_host` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.java.publish.docs` | honoured | [F24](../02-spec/f24-java.md) | 5 | raw 02 places it under `publish`. raw 01 lists it alongside `maven` without a path, so the placement is **UNCONFIRMED**. |
| `targets.java.publish.proguard` | honoured | [F24](../02-spec/f24-java.md) | 5 | Placement as above. |
| `targets.java.publish.graalvm_metadata` | honoured | [F24](../02-spec/f24-java.md) | 5 | Placement as above. |
| `targets.java.publish.spring_boot_starter` | honoured | [F24](../02-spec/f24-java.md) | 5 | Placement as above. |
| `targets.java.options.gradle_properties` | honoured | [F24](../02-spec/f24-java.md) | 5 | |
| `targets.java.options.gradle_properties.jvm_min_memory` | honoured | [F24](../02-spec/f24-java.md) | 5 | Default `2g`. |
| `targets.java.options.gradle_properties.jvm_max_memory` | honoured | [F24](../02-spec/f24-java.md) | 5 | Default `8g`. |
| `targets.kotlin` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | |
| `targets.kotlin.reverse_domain` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | |
| `targets.kotlin.publish.maven` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | Same sub-keys as Java. |
| `targets.kotlin.publish.maven.group_id` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.kotlin.publish.maven.artifact_id` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.kotlin.publish.maven.sonatype_platform` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.kotlin.publish.maven.sonatype_host` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | |
| `targets.kotlin.publish.docs` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | Placement **UNCONFIRMED**, as for Java. |
| `targets.kotlin.publish.proguard` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | |
| `targets.kotlin.publish.graalvm_metadata` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | |
| `targets.kotlin.publish.spring_boot_starter` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | |
| `targets.kotlin.options.gradle_properties` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | |
| `targets.kotlin.options.gradle_properties.jvm_min_memory` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | Default `2g`. |
| `targets.kotlin.options.gradle_properties.jvm_max_memory` | honoured | [F25](../02-spec/f25-kotlin.md) | 5 | Default `8g`. |

---

## Ruby, PHP and C#

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.ruby` | honoured | [F26](../02-spec/f26-ruby.md) | 5 | |
| `targets.ruby.gem_name` | honoured | [F26](../02-spec/f26-ruby.md) | 5 | |
| `targets.ruby.package_name` | honoured | [F26](../02-spec/f26-ruby.md) | 5 | |
| `targets.ruby.publish.rubygems` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | Uses `GEM_HOST_API_KEY`. |
| `targets.ruby.options.client_name` | honoured | [F26](../02-spec/f26-ruby.md) | 5 | |
| `targets.php` | honoured | [F27](../02-spec/f27-php.md) | 5 | |
| `targets.php.package_name` | honoured | [F27](../02-spec/f27-php.md) | 5 | |
| `targets.php.composer_package_name` | honoured | [F27](../02-spec/f27-php.md) | 5 | |
| `targets.php.composer_repository_url` | honoured | [F27](../02-spec/f27-php.md) | 5 | Found only in the schema capture. |
| `targets.php.options` | honoured | [F27](../02-spec/f27-php.md) | 5 | No options are defined; an empty object is accepted. |
| `targets.php.publish.packagist` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | Uses `PACKAGIST_USERNAME` and `PACKAGIST_SAFE_KEY`. |
| `targets.csharp` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | |
| `targets.csharp.package_name` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | |
| `targets.csharp.publish.nuget` | honoured | [F39](../02-spec/f39-publishing.md) | 5 | Uses `NUGET_API_KEY`. |
| `targets.csharp.strong_name` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | |
| `targets.csharp.strong_name.originator_key` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | raw 02. |
| `targets.csharp.strong_name.public_key` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | raw 02. |
| `targets.csharp.options.language_version` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | |
| `targets.csharp.options.dotnetStandardTests` | honoured | [F28](../02-spec/f28-csharp.md) | 5 | raw 02. **UNCONFIRMED** effect. |

---

## Terraform, CLI, OpenAPI and SQL

| Key | Status | Owner | Phase | Notes |
|---|---|---|---|---|
| `targets.terraform` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Requires the `go` target. The repository must be named `terraform-provider-<name>`. |
| `targets.terraform.provider_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Provider and resource names are public surface. |
| `targets.terraform.publish.hashicorp_registry` | honoured | [F39](../02-spec/f39-publishing.md) | 6 | GPG key, RSA or DSA. |
| `targets.terraform.options.infer_all_services` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | raw 02. |
| `targets.terraform.options.go_sdk_package` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | raw 02. |
| `targets.terraform.options.go_sdk_version` | honoured | [F29](../02-spec/f29-terraform.md) | 6 |  |
| `targets.terraform.options.go_module_path_override` | honoured | [F29](../02-spec/f29-terraform.md) | 6 |  |
| `targets.terraform.options.go_language_version` | honoured | [F29](../02-spec/f29-terraform.md) | 6 |  |
| `targets.terraform.options.generate_docs` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | raw 02. |
| `targets.terraform.options.timeouts` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | raw 02. |
| `targets.terraform.options.timeouts.name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `targets.terraform.options.timeouts.default` | honoured | [F29](../02-spec/f29-terraform.md) | 6 |  |
| `targets.terraform.options.data_source` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | raw 02. |
| `targets.terraform.options.data_source.filtering.find_one_by_property_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `targets.terraform.options.data_source.response_items.collection_property_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `targets.terraform.options.data_source.response_items.default_max_rows` | honoured | [F29](../02-spec/f29-terraform.md) | 6 |  |
| `targets.terraform.options.data_source.response_items.max_rows_property_name` | honoured | [F29](../02-spec/f29-terraform.md) | 6 | Attribute name, so public surface. |
| `targets.cli` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | |
| `targets.cli.binary_name` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | The binary name is public surface. |
| `targets.cli.default_format` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | raw 02. |
| `targets.cli.default_json_get_format` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | raw 02. |
| `targets.cli.default_error_format` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | raw 02. |
| `targets.cli.options.go_module_path_override` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 |  |
| `targets.cli.options.go_sdk_package` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 | The Go SDK the CLI wraps. |
| `targets.cli.options.go_sdk_version` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 |  |
| `targets.cli.options.go_language_version` | honoured | [F30](../02-spec/f30-cli-target.md) | 3 |  |
| `targets.cli.publish.homebrew` | honoured | [F39](../02-spec/f39-publishing.md) | 3 | Uses `HOMEBREW_TAP_GITHUB_TOKEN`. |
| `targets.cli.publish.homebrew.tap_repo` | honoured | [F39](../02-spec/f39-publishing.md) | 3 |  |
| `targets.cli.publish.homebrew.homepage` | honoured | [F39](../02-spec/f39-publishing.md) | 3 |  |
| `targets.cli.publish.homebrew.description` | honoured | [F39](../02-spec/f39-publishing.md) | 3 |  |
| `targets.cli.publish.macos` | honoured | [F39](../02-spec/f39-publishing.md) | 3 | raw 02. Notarization uses the `MACOS_*` secrets. |
| `targets.cli.publish.release_environment` | honoured | [F39](../02-spec/f39-publishing.md) | 3 | raw 02. |
| `targets.openapi` | honoured | [F32](../02-spec/f32-openapi-target.md) | 5 | Built early, in phase 3 (M20), as a preview: `build` skips it until task 1568. |
| `targets.openapi.options.files.*` | honoured | [F32](../02-spec/f32-openapi-target.md) | 5 | For example `openapi.with-code-samples.yml`. |
| `targets.openapi.options.files.*.with` | honoured | [F32](../02-spec/f32-openapi-target.md) | 5 | code-samples and/or transforms. |
| `targets.sql` | honoured | [F33](../02-spec/f33-sql-target.md) | 6 | Experimental in Stainless. |
| `targets.sql.extension_name` | honoured | [F33](../02-spec/f33-sql-target.md) | 6 | |
| `targets.sql.options` | honoured | [F33](../02-spec/f33-sql-target.md) | 6 | No options are defined; an empty object is accepted. |
| `targets.sql.publish.pgxn` | honoured | [F39](../02-spec/f39-publishing.md) | 6 | |

**One stainlex-only target: `targets.docs`.** It turns the docs site on ([F45](../02-spec/f45-docs-site.md), M20). It is not a
Stainless key, so it has no row above and is not in the counts. It takes only the generic target keys. A Stainless docs
project was configured in its own `astro.config.ts`, not in `stainless.yml`; the
[guide](../../docs/guides/docs-site/from-stainless-docs.md) maps those options.

---

## Language names used by `skip` and `only`

Several keys elsewhere in the config accept a list of language names: `resources.*.skip`,
`resources.*.only`, the method and model equivalents, and `x-stainless-skip`. Stainless documented these
values ([raw 01 §2](../99-method/raw/01-config-schema.md)):

node, typescript, python, go, java, kotlin, ruby, terraform, cli, php, csharp, sql, http, openapi

Stainlex accepts all of them. `node` is treated as `typescript`. `http` is accepted and applied to the
code samples and docs that show raw HTTP calls ([F36](../02-spec/f36-code-samples.md)); **UNCONFIRMED:**
anything else it affected in Stainless.
