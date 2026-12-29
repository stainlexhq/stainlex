---
id: F35
title: Generated tests and mock server
status: built
area: artefact
phase: 1
depends_on: [F1, F4, F6, F20, F21, F34]
stainless_keys: [settings.mock_server, settings.disable_mock_tests, organization.upload_spec, "resources.*.methods.*.skip_test_reason", "client_settings.opts.*.required_in_tests", settings.disable_tests]
---

# F35 — Generated tests and mock server

**Area: artefact · Phase 1 · Stainless parity: full · Mock-server tests free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates each SDK's **test suite** and the **mock server** it runs against: unit
tests for the client core and a test for every endpoint, served by an HTTP mock built from the OpenAPI
spec. The tests run in the generated repo's CI and as part of every stainlex build, so a broken SDK never
reaches the `generated` branch unnoticed.

**Must do**
- **Unit tests** for the client core of each target: construction from options and environment variables,
  retries, timeouts, header handling, pagination helpers and error mapping.
- **Per-endpoint tests.** For every method, a test calling it with only required parameters and one with
  every parameter, in both the sync and the async client where the target has both
  ([generated tests](https://www.stainless.com/docs/sdks/test/generated-tests/)). Request and response
  bodies come from spec examples where present, otherwise from schema-derived values. Generation is
  deterministic ([P3](../01-principles/principles.md)).
- **Skipping.** `resources.*.methods.*.skip_test_reason` (a string, or a per-language map) generates the
  test as skipped with that reason. `settings.disable_mock_tests: true` marks every mock-server test as
  skipped. `client_settings.opts.*.required_in_tests` makes an option mandatory in generated test setup.
- **Mock server.** `scripts/mock` starts a mock built from the spec on `127.0.0.1:4010`, with a daemon
  mode that waits for a health check. `scripts/test` starts it unless `TEST_API_BASE_URL` points at a
  server already running, and stops it afterwards.
- **Spec source.** The mock reads the spec from an argument, else from a spec file bundled in the repo
  (Stainless used a gzipped `scripts/mock-spec.json.gz`). Stainlex never fetches the spec from a hosted
  location it does not control; `organization.upload_spec` is honoured as "bundle the spec into the repo
  so CI can run mock tests" ([P8](../01-principles/principles.md)).
- **Which mock server.** `settings.mock_server` accepted only `steady` in Stainless, whose generated
  scripts ran Steady (`@stdy/cli`); earlier output used a Stainless fork of Prism
  ([anthropic-sdk-python](https://github.com/anthropics/anthropic-sdk-python),
  [lithic-node](https://github.com/lithic-com/lithic-node)). Stainlex runs upstream Prism behind `scripts/mock`,
  swappable for a stainlex-native server later ([D11](../06-decisions/decision-log.md)). It must accept `steady` as a value and must validate query and form arrays and objects in the
  `brackets` style the Steady scripts passed.
- **Build integration.** A stainlex build runs each target's formatter, linter and tests. Failures raise
  `FormatterCommandError`, `LinterCommandError` or `TestCommandError`, Stainless's Misc codes, which
  carry no category prefix ([F4](f04-diagnostics.md)).

**Stainless behaviour honoured**
- Every key in the front-matter, as above ([config reference](https://www.stainless.com/docs/reference/config/)).
- Mock-server tests were a paid feature in Stainless; free in stainlex ([P10](../01-principles/principles.md)).
- **Contradiction, UNCONFIRMED:** the generated-tests page says endpoint tests are off by default, yet
  also describes `disable_mock_tests` as the way to turn them off. Stainlex generates them by default
  and honours `disable_mock_tests`.
- References: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md),
  [key mapping — config](../04-migration/key-mapping-config.md).
- `settings.disable_tests` is a deprecated, schema-only name for `disable_mock_tests`; stainlex reads
  it as that key and raises a Warning ([machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)).

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| Spec served to CI from a Stainless-managed URL (`STAINLESS_OPENAPI_SPEC_URL`) | Spec bundled in the repo |
| Mock tests run on Stainless's build servers | The same scripts run in the user's CI and in `stainlex build` |

**Out of scope**
- The runtime-behaviour conformance suite, which uses scripted responses rather than a spec mock
  ([F20](f20-target-contract.md)).
- Acceptance tests against real APIs (for example Terraform's, [F29](f29-terraform.md)).

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/test/generated-tests/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-python (`scripts/mock`, `scripts/test`), retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-node (tag v0.143.0), retrieved 2026-10-28.
- Notes: [raw 06 §14](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 02 §3](../99-method/raw/02-sdk-runtime-and-targets.md).

**Acceptance**
1. For a fixture spec with 30 endpoints, each shipped target's repo (TypeScript in phase 1) contains 60 endpoint tests (required-only
   and all-params) per client flavour, and `scripts/test` passes offline.
2. A method with `skip_test_reason: needs fixtures` produces a skipped test showing that reason.
3. `settings.disable_mock_tests: true` reports every mock test as skipped, and unit tests still run.
4. With `TEST_API_BASE_URL` set, `scripts/test` does not start the mock.
5. A deliberately failing test makes `stainlex build` report `TestCommandError` naming the target.

**Status notes** (dated notes, rulings and fix rounds, moved 2026-11-10): [F35 status notes](f35-tests-and-mock-server-status.md).

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F4](f04-diagnostics.md), [F6](f06-resources-and-methods.md),
[F20](f20-target-contract.md), [F21](f21-typescript.md), [F34](f34-readme-and-repo-scaffolding.md)
**Applies:** [P3, P6, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass (`f35-acceptance-1` to `-5`, task 127). `unsatisfiableComposition` and `testValue` are F35's own phase 2 items (OD-62, task 124) and do not hold the page (ruling M74, D86).

**Note, 2026-12-23 (M18 task 1358): the Python check environment lock is hardened.** (F1) A stale lock that could not be read is taken over only while the file is still the one found stale (inode, size and modification time, without the inode on Windows), so a waiter that stalled never overwrites a new lock. (F2) A successful hold removes takeover files older than 1 h that a crash left behind. (F3) A same-host lock whose PID is alive is also stale when its recorded process start time differs from the live process (`/proc` start ticks on Linux, `ps lstart` on macOS, PowerShell creation time on Windows); where either start time cannot be read it is stale after 1 h. Stainlex own design, UNCONFIRMED against any Stainless behaviour. Tested: `check-environment-lock.function.spec.ts`, `process-start-time.function.spec.ts`. No status change.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): `build` runs the Python and Go checks and the tests (tasks 1350, 1351), the Python check environment lock is hardened (1358), the conformance fixtures cover each pagination kind and option (1381), and a client with a root security alternative `{}` still sets a test credential on every target (1430, R51). The parity re-measure is left to the gate (1373). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).
