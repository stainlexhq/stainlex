---
title: Config reference — targets
sources:
  - https://www.stainless.com/docs/reference/config/
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/publish/
retrieved: 2026-10-28
---

# Config reference — `targets`

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This sub-page of the [config reference](config-reference.md) lists every
`targets.<lang>` key. The language-specific behaviour behind them is on the [target pages](targets/index.md).

**Sources** (all retrieved 2026-10-28; archive copies are at `https://web.archive.org/web/2026*/<url>`):

| Key | Source |
|---|---|
| [R] | https://www.stainless.com/docs/reference/config/ |
| [S] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json |

Every row comes from [R] unless it is marked [S].

## Keys shared by every target

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.*.edition` | `<lang>.YYYY-MM-DD` | no | the oldest edition for that target | The target edition. It is independent of the top-level edition. | [F3](../02-spec/f03-editions.md) |
| `targets.*.production_repo` | `org/repo[#branch]` or null | no (yes for terraform) | none (staging only) | The customer-owned repo to publish from, with an optional target branch. | [F37](../02-spec/f37-custom-code-preservation.md) |
| `targets.*.readme_title` | string | no | — | The README heading, in the form `<Title> API Library`. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `targets.*.screencast` | URL | no | — | A demo video for the README: .mp4, .webm or .mov, under 10 MB. | [F34](../02-spec/f34-readme-and-repo-scaffolding.md) |
| `targets.*.skip` | boolean | no | — | Turns off generation for this target. | [F20](../02-spec/f20-target-contract.md) |
| `targets.*.keep_files` | string[] | no | — | Repo paths that codegen must never delete. | [F37](../02-spec/f37-custom-code-preservation.md) |
| `targets.*.publish.github.release_assets` | (path or `{name, path}`)[] | yes, in this form | — | Extra files attached to each GitHub Release. | [F39](../02-spec/f39-publishing.md) |
| `targets.*.publish.github.release_assets[].name` | string | no | — | Display name for the asset. | [F39](../02-spec/f39-publishing.md) |
| `targets.*.publish.github.release_assets[].path` | string | yes | — | Path to the asset, relative to the repo root. | [F39](../02-spec/f39-publishing.md) |
| `targets.*.publish.release.branch` | string | no | `main` [S] | The branch release-please targets. | [F38](../02-spec/f38-versioning-and-release.md) |
| `targets.*.publish.release.prerelease` | boolean | no | `true` [S] | Whether GitHub Releases are marked as pre-releases. | [F38](../02-spec/f38-versioning-and-release.md) |

## TypeScript — `targets.typescript`

Editions: `typescript.2025-10-08` and `typescript.2025-10-10`. See [TypeScript](targets/typescript.md).

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.typescript.package_name` | string | yes | — | Name of the npm package and the import. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.publish.npm` | boolean or object | yes | — | Publish to npm. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.publish.npm.auth_method` | `access-token` or `oidc` | no | `access-token` [S] | How the npm publish authenticates. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.publish.npm.release_environment` | string | no | — | GitHub environment for the publish workflow. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.publish.jsr` | boolean or object | no | — | Publish to JSR. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.publish.jsr.package_name` | string | yes, in this form | — | The JSR package name. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.publish.jsr.use_access_token` | boolean | no | OIDC | Use an access token instead of OIDC. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.publish.jsr.release_environment` | string | no | — | GitHub environment for the publish workflow. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.options.browser.state` | `allow`, `disallow` or `dangerous_allow` | no | `allow` [S] | Whether the SDK runs in browsers. `dangerous_allow` requires an explicit opt-in flag. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.browser.message` | string | no | — | The error thrown when the SDK is used in a browser that is not allowed. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.browser.headers` | map | no | — | Headers sent on requests made from browsers. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.node_migration.previous_version` | string | yes, in this form | — | Version string used in the node→typescript migration guide. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.node_migration.migrated_version` | string | yes, in this form | — | Target version string used in the migration guide. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.enable_treeshaking` | boolean | no | — | Lets users import a subset of resources, for smaller bundles. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.package_manager` | `pnpm` or `yarn` | no | `yarn` [S]; pnpm from `typescript.2025-10-10` | Package manager used to build the SDK. | [F21](../02-spec/f21-typescript.md) |
| `targets.typescript.options.mcp_server` | boolean or object | no | — | Generates an MCP server in `packages/mcp-server`. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.package_name` | string | no | `<typescript-package>-mcp` | Name of the MCP package. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.enable_code_tool` | boolean | no | `true` [S] | Code-execution tool: runs model-written TypeScript against the SDK in a sandbox. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.enable_docs_tool` | boolean | no | `true` [S] | SDK docs-search tool. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.enable_get_agentic_help_tool` | boolean | no | — | **Deprecated** [S]: the tool was removed. Present only in the schema. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.generate_cloudflare_worker` | boolean | no | — | Emits a Cloudflare Worker that serves as a remote MCP server with its own OAuth. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.instructions` | string | no | none | Instructions sent to the client when the server initialises. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.oauth_resource_metadata.authorization_servers` | string[] | yes, in this form | — | OAuth authorisation servers advertised over Streamable HTTP. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.oauth_resource_metadata.scopes_supported` | string[] | no | — | Scopes advertised. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.publish.docker` | false, image name, or object | no | — | Docker image publishing. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.options.mcp_server.publish.docker.image_name` | string | yes, in this form | — | Image name, for example `myorg/my-api-mcp`. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.options.mcp_server.publish.docker.registry` | string | no | `docker.io` [S] | Registry to push to. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.options.mcp_server.publish.docker.release_environment` | string | no | — | GitHub environment for the Docker workflow. | [F39](../02-spec/f39-publishing.md) |
| `targets.typescript.options.mcp_server.publish.github.release_assets` | as shared key | no | — | Release assets for the MCP package. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.publish.release.branch` | string | no | `main` [S] | Release branch for the MCP package. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.publish.release.prerelease` | boolean | no | `true` [S] | Whether MCP releases are marked as pre-releases. | [F31](../02-spec/f31-mcp-server.md) |
| `targets.typescript.options.mcp_server.host.stainless` | boolean | yes, in this form | — | **Deprecated** [S]: published the server to Stainless hosting, which became a dashboard toggle. Present only in the schema. | [F31](../02-spec/f31-mcp-server.md) |

## Node (deprecated) — `targets.node`

`targets.node` is deprecated in favour of `typescript`. Its only edition is `node.2025-10-08`. It accepts the
TypeScript keys `package_name`, `publish.npm` (boolean only), `publish.jsr.*`, `options.mcp_server.*` and
`options.browser.*`, with the same meanings.

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.node.package_name` | string | yes | — | Package name. | [F21](../02-spec/f21-typescript.md) |
| `targets.node.publish.npm` | boolean | yes | — | Publish to npm. | [F39](../02-spec/f39-publishing.md) |
| `targets.node.options.browser.state` | as TypeScript | no | — | Browser support. | [F21](../02-spec/f21-typescript.md) |
| `targets.node.options.mcp_server` | as TypeScript | no | — | MCP server. | [F31](../02-spec/f31-mcp-server.md) |

## Python — `targets.python`

Editions: `python.2025-10-08` and `python.2025-11-20`. See [Python](targets/python.md).

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.python.package_name` | string | yes | — | Import name. | [F22](../02-spec/f22-python.md) |
| `targets.python.project_name` | string | no | `package_name` | The `pip install` distribution name. | [F22](../02-spec/f22-python.md) |
| `targets.python.publish.pypi` | boolean or object | yes | — | Publish to PyPI. | [F39](../02-spec/f39-publishing.md) |
| `targets.python.publish.pypi.auth_method` | `api-token` or `oidc` | no | `api-token` [S] | How the PyPI publish authenticates. | [F39](../02-spec/f39-publishing.md) |
| `targets.python.publish.pypi.release_environment` | string | no | — | GitHub environment for the publish workflow. | [F39](../02-spec/f39-publishing.md) |
| `targets.python.publish.pypi.package_name` | string | no | — | Deprecated in favour of `project_name` (`Python/PyPiPackageNameDeprecated`). | [F39](../02-spec/f39-publishing.md) |
| `targets.python.options.use_uv` | boolean | no | true from `python.2025-11-20` | Use uv rather than Rye. | [F22](../02-spec/f22-python.md) |
| `targets.python.options.use_eager_iterables` | boolean | no | — | Generate an eager iterable type so that Pydantic validates items up front. Present only in the schema [S]. | [F22](../02-spec/f22-python.md) |
| `targets.python.options.python_version_range` | string | no | `>= 3.9` [S] | Supported Python range. | [F22](../02-spec/f22-python.md) |
| `targets.python.options.websockets_extra_name` | string | no | — | Rename the WebSocket extra. | [F22](../02-spec/f22-python.md) |
| `targets.python.options.standardwebhooks_extra_name` | string | no | — | Rename the Standard Webhooks extra. | [F22](../02-spec/f22-python.md) |

## Go — `targets.go`

Editions: `go.2025-10-08`, `go.2026-2-3`, `go.2026-03-10` and `go.2026-04-15`. The changes in the three newer
editions are UNCONFIRMED. See [Go](targets/go.md).

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.go.package_name` | string | yes | — | Name of the root package. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.go_module_path_override` | string | no | `{host}/{repo}` | Overrides the module path. The major-version suffix is still appended. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.option_package_name` | string | no | `option` [S] | Name of the options package. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.client_name` | string | no | `Client` [S] | Name of the client struct; the constructor becomes `New<Name>`. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.go_language_version` | string | no | — | Go version used. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.code_style` | `v2`, `v2_migration`, `v1` or null | no | — | Undocumented; its meaning is UNCONFIRMED. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.enable_v2` | boolean (prose also mentions `migration`) | no | `false` | Turns on the V2 generator, which is not backward compatible with V1. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.union_property_getters` | boolean | no | `true` [S] | Getters for nested union properties. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.subtle_union_naming` | boolean | no | — | Drops the `-Union` suffix and the `Of-` prefix from union names. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.remove_params_suffix` | boolean | no | — | Drops the `-Param` suffix (V2 only). | [F23](../02-spec/f23-go.md) |
| `targets.go.options.path_param_encoding` | boolean | no | true | `false` stops path params being URI-encoded. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.escape_html_in_json` | boolean | no | true | Matches the stdlib behaviour of escaping HTML in JSON. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.nullable_map_items` | boolean | no | true from `go.2026-04-15` | Uses pointers for nullable items inside maps and arrays. | [F23](../02-spec/f23-go.md) |
| `targets.go.options.back_compat_options_field_name` | boolean | no | `true` [S] | `false` makes the `Options` field on client and service structs private. | [F23](../02-spec/f23-go.md) |

## Java and Kotlin — `targets.java`, `targets.kotlin`

Both targets accept the same keys, each with the edition `<lang>.2025-10-08`. See [Java](targets/java.md) and
[Kotlin](targets/kotlin.md).

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.java.reverse_domain` | string | yes | — | Base package, for example `com.example.api`. | [F24](../02-spec/f24-java.md) |
| `targets.java.publish.maven` | boolean or object | yes | — | Publish to Maven Central. | [F39](../02-spec/f39-publishing.md) |
| `targets.java.publish.maven.group_id` | string | no | `reverse_domain` | Maven groupId. | [F39](../02-spec/f39-publishing.md) |
| `targets.java.publish.maven.artifact_id` | string | no | `<org>-java` | Maven artifactId. | [F39](../02-spec/f39-publishing.md) |
| `targets.java.publish.maven.sonatype_platform` | `portal` or `ossrh` | no | `ossrh` [S] | Sonatype flow to use. New accounts should use `portal`. | [F39](../02-spec/f39-publishing.md) |
| `targets.java.publish.maven.sonatype_host` | string | no | `s01.oss.sonatype.org` [S] | Sonatype host. | [F39](../02-spec/f39-publishing.md) |
| `targets.java.publish.docs` | boolean | no | `true` [S] | Ship HTML docs in the JAR. | [F24](../02-spec/f24-java.md) |
| `targets.java.publish.proguard` | boolean | no | `true` [S] | Ship ProGuard keep rules. | [F24](../02-spec/f24-java.md) |
| `targets.java.publish.graalvm_metadata` | boolean | no | — | Ship GraalVM reachability metadata. | [F24](../02-spec/f24-java.md) |
| `targets.java.publish.spring_boot_starter` | boolean | no | — | Publish a Spring Boot starter artifact. | [F24](../02-spec/f24-java.md) |
| `targets.java.options.gradle_properties.jvm_min_memory` | string | no | `2g` | Gradle JVM minimum heap. | [F24](../02-spec/f24-java.md) |
| `targets.java.options.gradle_properties.jvm_max_memory` | string | no | `8g` | Gradle JVM maximum heap. | [F24](../02-spec/f24-java.md) |
| `targets.kotlin.reverse_domain` | string | yes | — | As for Java. | [F25](../02-spec/f25-kotlin.md) |
| `targets.kotlin.publish.maven` | boolean or object | yes | — | As for Java, including `group_id`, `artifact_id`, `sonatype_platform` and `sonatype_host`. | [F39](../02-spec/f39-publishing.md) |
| `targets.kotlin.publish.maven.group_id` | string | no | `reverse_domain` | Maven groupId. | [F39](../02-spec/f39-publishing.md) |
| `targets.kotlin.publish.maven.artifact_id` | string | no | `<org>-java` per [R] (the Kotlin suffix is UNCONFIRMED) | Maven artifactId. | [F39](../02-spec/f39-publishing.md) |
| `targets.kotlin.publish.maven.sonatype_platform` | `portal` or `ossrh` | no | `ossrh` [S] | Sonatype flow to use. | [F39](../02-spec/f39-publishing.md) |
| `targets.kotlin.publish.maven.sonatype_host` | string | no | `s01.oss.sonatype.org` [S] | Sonatype host. | [F39](../02-spec/f39-publishing.md) |
| `targets.kotlin.publish.docs` | boolean | no | `true` [S] | Ship HTML docs. | [F25](../02-spec/f25-kotlin.md) |
| `targets.kotlin.publish.proguard` | boolean | no | `true` [S] | Ship ProGuard rules. | [F25](../02-spec/f25-kotlin.md) |
| `targets.kotlin.publish.graalvm_metadata` | boolean | no | — | Ship GraalVM metadata. | [F25](../02-spec/f25-kotlin.md) |
| `targets.kotlin.publish.spring_boot_starter` | boolean | no | — | Publish a Spring Boot starter. | [F25](../02-spec/f25-kotlin.md) |
| `targets.kotlin.options.gradle_properties.jvm_min_memory` | string | no | `2g` | Gradle JVM minimum heap. | [F25](../02-spec/f25-kotlin.md) |
| `targets.kotlin.options.gradle_properties.jvm_max_memory` | string | no | `8g` | Gradle JVM maximum heap. | [F25](../02-spec/f25-kotlin.md) |

## Ruby, PHP and C#

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.ruby.gem_name` | string | yes | — | Gem name. | [F26](../02-spec/f26-ruby.md) |
| `targets.ruby.package_name` | string or null | no | PascalCase of `gem_name` | Name of the root module. | [F26](../02-spec/f26-ruby.md) |
| `targets.ruby.publish.rubygems` | boolean | yes | — | Publish to RubyGems. | [F39](../02-spec/f39-publishing.md) |
| `targets.ruby.options.client_name` | string | no | `Client` [S] | Name of the client class. | [F26](../02-spec/f26-ruby.md) |
| `targets.php.package_name` | string | yes | — | Root namespace inside the library, for example `Acme\Client`. | [F27](../02-spec/f27-php.md) |
| `targets.php.composer_package_name` | `vendor/name` | no | placeholder [S] | Composer and Packagist name. | [F27](../02-spec/f27-php.md) |
| `targets.php.composer_repository_url` | URL | no | — | Repository URL used by Composer and Packagist. Present only in the schema [S]. | [F27](../02-spec/f27-php.md) |
| `targets.php.publish.packagist` | boolean | yes, in this form | — | Publish to Packagist. Requires a public repo. | [F39](../02-spec/f39-publishing.md) |
| `targets.php.options` | empty object | no | — | No options defined. | [F27](../02-spec/f27-php.md) |
| `targets.csharp.package_name` | string | yes | — | Root namespace and package. | [F28](../02-spec/f28-csharp.md) |
| `targets.csharp.publish.nuget` | boolean | yes | — | Publish to NuGet. | [F39](../02-spec/f39-publishing.md) |
| `targets.csharp.strong_name.originator_key` | base64 .snk | yes, in this form | — | Assembly originator key used for strong naming. | [F28](../02-spec/f28-csharp.md) |
| `targets.csharp.strong_name.public_key` | string | yes, in this form | — | Matching public key. | [F28](../02-spec/f28-csharp.md) |
| `targets.csharp.options.language_version` | `10` or `12` | no | `12` [S] | C# language version (not the .NET version). | [F28](../02-spec/f28-csharp.md) |
| `targets.csharp.options.dotnetStandardTests` | boolean | no | `true` [S] | Also run the tests on .NET 4.6.2, to check .NET Standard 2.0 compatibility. | [F28](../02-spec/f28-csharp.md) |

## Terraform, CLI, OpenAPI and SQL

| Key | Type | Req | Default | Meaning | Owner |
|---|---|---|---|---|---|
| `targets.terraform.provider_name` | string | yes | — | Provider name that users import. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.publish.hashicorp_registry` | boolean | yes | — | Release to the Terraform Registry. The repo must be named `terraform-provider-<name>`. | [F39](../02-spec/f39-publishing.md) |
| `targets.terraform.options.go_module_path_override` | string | no | — | Module path override. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.go_sdk_package` | string | no | — | Go SDK package to depend on. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.go_sdk_version` | string | no | — | Go SDK version to depend on. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.go_language_version` | string | no | — | Go version. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.infer_all_services` | boolean | no | true for new projects | Infer every possible resource and data source. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.generate_docs` | boolean | no | `true` [S] | Generate tfplugindocs documentation. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.timeouts` | boolean or `{name, default}` | no | name `timeouts` [S] | Timeouts attribute on every resource. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.timeouts.name` | string | no | `timeouts` [S] | Attribute name. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.timeouts.default` | ms or ISO 8601 | no | — | Default operation timeout. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.data_source.filtering.find_one_by_property_name` | string | no | `find_one_by` [S] | Filter attribute name. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.data_source.response_items.collection_property_name` | string | no | `items` [S] | List attribute name. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.data_source.response_items.default_max_rows` | number | no | `1000` [S] | Default maximum rows. | [F29](../02-spec/f29-terraform.md) |
| `targets.terraform.options.data_source.response_items.max_rows_property_name` | string | no | `max_items` [S] | Max-rows attribute name. | [F29](../02-spec/f29-terraform.md) |
| `targets.cli.binary_name` | string | no | repository name | Name of the binary. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.default_format` | `auto`, `explore`, `json`, `jsonl`, `pretty`, `raw` or `yaml` | no | — | Default output format. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.default_json_get_format` | same set | no | — | Default format for GET endpoints that return JSON. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.default_error_format` | same set | no | — | Default format for error output. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.options.go_module_path_override` | string | no | — | Module path override. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.options.go_sdk_package` | string | no | — | Go SDK package to wrap. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.options.go_sdk_version` | string | no | — | Go SDK version to wrap. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.options.go_language_version` | string | no | — | Go version. | [F30](../02-spec/f30-cli-target.md) |
| `targets.cli.publish.release_environment` | string | no | `codeflow.release_environment` | GitHub environment for the GoReleaser workflow. | [F39](../02-spec/f39-publishing.md) |
| `targets.cli.publish.macos` | boolean or `{}` | no | — | macOS signing and notarisation. Exact semantics UNCONFIRMED. | [F39](../02-spec/f39-publishing.md) |
| `targets.cli.publish.homebrew.tap_repo` | `org/homebrew-x` | yes, in this form | — | Homebrew tap repository. | [F39](../02-spec/f39-publishing.md) |
| `targets.cli.publish.homebrew.homepage` | URL | no | — | Formula homepage. | [F39](../02-spec/f39-publishing.md) |
| `targets.cli.publish.homebrew.description` | string | no | — | Formula description. | [F39](../02-spec/f39-publishing.md) |
| `targets.openapi.options.files.*.with` | (`code-samples` or `transforms`)[] | yes, in this form | — | Output spec files and what each one contains. | [F32](../02-spec/f32-openapi-target.md) |
| `targets.sql.extension_name` | string | yes | — | PostgreSQL extension name. | [F33](../02-spec/f33-sql-target.md) |
| `targets.sql.publish.pgxn` | boolean | yes | — | Publish to PGXN. | [F39](../02-spec/f39-publishing.md) |
| `targets.sql.options` | empty object | no | — | No options defined. | [F33](../02-spec/f33-sql-target.md) |

**Open items (UNCONFIRMED):**

- The Go docs page shows a `targets.go.module_path` key that [R] and [S] do not define.
- The Terraform docs example uses `package_name` under the target.
- `typescript` `package_manager: npm` appears in a docs comment, but the enum allows only pnpm and yarn.
- The MCP-only blocks `code_exec_permissions` and `oauth_authorization_flow` appear on the MCP docs pages but
  are absent from [R] and [S]. See [MCP](targets/mcp.md).
