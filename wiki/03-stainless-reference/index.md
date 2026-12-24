---
title: Stainless reference
---

# Stainless reference — everything Stainless provided

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. This folder records exactly what Stainless did: every config key, OpenAPI
extension, runtime feature, target, diagnostic, edition, workflow, docs capability and pricing tier.
"Full functionality" is measured against it.

The pages are written in our own words. Every claim cites the Stainless documentation URL and the date it
was retrieved. The Stainless docs may disappear with the wind-down, so each source also has an archive
copy at `https://web.archive.org/web/2026*/<url>`. Anything not verified against a source is marked
**UNCONFIRMED**.

Each page maps what it documents onto the stainlex feature that implements it
([specification](../02-spec/index.md)).

| Page | What it covers |
|---|---|
| [Overview](overview.md) | Stainless as a product: inputs, outputs, hosted pieces, customers, and its wind-down status. |
| [Config reference](config-reference.md) | Every `stainless.yml` key at every nesting level: type, default, meaning, and the stainlex feature that owns it. |
| ↳ [Resources, methods and models](config-reference-resources.md) | Every key under `resources.*`, all four method types, and model objects. |
| ↳ [Client and runtime](config-reference-client-and-runtime.md) | `client_settings`, `environments`, `security`, `pagination`, `streaming`, `query_settings`, `multipart_settings`. |
| ↳ [Targets](config-reference-targets.md) | Every `targets.<lang>` key for all 13 targets, with schema defaults. |
| ↳ [README, OpenAPI and settings](config-reference-readme-openapi-settings.md) | `readme`, `openapi`, `settings`, `codeflow`, `custom_casings`, `diagnostics` and the other global keys. |
| [OpenAPI extensions](openapi-extensions.md) | The full `x-stainless-*` catalogue: where each goes in the spec, and what it does. |
| [SDK runtime features](sdk-runtime-features.md) | Behaviour shared by every generated SDK: auth, retries, timeouts, idempotency, pagination, streaming, uploads, errors, webhooks, escape hatches, headers, logging. |
| [TypeScript output observed](typescript-output-observed.md) | The TypeScript shapes seen in public Stainless-generated SDKs (Anthropic, OpenAI, Cloudflare, Knock, Isaacus), each with its package, ref and retrieval date. |
| ↳ [TypeScript output observed, continued](typescript-output-observed-2.md) | AN-M2c rows 11 on: the client namespace, `Logger` and `LogLevel`, and the root re-export modules. |
| [Go output observed (v1)](go-output-observed-v1.md) | The Go shapes seen in four public Stainless SDKs, both the `param.Field` and `param.Opt` surfaces: the fixed runtime set and its licences, vintage differences, initialisms, and the UNCONFIRMED list. |
| ↳ [Go output observed (v1), continued](go-output-observed-v1-2.md) | The Go walking skeleton's runtime files: each one's evidence (banner, identity or UNCONFIRMED) and its H/A diff count. |
| ↳ [Go output observed (v1), part 3](go-output-observed-v1-3.md) | The M5b evidence: the lithic-go and openai-go pins, the fixed-runtime re-diff, the SSE event switch, the Go licence, and a verdict per design §5 Go row. |
| ↳ [Go output observed (v1), part 4](go-output-observed-v1-4.md) | The v1 types and params (M5b task 454): response structs and their metadata, `param.Field` params, enums with `IsKnown()`, interface unions, `shared.Union*` and `…UnionParam`, with what stays refused; and the v1 services and client (task 455). |
| ↳ [Go output observed (v1), part 5](go-output-observed-v1-5.md) | The v2 responses (M5b task 448): field order and `api` tags, constants and `shared/constant`, enums, flattened discriminated response unions, `ToParam` and the params form, with their censuses, two corrections to part 1, and what stays refused. |
| ↳ [Go output observed (v1), part 6](go-output-observed-v1-6.md) | The v2 params (M5b task 449): `param.Opt` and `param.Null`, `,omitzero` and `api` tags, field order, enums and constants in params, query fields and `URLQuery()`, multipart bodies, with their censuses and what stays refused (request unions); the v2 services (M5b task 450): header fields, lists of enums, `Client` and service member clashes. |
| ↳ [Go output observed (v1), part 7](go-output-observed-v1-7.md) | The v2 client (M5b task 451): the environment-variable order of `DefaultClientOptions`, one `WithEnvironment<Name>` per environment, the credential options, and `shared/shared.go` with its root aliases, with what stays refused (a shared model that uses a resource's model).
| ↳ [Go output observed (v1), part 8](go-output-observed-v1-8.md) | The Go credentials (M5c task 458): bearer, header-key, query-key, basic and OAuth2 client-credentials options, and the generated idempotency key, with the pin behind each, what is UNCONFIRMED (basic, OAuth, idempotency have no Go pin) and what stays refused. |
| ↳ [Go output observed (v1), part 9](go-output-observed-v1-9.md) | Raw content, query params and `escape_html_in_json` (M5b task 457): v2 binary and text responses as `*http.Response` and raw `io.Reader` bodies, v1 query params structs, the escape-HTML slot and the `indices` refusal on v2, with the pin behind each, what is UNCONFIRMED and what stays refused. |
| ↳ [Go output observed (v1), part 10](go-output-observed-v1-10.md) | v1 pages (M5b task 464-P): L's `cursor_id` page and K's two next-cursor pages, the v1 paged method and its auto-pager, with the pin behind each, what is UNCONFIRMED and which page forms stay refused. |
| ↳ [Go output observed (v1), part 11](go-output-observed-v1-11.md) | Formats and maps (M7 task 636): `int64`, `int32`, `double`, `float`, `date-time`, `date` and `byte` on each surface and which keep a `format` tag, and `map[string]T` in responses, JSON bodies and the query string, with the pin behind each and what stays refused. |
| ↳ [Go output observed (v1), part 12](go-output-observed-v1-12.md) | Inline objects on v2 (M7 task 636 part B): `<Owner><Field>` response and JSON-body structs declared in field order with inline enums, nested depth-first, with the pin behind each and what stays refused. |
| ↳ [Go output observed (v1), part 13](go-output-observed-v1-13.md) | Sub-resources and path fields (M7 task 636 B2): nested services named from the whole resource path, by value on v2 and by pointer on v1, their models in their own file, and v2 path parameters that are not positional as `path:"…"` params fields, with the pin behind each and what stays refused. |
| ↳ [Go output observed (v1), part 14](go-output-observed-v1-14.md) | Per-method response structs and camelCase wire names (M7 task 636 B3): a v2 response no model declares as the method's own `<Service><Method>Response` struct, camelCase wire names split before the Go initialisms apply (`volumeID`, `FareURL`), with the pin behind each, what is UNCONFIRMED and why OneBusAway's v1 envelopes stay refused. |
| ↳ [Go output observed (v1), part 15](go-output-observed-v1-15.md) | OneBusAway's v1 responses (M7 task 636 B3-v1): the v1 `shared` package and its aliases, v1 inline objects and lists of them, and method responses embedding their `allOf` model last, with the pin behind each, what is UNCONFIRMED and what stays refused. |
| ↳ [Go output observed (v1), part 16](go-output-observed-v1-16.md) | Plural id words written whole (`RouteIDs`), the order of a resource's methods, and a declared model's inline objects in a resource file (M7 parity round 3), with the pin behind each and what stays UNCONFIRMED. |
| ↳ [Go output observed (v1), part 17](go-output-observed-v1-17.md) | An enum inside a body object (a validated `string`), lists and maps of inline objects in a JSON body, a raw body beside query params, and leading `create`/`retrieve` method words (M7 parity round 4), with the pin behind each and what stays UNCONFIRMED. |
| ↳ [Go output observed (v1), part 18](go-output-observed-v1-18.md) | A JSON body that is a declared model held whole, `CPUs` and `MB`, a `text/event-stream` response with no `streaming` block written as a stream, the custom code in `lib/`, and the runtime's `interface{}` against `any` (M7 parity round 4, Go 4b), with the pin behind each and what stays UNCONFIRMED. |
| ↳ [Go output observed (v1), part 19](go-output-observed-v1-19.md) | The Go README sections of the H, K and O template (the v2-only union sections, what is left out and why) and the `api.md` form: Params Types, Response Types and Methods, with the pin behind each (M5b task 467). |
| ↳ [Go output observed (v1), part 20](go-output-observed-v1-20.md) | A user's `go.mod` lines survive regeneration, so the Go parity route carries the custom code's `require` and `replace` lines; `EscapeSJSONKey` as the v2 pins spell it; and hypeman's open check-2 rows (the sub-resource class-clash rename, declared models no method reaches) with their evidence (M7 parity round 4, Go 4c). |
| ↳ [Go output observed (v1), part 21](go-output-observed-v1-21.md) | The Go SDK's `ci.yml` in H, O and K at their pinned SHAs: the `lint` and `test` jobs, `Setup go`, `timeout-minutes: 10`, the fork `if:`, commit-pinned actions, and what the Go target writes, leaves out (P8) and chooses itself (M5b task 466, fix round 1). |
| ↳ [Go output observed (v1), part 22](go-output-observed-v1-22.md) | A dated correction to UNCONFIRMED item 13 (M5b task 471): K and O `field.go` identical once normalised, and O's v1 runtime admitted by identity with L. |
| ↳ [Go output observed (v1), part 23](go-output-observed-v1-23.md) | Go never takes the SDK model's class-clash rename of a declared model (H's `SnapshotSchedule`, K's `ChannelData`), so the Go target writes each model under its name before the rename; and "Go leaves out a declared model no method reaches" unless `force_generation` keeps it: one pin, adopted under D113, UNCONFIRMED (M7 parity round 4, Go 4d). |
| [Python output observed (v1)](python-output-observed-v1.md) | The Python SDK shape seen in three public Stainless-generated repos (Anthropic, Isaacus, OneBusAway): the banner rule, a vintage drift table, topics 1 to 5, and the UNCONFIRMED list. |
| ↳ [Python output observed (v1), continued](python-output-observed-v1-2.md) | Topics 6 to 14: resources, streaming, pagination, errors, uploads, query serialisation, tests, scripts and CI, README and `api.md`. |
| ↳ [Python output observed (v1), part 3](python-output-observed-v1-3.md) | M5 task 400: lithic-python v0.130.0 pinned (surface only) and read beside openai-python, covering environments (`ENVIRONMENTS` and `environment=`), the two webhook shapes, WebSockets, OAuth client credentials, the `git log -S` checks on A, and provenance per file. |
| ↳ [Python output observed (v1), part 4](python-output-observed-v1-4.md) | M5 task 480: a model alias that declares its inline objects' classes (P), and a params twin's object with properties and a map (A); M5 task 432: the model and params docstring layout (A, I, O). |
| ↳ [Python output observed (v1), part 5](python-output-observed-v1-5.md) | Task py-writer-gaps: query and body parameters on one method (H's paginated lists; the plain call UNCONFIRMED), and the header parameter search (only A's joined `betas` list; no scalar header in any pin), and `id` words in type names (`RouteIDs…`, `…NearbyStopID`; follow-up 481-T). |
| [Targets](targets/index.md) | One page per target: TypeScript, Python, Go, Java, Kotlin, Ruby, PHP, C#, Terraform, CLI, MCP server, OpenAPI, SQL. |
| [Diagnostics catalogue](diagnostics-catalogue.md) | Severities, the ignore mechanism, and every documented diagnostic code by category. |
| [Editions](editions.md) | Top-level and per-target editions, what each one changed, defaults and opt-outs. |
| [Platform workflow](platform-workflow.md) | Studio, the `stl` CLI, the workspace file, the GitHub Action, config branches, preview builds, AI helpers, the language server. |
| [Repo and release](repo-and-release.md) | Staging vs production repos, the branch model, the custom-code merge algorithm, release PRs, changelogs, and publishing to each registry. |
| [Docs platform](docs-platform.md) | The Astro-based docs site, SDKJSON, the API reference, third-party docs integrations, and code samples. |
| [Pricing and tiers](pricing-and-tiers.md) | What was free, paid and Enterprise-only, each of which is free in stainlex. |
| [Phase 2 reference SDKs v1](reference-sdks-v1.md) | Superseded by v2. The eight public SDKs pinned as phase 2 fixtures (Python and Go), the rejected candidates, what `.stats.yml` proves, and what is UNCONFIRMED. |
| [Phase 2 reference SDKs v2](reference-sdks-v2.md) | v1 plus the three TypeScript pins, the public-branch check per adoption fixture, the 22 real `kernel/hypeman` revisions after `ebac6953`, the stlc snapshot, every rejected candidate, and the qualifying count per language (TS 3, Python 1, Go 1: shortfall recorded). |
| [Reference SDKs v3](reference-sdks-v3.md) | Adds to v2: the eight M18 task 1310 pins (gcore Python and Go, cloudflare Python and Go, keycard-python, knock-python, two Stainless Petstore Go SDKs) with file:line evidence for the appendix §B rows U-1 to U-9 and U-16, where it differs from the M18 design, the searches, and what stays UNCONFIRMED. |
| [Reference SDKs v4](reference-sdks-v4.md) | Adds to v3: the M18 task 1380 pagination pins (14 new Python and Go SDKs, Cloudflare Python and Go widened) with file:line evidence of how Stainless writes each F13 kind and option in Python, Go v2 and Go v1, what is composed, what stays UNCONFIRMED, and the searches. |
| [Breaking-change workflows observed (v1)](breaking-change-observed-v1.md) | The `detect-breaking-changes` workflow and script in four public SDKs: triggers, steps, baseline ref, the test layout per language, provenance per file, four second-tag pins with a removed method, and the UNCONFIRMED list. |
| [Release and publish workflows observed (v1)](release-workflow-observed-v1.md) | The release-please config and manifest, release PR, tag, changelog, `create-releases`, `publish-*` and `release-doctor` shapes in eight public SDKs: every config field with file and SHA, action pins, provenance per file, and the UNCONFIRMED list. |
| [release-please implicit version files (v1)](release-please-implicit-version-files-v1.md) | The files release-please's `python` and `node` strategies bump with no `extra-files` entry, with file:line citations at the `ea20bc26` pin, and what the pin leaves UNCONFIRMED. |
