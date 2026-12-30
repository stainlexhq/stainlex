---
title: Ruby target
sources:
  - https://www.stainless.com/docs/sdks/ruby/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/changelog/ruby-general-availability
  - https://github.com/anthropics/anthropic-sdk-ruby
retrieved: 2026-10-28
---

# Ruby target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `ruby` target did, so stainlex's
[F26](../../02-spec/f26-ruby.md) can match it.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [RB] | https://www.stainless.com/docs/sdks/ruby/ |
| [R] | https://www.stainless.com/docs/reference/config/ (Ruby section) |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [GA] | https://www.stainless.com/changelog/ruby-general-availability |
| [AR] | https://github.com/anthropics/anthropic-sdk-ruby (README) |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) (openai-ruby README) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Fully supported**; general availability announced **2025-05-06** [RB], [GA]. (Raw 02 had this date
  only from a search snippet; the GA entry confirms it.)
- Showcase repos: anthropic-sdk-ruby, increase-ruby, imagekit-ruby, telnyx-ruby [RB].

## Supported runtime versions

- The GA post names Ruby 3 (for RBS and pattern matching) but no minimum [GA]. Observed floors: Ruby
  3.2+ (anthropic-sdk-ruby) [AR], 3.3+ (raw 02) [raw 02]. Generator default **UNCONFIRMED**.
- Dependencies are minimal: the standard library `net/http` plus `connection_pool` [GA].

## Language-specific API shape

- **Client.** `<RootModule>::Client.new(api_key: ...)`; the key defaults to its environment variable;
  root module and client class names are configurable (`package_name`, `options.client_name`) [R], [AR].
- **Method call shape.** Keyword arguments on resource methods, e.g. `client.messages.create(...)`;
  per-call `request_options:` hash [AR], [raw 02].
- **Types.** Sorbet RBI annotations (no `sorbet-runtime` needed), RBS signatures compatible with steep,
  and YARD docs published to Gemdocs [GA].
- **Models.** `BaseModel` data containers that support pattern matching [GA], [raw 02]; enums are symbols
  and stay open to new values [raw 02].
- **Streaming.** SSE and JSONL streams are Ruby Enumerators (`stream.each`) [GA], [S].
- **Uploads and downloads.** Lazy, with `Pathname` support; also `StringIO` and a `FilePart` helper [GA],
  [raw 02].
- **Raw responses.** `last_response` [raw 02].
- **Undocumented requests.** `client.request` [raw 02].
- **Concurrency.** Thread-safe connection pool [raw 02], [GA].
- **Middleware.** Described as planned at GA [GA]; **UNCONFIRMED** whether it shipped.
- **Limits.** Some pagination types were not yet supported (`Ruby/PaginationTypeUnsupported`); only one
  named model per intersection (`Ruby/MultipleNamedModelsInIntersection`); unsupported schema types pass
  through as `Object` (`Ruby/UnimplementedType`); methods shadowing Ruby built-ins are renamed
  (`Ruby/NameShadowedBuiltin`) [D].
- Shared behaviour: [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change |
|---|---|
| `ruby.2025-10-08` | Initial edition; used when the target has no `edition` [RB] |

The top-level `edition` does not cascade into this target [E]. See [editions](../editions.md).

## `targets.ruby` keys

Source for every row: [R], unless stated.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.ruby.gem_name` | string (required) | — | Gem name |
| `targets.ruby.package_name` | string \| null | PascalCase of `gem_name` (`super-acme` → `SuperAcme`) | Root module name |
| `targets.ruby.edition` | `ruby.2025-10-08` \| string | oldest | Target edition |
| `targets.ruby.readme_title` | string | — | README heading |
| `targets.ruby.production_repo` | string \| null | — | Linked production repo, optional `#branch` |
| `targets.ruby.screencast` | string | — | README screencast URL |
| `targets.ruby.skip` | boolean | false | Skip this target |
| `targets.ruby.keep_files` | string[] | — | Paths codegen must not delete |
| `targets.ruby.publish.rubygems` | boolean (required) | — | Publish to RubyGems |
| `targets.ruby.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra GitHub Release files |
| `targets.ruby.publish.release.branch` | string | — | release-please target branch |
| `targets.ruby.publish.release.prerelease` | boolean | — | Mark releases as pre-releases |
| `targets.ruby.options.client_name` | string | `Client` | Client class name |

## Registry and secrets

- **RubyGems.** Create an API key with the push privilege (with MFA set to "UI and gem signin" and the key's
  MFA requirement off), store it as repository secret `GEM_HOST_API_KEY`, set `gem_name` and
  `publish.rubygems: true` [RB].
- YARD docs appear on Gemdocs automatically [GA].

Shared mechanics: [repo and release](../repo-and-release.md).

## Stainlex owner

- [F26 Ruby target](../../02-spec/f26-ruby.md); publishing [F39](../../02-spec/f39-publishing.md).
- Keys: [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  shared runtime: [SDK runtime features](../sdk-runtime-features.md).

## Open items

- **UNCONFIRMED:** default Ruby floor; middleware support; exact retry/timeout defaults in Ruby (assumed
  to follow the shared contract).
