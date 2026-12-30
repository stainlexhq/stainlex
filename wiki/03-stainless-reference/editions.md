---
title: Editions
sources:
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/reference/config/
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/typescript/
  - https://www.stainless.com/docs/sdks/python/
  - https://www.stainless.com/docs/sdks/go/
  - https://www.stainless.com/docs/enterprise/pin-sdk-versions/
retrieved: 2026-10-28
---

# Editions

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records Stainless's edition mechanism, which let users opt in to
breaking changes one dated step at a time, and what every documented edition changed.

Stainlex's implementation is [F3](../02-spec/f03-editions.md), following principle
[P9](../01-principles/principles.md).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [R] | https://www.stainless.com/docs/reference/config/ |
| [S] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json |
| [TS] | https://www.stainless.com/docs/sdks/typescript/ |
| [PY] | https://www.stainless.com/docs/sdks/python/ |
| [GO] | https://www.stainless.com/docs/sdks/go/ |
| [PIN] | https://www.stainless.com/docs/enterprise/pin-sdk-versions/ |

## The mechanism

- **Purpose.** An edition is a dated opt-in to changes that break backward compatibility, such as a new
  default or a renamed property. Each edition includes every change up to its date [E].
- **Two kinds.**
  - The **top-level** `edition` (for example `2026-01-30`) covers config and cross-language behaviour.
  - A **language edition** sits inside a target (for example `targets.typescript.edition:
    typescript.2025-10-10`) and covers that target writer only [E].
- **Default is the oldest.** When an `edition` is missing, Stainless uses the oldest available edition, at the
  top level and in every target alike [E].
- **No cascade.** A top-level edition does not flow down into targets. A target without its own `edition`
  gets the oldest language edition [E].
- **Independent adoption.** The top-level and language editions need not match, and targets need not match
  each other, so they can be adopted one language at a time. Stainless sometimes released language editions
  with no top-level counterpart [E].
- **Per-setting opt-outs.** Each breaking default can be switched back off individually (listed below).
- **Unknown values are rejected.** An unknown value raises `Config/UnknownEdition`, an Error
  ([diagnostics](diagnostics-catalogue.md)).
- **Not the same as pinning.** Generator pinning is a separate, Enterprise-only Studio setting that freezes
  the generator version itself [PIN] ([pricing](pricing-and-tiers.md)).

## Top-level editions

| Edition | What changed | Opt-out | Source |
|---|---|---|---|
| `2025-10-08` | The first edition, describing the original behaviour. Used whenever `edition` is absent. | — | [E] |
| `2025-10-10` | A placeholder with no functional change. Stainless made it the default for **new** projects. | — | [E] |
| `2026-01-30` | Per-endpoint security on by default. The SDK sends only the auth schemes allowed by the operation's own `security`, not every configured credential. | `settings.per_endpoint_security: false` | [E] |
| `2026-02-23` | Union variants take their name from the schema `title` before its `#/components/schemas` name. Variants that are models, or that set `x-stainless-variantName`, are unaffected. | `prefer_title_over_refnames: false` (top-level key) | [E] |
| `2026-05-06` | Turns on the V2 OpenAPI normaliser. It fixes V1 bugs: changed meaning, inconsistent simplification, duplicated types caused by inlining, dropped intersection members, orphaned diagnostic locations, and generic metadata winning over specific. It can produce breaking changes. | `settings.normalizer: v1` | [E], [S] |

**Order of variant naming from `2026-02-23`** [E]:

1. model name
2. `x-stainless-variantName`
3. `title`
4. `#/components/schemas` name
5. a generic `UnionVariantN`

Before this edition, steps 3 and 4 were the other way round.

**Discrepancy:** the `edition` enum in [R] stops at `2026-02-23`. The value `2026-05-06` appears only in [E]
and the schema [S].

## Language editions

| Edition | What changed | Opt-out / related key | Source |
|---|---|---|---|
| `typescript.2025-10-08` | Initial TypeScript edition and the default. | — | [TS] |
| `typescript.2025-10-10` | Build package manager changes from yarn to pnpm. | `targets.typescript.options.package_manager` | [TS], [S] |
| `node.2025-10-08` | Only edition of the deprecated `node` target. | — | [R] |
| `python.2025-10-08` | Initial Python edition. | — | [PY] |
| `python.2025-11-20` | Default package manager changes from Rye to uv. uv is a prerequisite for PyPI OIDC publishing. | `targets.python.options.use_uv` | [PY], [R] |
| `go.2025-10-08` | Initial Go edition. It is the only one the Go page describes. | — | [GO] |
| `go.2026-2-3` | Listed in the [R] enum (the date is written this way in the source). Changes UNCONFIRMED. | — | [R] |
| `go.2026-03-10` | Listed in the [R] enum. Changes UNCONFIRMED. | — | [R] |
| `go.2026-04-15` | Makes `nullable_map_items` default to true, so pointers are used for nullable map and array items. Any other changes are UNCONFIRMED. | `targets.go.options.nullable_map_items` | [R] |
| `java.2025-10-08`, `kotlin.2025-10-08`, `ruby.2025-10-08`, `php.2025-10-08`, `csharp.2025-10-08` | The initial, and only, edition for each language. | — | [R] |
| `terraform.2025-10-08`, `cli.2025-10-08`, `openapi.2025-10-08` | The initial, and only, edition for each target. | — | [R] |
| `sql.2025-12-08` | The initial, and only, SQL edition. | — | [R] |

The MCP server has no editions of its own: it follows the TypeScript target's edition. See
[MCP](targets/mcp.md).

## What stainlex keeps

- **Same edition strings, same defaults.** A `stainless.yml` that names an edition gets that edition's
  behaviour. One that names none gets the oldest behaviour ([P9](../01-principles/principles.md)).
- **Opt-outs read the same way.** Every opt-out key listed above is honoured. Generator pinning is free in
  stainlex ([P10](../01-principles/principles.md)).

## Open items (UNCONFIRMED)

- **Go editions.** What `go.2026-2-3` and `go.2026-03-10` change, and the full content of `go.2026-04-15`. No
  Stainless page or changelog entry describes them.
- **Go V3.** The config reference mentions a "Go V3" generator in passing ([config reference](config-reference-targets.md)).
  Nothing else documents it.
- **`settings.normalizer`.** Whether it accepts values other than `v1` (for example `v2` on an older edition).
- **Later editions.** Whether Stainless shipped any further editions after the 2026-05-18 wind-down.
- **The four v2 fixes no source pins (researched 2026-11-02).** The `2026-05-06` entry lists the fixes:
  - changed meaning;
  - inconsistent simplification;
  - dropped intersection members;
  - orphaned diagnostic locations.

  It gives no before-and-after output for any of them. The public adoption diffs found were turbopuffer's
  "normalizer v2 while keeping Query inlined" commits. Each one bundles a config change with the switch,
  so none of them isolates one of the four. These differences, and the kind of v1 union merging, remain
  UNCONFIRMED. See [raw evidence 09](../99-method/raw/09-m1b-research.md) and
  [open questions](../06-decisions/open-questions.md) Q11.
- **Union variant naming (confirmed 2026-11-02).** The `2026-02-23` example falls back to the placeholder
  `UnionVariant0`, so the numbering is 0-based. Its TypeScript example re-cases the title `CustomerPOBox`
  as `Address.CustomerPoBox`.
