---
title: Design principles
count: 12
---

# Design principles

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. These twelve rules apply to **every** feature in
[the specification](../02-spec/index.md). They are not features themselves.

Each rule has its evidence attached: something Stainless did, or something its wind-down exposed. If a
design decision looks over-cautious, the evidence line usually explains why.

---

**P1 — `stainless.yml` compatibility is a contract.**
An unchanged `stainless.yml` that uses only documented keys is a valid stainlex config and produces a
working build. A key stainlex does not yet honour raises a diagnostic naming the key and the feature that
will honour it. It is never silently dropped. *Evidence: the config, not the spec, holds an SDK's naming,
pagination, auth and packaging decisions. Every competing generator except Scalar (closed) and stainful
(Python only) makes customers re-express it by hand
([raw 04](../99-method/raw/04-wind-down-and-prior-art.md)).*
*Dated 2026-12-24 ([D166](../06-decisions/decision-log-phase-3-v2.md)): the contract now holds at setup. Setup reads
`stainless.yml` once and writes `stainlex.yml`, a superset with the same keys and meaning, so no documented key is
lost; from then on stainlex reads `stainlex.yml`.*

**P2 — The public surface belongs to someone else's users.**
Type names, method names, parameter shapes, error classes and runtime behaviour are a promise the SDK owner
made to their users. Stainlex changes them only through a change that is detected, declared, and bumped
with semver. *Evidence: Stainless defined "breaking" as the previous SDK's public-API tests failing to
compile against the new SDK, and offered detection only on its Enterprise tier
([raw 03 §5](../99-method/raw/03-platform-and-workflow.md)).*

**P3 — Output is deterministic.**
The same spec, config and generator version produce byte-identical output on every machine and every run.
No timestamps, map-ordering or environment leaks into generated files. *Evidence: Stainless computed the
`openapi_spec_hash` and `config_hash` it records in every SDK's `.stats.yml`, and sold generator-version
pinning as an Enterprise feature. Reproducibility was the product
([raw 01 addendum](../99-method/raw/01-config-schema.md)).*

**P4 — Generated code reads as if a careful human wrote it in that language.**
Each target follows its own language's idioms and stays light on dependencies. Examples: zero runtime
dependencies and native `fetch` in TypeScript; httpx and Pydantic in Python; functional options and
`context` in Go. No lowest-common-denominator template is stamped across languages. *Evidence: the most
common criticism of OpenAPI Generator is non-idiomatic output; Stainless's TypeScript SDKs ship with zero
dependencies ([raw 02](../99-method/raw/02-sdk-runtime-and-targets.md)).*

**P5 — Custom code is never lost.**
Regeneration preserves every customer edit on the integrated branch. Where a merge cannot be made safely,
it becomes a conflict pull request for a human; nothing is ever silently overwritten.
`git diff generated..next` always equals exactly the custom code. *Evidence: Stainless's merge chain
(cherry-pick, then AST merge, then conflict PR) existed because customer repos mix generated and
hand-written code ([raw 03 §3](../99-method/raw/03-platform-and-workflow.md)).*

**P6 — Fail loudly, early, and with the fix.**
Every problem is reported as a diagnostic with a stable code, a severity (Fatal, Error, Warning, Note), a
precise location in the spec or config, and a suggested fix. A diagnostic can be suppressed only
explicitly, in `diagnostics.ignored`, with a reason. Nothing falls back silently. *Evidence: Stainless's
catalogue of 37 diagnostic categories, its `fail_on` levels, and transforms that "fail loudly"
([raw 03 §5](../99-method/raw/03-platform-and-workflow.md)).*

**P7 — One runtime contract, every target.**
Retries, timeouts, pagination, streaming, errors, uploads, webhooks and serialisation behave identically in
every language. A shared conformance suite proves it, and every target must pass that suite before it
ships. *Evidence: Stainless's defaults are the same across languages (2 retries, 0.5 s initial backoff,
8 s cap, 60 s timeout, the same retryable status codes), so users switching language get the same
behaviour ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).*

**P8 — Local-first, no lock-in, no telemetry.**
Every capability runs offline from the CLI or in the user's own CI. Using stainlex needs no account, no
hosted service and no phone-home. The Studio and the language server are front ends to the same pipeline;
neither adds behaviour of its own. *Evidence: when Stainless's hosted service wound down, its customers
lost the ability to regenerate. The staging repos, preview packages, docs hosting and MCP hosting all
lived on infrastructure the customer did not control
([why now](../00-orientation/why-now.md)).*

**P9 — Editions, not surprises.**
A change to a generator default that would alter generated output only ships behind an opt-in edition,
either top-level or per target. Every edition's changes are documented, and each can be switched off
individually. A config without an edition gets the oldest behaviour, never the newest. *Evidence:
Stainless's dated editions, where the oldest is the default when no edition is given, have per-setting
opt-outs and are per target with no cascade ([raw 01 §3](../99-method/raw/01-config-schema.md)).*

**P10 — No paywalls.**
Every capability is free and in the open-source tree. That includes everything Stainless reserved for paid
tiers: OAuth client credentials, webhook verification, mock-server tests, breaking-change detection,
generator pinning, removing attribution, unlimited endpoints and unlimited preview builds. *Evidence:
Stainless's tiering, which capped the free plan at 25 endpoints and limited custom code
([raw 03 §8](../99-method/raw/03-platform-and-workflow.md)).*

**P11 — Least brain work to use.**
Using stainlex should take as little thought as possible. The common job is one command with zero or near-zero
config; defaults work; migrating brings over what a team already has; every error says what to do next; no user has to
learn a new concept before getting value. Every new key, flag or step in a design must justify itself against this
rule or be cut. *Evidence: teams choose between Stainless, Fern and Speakeasy largely on setup effort, and each extra
config dialect or hosted step is a reason not to switch ([D164](../06-decisions/decision-log-phase-3-v2.md)).*

**P12 — Know the competition, and make leaving it easy.**
Before a feature is designed, every serious competitor's version is researched from its public docs, recorded with
URL and retrieval date, and compared; the design says what stainlex does simpler or better, and how a team moves
over from each competitor with the fewest hand edits. *Evidence: stainlex exists because a vendor wound down; the
same switching cost that stranded Stainless customers is the cost stainlex must remove for everyone else
([D165](../06-decisions/decision-log-phase-3-v2.md)).*
