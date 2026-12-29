---
title: Key mapping — every Stainless key and extension
sources:
  - https://www.stainless.com/docs/reference/config/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/openapi/extensions/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/reference/editions/ (retrieved 2026-10-28)
  - ../99-method/raw/01-config-schema.md
  - ../99-method/raw/02-sdk-runtime-and-targets.md
  - ../99-method/raw/08-migration-research.md
---

# Key mapping — every Stainless key and extension

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page is the hub of the migration key map. It explains how keys
are classified and which diagnostics stainlex raises, and it links to four sub-pages that between them
list **every documented `stainless.yml` key at every nesting level and every `x-stainless-*` OpenAPI
extension**, each with its owning stainlex feature and build phase.

The rule behind the whole map is decision D5 ([decision log](../06-decisions/decision-log.md)):
`stainlex.yml` is a superset of the *documented* `stainless.yml` keys. "Documented" is the bar because the
live machine schema at `app.stainless.com/config.schema.json` returned HTTP 522 on every attempt on
2026-10-28 ([raw 01 addendum](../99-method/raw/01-config-schema.md)). A Wayback capture of it dated
2026-05-17 was recovered, and keys found only there are mapped too, marked as such. Whether that capture
is the final schema is [D16](../06-decisions/decision-log.md). Principle [P1](../01-principles/principles.md)
applies: no key is ever silently dropped.

---

## The sub-pages

| Page | Covers | Rows |
|---|---|---|
| [Config keys: top level and global sections](key-mapping-config.md) | `edition`, `organization`, `environments`, `client_settings`, `security`, `security_schemes`, `pagination`, `streaming`, `query_settings`, `multipart_settings`, `settings`, `readme`, `openapi`, `custom_casings`, `codeflow`, `constants`, `unspecified_endpoints`, `diagnostics`, `prefer_title_over_refnames` | 184 |
| [Config keys: resources, methods and models](key-mapping-resources.md) | `resources` and everything under it, including the `http`, `webhook_unwrap`, `websocket` and `alias` method variants | 93 |
| [Config keys: targets](key-mapping-targets.md) | `targets` and every per-target key, including the deprecated `targets.node` | 174 |
| [OpenAPI extensions](key-mapping-extensions.md) | All 26 `x-stainless-*` extensions on the extensions page, plus `x-stainless-auth` (config reference) and `x-stainless-go-rename-response-model` (diagnostics reference), the non-prefixed `x-enum-descriptions`, and their documented sub-keys | 42 |

The full behavioural description of each Stainless key is in the reference pages
([config reference](../03-stainless-reference/config-reference.md),
[OpenAPI extensions](../03-stainless-reference/openapi-extensions.md)). The map records only what
stainlex does with each key.

---

## How to read a row

Every row's first column holds exactly one key path in backticks, in this notation:

| Notation | Meaning | Example |
|---|---|---|
| dot | nested object keys | `client_settings.idempotency.header` |
| star | any name in a user-defined map | `resources.*.methods.*.paginated` |
| empty brackets | each entry of an array | `pagination[].type` |
| dot, unescaped | a key whose own name contains a dot, written as in the [config reference](../03-stainless-reference/config-reference.md) | `openapi.code_samples.bump.sh` (the key is `bump.sh`) |

`resources.*` also matches nested sub-resources (`resources.*.subresources.*`), which share the resource
shape. The other columns are **Status**, **Owner** (the stainlex feature responsible, linked into
`../02-spec/`), **Phase** and **Notes**. Phase is the later of the owner's phase, per the
[specification index](../02-spec/index.md), and the phase of the target the key belongs to: a Maven
publishing key is owned by F39 (phase 2) but ships with the Java target in phase 4.

---

## Status values

| Status | Meaning |
|---|---|
| **honoured** | Accepted unchanged, with the same meaning as in Stainless. Implemented by the owning feature in the stated phase. Before that phase ships, the key is still accepted and parsed, but it raises `Config/NotYetHonoured` (below): a Warning if it enables a target not yet shipped (that target is skipped, the others build), an Error if it would change a generated target's output, a Note otherwise. |
| **honoured (local)** | The key was tied to a hosted Stainless service. Stainlex accepts it unchanged and gives it a documented local meaning ([D7](../06-decisions/decision-log.md): self-hosted, no telemetry). It raises the hosted-service note once so the customer knows what changed. |
| **renamed** | Accepted, but read as a different key, which `stainlex migrate` offers to rewrite. It raises a diagnostic: Stainless's own code where one exists (`Config/Deprecated`, Note, or `Python/PyPiPackageNameDeprecated`, Warning), otherwise `Migration/DeprecatedTarget` for `targets.node`. Output is identical either way. |
| **unsupported** | Accepted and parsed, but stainlex cannot honour it. It always raises an Error naming the key. **No documented key is in this state at present.** The status exists so that a future finding can be recorded honestly. |

Where Stainless documentation is unclear about a key's placement or meaning, the row says
**UNCONFIRMED**. Stainlex then accepts the key at every documented placement and records the ambiguity.

---

## Diagnostics raised for configuration

These diagnostic codes are introduced by stainlex (two of them, `Config/NotYetHonoured` and
`Config/UndocumentedKey`, apply to every config, not only migrated ones). The full list of stainlex-only
codes is in [F4](../02-spec/f04-diagnostics.md). They follow the Stainless `Category/Name` shape and the four severities defined in [F4](../02-spec/f04-diagnostics.md). Where
Stainless already had a code for the situation, stainlex reuses it unchanged; for example,
`Config/UnknownEdition` comes from the Stainless editions page
([raw 03 §8](../99-method/raw/03-platform-and-workflow.md)).

| Code | Severity | Raised when |
|---|---|---|
| Config/NotYetHonoured | Warning if it enables a target not yet shipped (target skipped); Error if it changes a generated target's output; Note otherwise | A documented key is present, but the feature that owns it has not shipped in this stainlex version. The message names the key, the owner (for example F29) and its phase. A build that would otherwise silently diverge from Stainless output therefore fails instead. |
| Migration/HostedServiceKey | Note | A key tied to a hosted Stainless service is present. The message states the local meaning stainlex applies (for example, `organization.upload_spec` drives local mock-server tests rather than an upload). |
| Migration/DeprecatedTarget | Warning; Fatal if `targets.typescript` is also present | `targets.node` is present. Stainlex reads it as `targets.typescript`. |
| Migration/AmbiguousConfigFile | Fatal | More than one candidate config file was found, for example `stainless.yml` beside `stainlex.yml` ([compatibility mode §1](compatibility-mode.md)). |
| Config/UndocumentedKey | Warning (Error for an unknown target name, [D18](../06-decisions/decision-log.md)) | A key that appears in no documented Stainless source is present. Stainlex cannot know what it did, so it names the key, suggests the nearest documented key, and leaves the [parity check](output-parity.md) to show whether it mattered ([P1](../01-principles/principles.md)). It is a Warning, not an Error, because the documentation and the 2026-05-17 schema capture are incomplete and a real customer file may hold valid keys missing from both. It can be suppressed only through `diagnostics.ignored` with a `reason`, which records the accepted risk ([P6](../01-principles/principles.md)). |
| Migration/AmbiguousPlacement | Note | A key whose documented placement is ambiguous (for example `targets.typescript.options.package_manager`, which one source places directly under `targets.typescript`) is found at one of its candidate locations. Stainlex honours it there and says which reading it used. |

Diagnostics raised during repo adoption and the parity check are listed on
[repo adoption](repo-adoption.md) and [output parity](output-parity.md). How these codes appear in the
`stainlex migrate` report is shown on [compatibility mode](compatibility-mode.md).

---

## Counts

| | Rows | honoured | honoured (local) | renamed | unsupported |
|---|---|---|---|---|---|
| Config: top level and global | 184 | 176 | 6 | 2 | 0 |
| Config: resources | 93 | 93 | 0 | 0 | 0 |
| Config: targets | 174 | 167 | 1 | 6 | 0 |
| **Config total** | **451** | **436** | **7** | **8** | **0** |
| Extensions (29 names + 13 documented sub-keys) | 42 | 42 | 0 | 0 | 0 |

Counts are by row, and each row is one key path. A row marked **UNCONFIRMED** is still counted as
honoured, because stainlex accepts the key wherever it is documented to appear.

---

## Hosted Stainless pieces that are *not* config keys

Several hosted features were switched on in the Stainless dashboard or Studio, not in `stainless.yml`.
They therefore have no row in the map, but each still needs a replacement. These are covered on
[publishing handover](publishing-handover.md):

| Hosted piece | Where it was switched on | Stainlex replacement |
|---|---|---|
| Hosted MCP at `*.stlmcp.com` | Studio MCP pane toggle ([raw 08 §6](../99-method/raw/08-migration-research.md)) | Self-hosted Docker image or Cloudflare Worker ([F31](../02-spec/f31-mcp-server.md)) |
| Spec URL polling (hourly) | Dashboard, under Release and OpenAPI spec sync ([raw 08 §4](../99-method/raw/08-migration-research.md)) | CI action on spec changes, or a scheduled CI job ([F40](../02-spec/f40-preview-builds-and-ci.md)) |
| Preview packages on `pkg.stainless.com` | Automatic on branch builds ([raw 08 §3](../99-method/raw/08-migration-research.md)) | Preview artefacts from the user's CI ([F40](../02-spec/f40-preview-builds-and-ci.md)) |
| Docs at `*.stldocs.app` | Docs Platform project in `stainless-sdks` | Forked Astro project, self-hosted ([F45](../02-spec/f45-docs-site.md)) |
| Generator version pinning | Studio settings tab (Enterprise) | The `generator_version` pin in the workspace file, a stainlex addition, with the build refusing any other version ([F3](../02-spec/f03-editions.md)) |
| AI commit messages | Organisation setting | Out of scope: commit messages come from the user's own spec PR ([F40](../02-spec/f40-preview-builds-and-ci.md)) |

---

## Keeping this map correct

- **A new key needs a source.** A key is added only with a cited Stainless source; keys are never
  inferred.
- **Rows track the spec.** When a feature page's `stainless_keys` front-matter changes, the matching rows
  here change too. Each key has exactly one owner: the one recorded here, which the reference pages'
  Owner cells and exactly one feature page's `stainless_keys` repeat.
- **Run the checker.** `python tools/verify-wiki.py` checks that every key and extension listed on the
  [config reference](../03-stainless-reference/config-reference.md) and
  [OpenAPI extensions](../03-stainless-reference/openapi-extensions.md) pages appears on these pages.
