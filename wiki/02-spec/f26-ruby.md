---
id: F26
title: Ruby target
status: specified
area: target
phase: 5
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F34, F35, F39]
stainless_keys: [targets.ruby, targets.ruby.gem_name, targets.ruby.package_name, targets.ruby.options.client_name]
---

# F26 — Ruby target

**Area: target · Phase 4 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the Ruby target writer: it turns the SDK model into a gem with keyword-argument methods,
model classes that support pattern matching, and type signatures for both Sorbet (RBI) and RBS, using
only the standard library's `net/http` plus a connection pool ([P4](../01-principles/principles.md)).

**Must do**
- **Supported Ruby.** Stainless did not document a generator minimum (**UNCONFIRMED**). Observed
  `required_ruby_version` is `>= 3.3.0` in increase-ruby (raised from 3.2 in 2026-06) and openai-ruby,
  and `>= 3.2.0` in older output (anthropic-sdk-ruby). Stainlex keeps the floor a migrated gem already
  declares and uses `>= 3.3.0` for a new gem.
- **Dependencies:** `connection_pool` and `cgi` (moved out of the default gems for Ruby 4), plus a
  Standard Webhooks gem when a `webhook_unwrap` method exists. No `sorbet-runtime` dependency
  ([increase-ruby](https://github.com/Increase/increase-ruby)).
- **Package layout**, matching increase-ruby:
  - `lib/<gem>/` with `client.rb`, `errors.rb`, `file_part.rb`, `request_options.rb`, `version.rb`,
    `models.rb`, `models/`, `resources/`, and `internal/` (transport, the type system, pages).
  - `rbi/<gem>/` (Sorbet) and `sig/<gem>/` (RBS) mirroring `lib/`; YARD comments throughout.
  - `bin/publish-gem`.
- **Names.** `gem_name` (required) is the gem's name. `package_name` sets the root module and defaults to
  the PascalCase gem name. `options.client_name` renames the client class (default `Client`)
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- **Idioms.**
  - `Gem::Client.new(api_key:, environment:, base_url:, max_retries:, timeout:, ...)`; each credential
    reads its environment variable by default.
  - Every method takes keyword arguments, or a params object splatted in, plus an optional
    `request_options:` hash.
  - Models subclass an internal `BaseModel`: hash-style access, pattern matching, structural equality,
    `to_h`, `deep_to_h`, `to_json`. Enums are tagged symbols. Field names that collide with Ruby keywords
    get a trailing underscore.
  - Clients are thread-safe; each holds a pool of up to `max(nprocs, 99)` connections.
- **Streaming method names.** A streaming endpoint gets a separate method whose name can be set with
  `streaming.method_name` (string, or a map with a `ruby` entry). That key is owned by
  [F14](f14-streaming-and-websockets.md).
- **README overrides.** Per-language README examples under `readme.ruby` are owned by
  [F34](f34-readme-and-repo-scaffolding.md).

**Runtime features in Ruby**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | `Client.new(environment:, base_url:)`; `<PREFIX>_BASE_URL` |
| [F11](f11-authentication.md) Authentication | Keyword credentials defaulting to environment variables |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `max_retries:` (2), `timeout:` (60 s, `nil` disables), `initial_retry_delay:`, `max_retry_delay:`; `request_options: {idempotency_key:}`; generated key prefix `<gem>-ruby-retry-` |
| [F13](f13-pagination.md) Pagination | `page.auto_paging_each { }`; `page.next_page?`, `page.next_page` |
| [F14](f14-streaming-and-websockets.md) Streaming | Separate streaming method returning an `Enumerator` that closes the connection when exhausted or collected |
| [F15](f15-file-uploads.md) Uploads | `String`, `Pathname`, `StringIO`, IO, or `FilePart.new(content, filename:, content_type:)`; a raw IO disables retries |
| [F16](f16-errors.md) Errors | `Errors::APIError` → `APIConnectionError` (`APITimeoutError`) and `APIStatusError` with 400–429 subclasses incl. `ConflictError` |
| [F17](f17-webhooks.md) Webhooks | `client.webhooks.unwrap(body, headers:)` |
| [F18](f18-escape-hatches.md) Escape hatches | `client.request(method:, path:, ...)`; `request_options: {extra_query:, extra_headers:, extra_body:}`; `obj[:undocumented]`; raw-response access **UNCONFIRMED** (`last_response` seen only in openai-ruby) |
| [F19](f19-serialisation-and-presence.md) Serialisation | Omitted keyword vs explicit `nil`; exact serialisation rules **UNCONFIRMED** |

**Stainless behaviour honoured**
- `gem_name`, `package_name`, `options.client_name` as above
  ([Ruby docs](https://www.stainless.com/docs/sdks/ruby/)).
- RubyGems publishing (`publish.rubygems`) is owned by [F39](f39-publishing.md).
- References: [Ruby target](../03-stainless-reference/targets/ruby.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).

**Known divergences** — the [F20 divergence table](f20-target-contract.md) records two for Ruby, both
reproduced under every Stainless-defined Ruby edition (today only `ruby.2025-10-08`):
- 409 is not retried;
- the first retry waits 0 s unless the server sends a retry header (quadratic backoff).

**Out of scope**
- Fiber-scheduler cooperation, documented only in openai-ruby (**UNCONFIRMED** as a generator feature).

**Evidence**
- https://www.stainless.com/docs/sdks/ruby/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/products/ruby, retrieved 2026-10-28.
- https://github.com/Increase/increase-ruby, retrieved 2026-10-28.
- https://github.com/openai/openai-ruby, retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-ruby, retrieved 2026-10-28.
- Notes: [raw 06 §6](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. The generated gem passes the [F20](f20-target-contract.md) conformance suite, with the two Ruby
   divergences accepted only under Stainless-defined Ruby editions.
2. **Structural parity** with increase-ruby: the same `lib/`, `rbi/` and `sig/` layout, client
   constructor keywords, error class names, `auto_paging_each`, and `request_options:` keys.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated Ruby SDK.
4. `srb tc` and `steep check` (or `rbs validate`) pass on the generated signatures.

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md), [F11](f11-authentication.md),
[F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md), [F14](f14-streaming-and-websockets.md),
[F15](f15-file-uploads.md), [F16](f16-errors.md), [F17](f17-webhooks.md), [F18](f18-escape-hatches.md),
[F19](f19-serialisation-and-presence.md), [F20](f20-target-contract.md),
[F34](f34-readme-and-repo-scaffolding.md), [F35](f35-tests-and-mock-server.md), [F39](f39-publishing.md)
**Applies:** [P2, P4, P7, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
