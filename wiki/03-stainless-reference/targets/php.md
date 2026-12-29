---
title: PHP target
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/php/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/changelog/php-generator-general-availability
  - https://github.com/anthropics/anthropic-sdk-php
retrieved: 2026-10-28
---

# PHP target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `php` target did, so stainlex's
[F27](../../02-spec/f27-php.md) can match it.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [PHP] | https://www.stainless.com/docs/sdks/php/ |
| [R] | https://www.stainless.com/docs/reference/config/ (PHP section) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [GA] | https://www.stainless.com/changelog/php-generator-general-availability |
| [AP] | https://github.com/anthropics/anthropic-sdk-php (README) |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) (dodopayments-php, anthropic-php READMEs) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Fully supported**; general availability announced **2026-01-08** [PHP], [GA].
- Showcase repos: anthropic-sdk-php, stagehand-php, dodopayments-php [PHP].

## Supported runtime versions

- PHP 8.1+ observed in generated READMEs [AP], [raw 02]; the docs and GA post state no minimum [PHP],
  [GA]. Generator default **UNCONFIRMED**.
- HTTP goes through a PSR-18 client; users without one install e.g. Guzzle [AP]. The GA post says the
  HTTP stack is built on PHP-FIG standards [GA]. Use of PSR-17 factories is **UNCONFIRMED**.

## Language-specific API shape

- **Client.** `new Client(apiKey: ...)` with named arguments; namespace root from `package_name` (e.g.
  `Acme\Client`) [R], [AP].
- **Method call shape.** Named arguments on resource methods (`$client->messages->create(maxTokens: ...,
  model: ...)`), or an equivalent params class; typed array shapes are annotated for static analysis
  [AP], [GA]. Per-call options through a `requestOptions:` argument [AP], [raw 02].
- **Models.** Lightweight value objects implementing interfaces such as `ArrayAccess` and `Stringable`,
  with `::with()` style copies; automatic conversion of times and integers [GA], [raw 02].
- **Pagination.** Page objects implement `IteratorAggregate`; a `pagingEachItem()` helper walks items
  [GA], [raw 02].
- **Streaming.** A `stream: true` style request returns an iterator consumed with `foreach`; SSE and JSONL;
  resources clean up automatically [S], [GA].
- **Escape hatches.** Raw and undocumented requests (`client->request`), `extraQueryParams`,
  `extraBodyParams`, `extraHeaders`, and access to the underlying transport [GA], [raw 02].
- **Names.** Types the generator cannot name get a placeholder (`Php/UnnamedType`) [D].
- Shared behaviour: [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change |
|---|---|
| `php.2025-10-08` | Initial edition; used when the target has no `edition` [PHP] |

The top-level `edition` does not cascade into this target [E]. See [editions](../editions.md).

## `targets.php` keys

Source for every row: [R], unless stated.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.php.package_name` | string (required) | — | Root namespace used inside the library (e.g. `Acme\Client`) |
| `targets.php.composer_package_name` | string | placeholder value [SCH] | Composer/Packagist name, `vendor/package` form |
| `targets.php.composer_repository_url` | string (URL) | — | Schema-only key [SCH]: repository URL used by Composer and Packagist |
| `targets.php.edition` | `php.2025-10-08` \| string | oldest | Target edition |
| `targets.php.readme_title` | string | — | README heading |
| `targets.php.production_repo` | string \| null | — | Linked production repo, optional `#branch` |
| `targets.php.screencast` | string | — | README screencast URL |
| `targets.php.skip` | boolean | false | Skip this target |
| `targets.php.keep_files` | string[] | — | Paths codegen must not delete |
| `targets.php.publish.packagist` | boolean | — | Publish releases to Packagist |
| `targets.php.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra GitHub Release files |
| `targets.php.publish.release.branch` | string | — | release-please target branch |
| `targets.php.publish.release.prerelease` | boolean | — | Mark releases as pre-releases |
| `targets.php.options` | empty object | — | Declared but has no documented keys |

`targets.php.publish` itself is optional for PHP, unlike most SDK targets [R].

## Registry and secrets

- **Packagist** [PHP]: set `composer_package_name` first (it must be free on Packagist and follow Composer
  naming); connect a Packagist account to GitHub and submit the production repo, which **must be public**;
  copy the "Safe API Token"; add repository secrets `PACKAGIST_USERNAME` and `PACKAGIST_SAFE_KEY`; the
  Stainless GitHub app (or a Stainless API key) must be available to the repo's Actions.

Shared mechanics: [repo and release](../repo-and-release.md).

## Stainlex owner

- [F27 PHP target](../../02-spec/f27-php.md); publishing [F39](../../02-spec/f39-publishing.md).
- Keys: [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  shared runtime: [SDK runtime features](../sdk-runtime-features.md).

## Open items

- **UNCONFIRMED:** default PHP floor; PSR-17 use; default timeout; retry defaults in PHP (assumed shared
  contract); full list of `requestOptions` keys.
