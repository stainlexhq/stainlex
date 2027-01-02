---
title: Where stainlex excels — strengths, evidence, gaps and the competition
audience: everyone
sources:
  - wiki/06-decisions/build-vs-buy.md (competitor rows, re-checked 2026-11-10; vendor and competitor sources marked there)
  - wiki/07-implementation/phase-2/parity-report-v2.md (parity results)
  - wiki/07-implementation/phase-2/m7-design-notes-v1.md (runtime matrix and the M7 proof)
  - wiki/06-decisions/decision-log-phase-2-close.md (D114–D128)
---

# Where stainlex excels

This page records, at the phase 2 close (2026-12-08), what stainlex does better than the alternatives a Stainless
customer weighs. Each strength comes with the evidence behind it and the honest limit on it. The page also lists
where competitors lead today. The README's comparison is a summary of this page; correct this page first.

Competitor facts come from [build vs buy](../06-decisions/build-vs-buy.md), re-checked on 2026-11-10. Anything
that page marks UNCONFIRMED or competitor-sourced keeps that label here.

**Dated note, 2026-12-28 (0.4.1).** The page below is the record of the phase 2 close and is kept as it was. Since then:

- **The config is `stainlex.yml`.** `stainlex init` renames a `stainless.yml` once and keeps its keys. Strength 1 is about the
  format, which is unchanged.
- **The CLI, the MCP server, the docs site and the published spec ship** (F30, F31, F45, F32), and so does the monitor (F48).
- **Count of the [specification index](../02-spec/index.md):** 30 `built`, 8 `in-progress` and 11 `specified`, of 49. Two of the
  11 ship with their closing review open: F31 and F48. So 30 are done, 10 are in use and not finished, and 9 are not started.
- **The README now compares products, not migration paths.** Its cells were read on the vendors' own pages on 2026-12-28:
  - Speakeasy: [docs](https://www.speakeasy.com/docs), [contract testing](https://www.speakeasy.com/docs/sdks/sdk-contract-testing), [generator licence](https://github.com/speakeasy-api/openapi-generation)
  - Fern: [docs](https://buildwithfern.com/learn/home), [repository](https://github.com/fern-api/fern), whose README says that it is no longer maintained
  - Scalar: [SDK generator](https://scalar.com/products/sdk-generator), [home page](https://scalar.com/)
  - OpenAPI Generator: [generator list](https://openapi-generator.tech/docs/generators), 82 client generators

## How complete stainlex is (2027-01-02)

| Measure | Done | Basis |
|---|---|---|
| Features done | **35 of 50** | `status: built` in the [specification index](../02-spec/index.md): every acceptance criterion passes |
| Features in use, not finished | **7 of 50** | `in-progress` there, such as the MCP server (F31), the monitor (F48) and the status page (F50) |
| SDK languages | **3 of 8** | TypeScript (F21), Python (F22), Go (F23); Java, Kotlin, Ruby, PHP and C# are not started |
| Other targets | **3 of 5** | The CLI (F30) and the OpenAPI target (F32) are done, the MCP server (F31) is in use; Terraform (F29) and SQL (F33) are not started |

On 2026-12-08, at the end of phase 2, it was 24 of 46 done and 8 in use.

## The six strengths

### 1. An unchanged `stainless.yml` is the config

- **What it means.** A customer runs stainlex on the config they already have. Nothing is translated into another
  tool's format, so the names, shapes and packaging the config fixed stay fixed ([P1](../01-principles/principles.md)).
- **Evidence.** The config reader covers every documented key: 433 reference keys and extensions, 511 mapping rows,
  checked by `tools/verify-wiki.py` section 7. A key not honoured yet raises `Config/NotYetHonoured`, naming the
  feature and phase that adds it, and is never silently dropped. Real configs from public Stainless customers are
  pinned in `test/fixtures/config/real/`.
- **Against the field.** Speakeasy reads its own `gen.yaml`; Fern, liblab and OpenAPI Generator have their own
  formats; APIMatic translates by hand through an assessment. Scalar imports `stainless.yml`, as do stainful
  (Python and TypeScript, dormant) and Ferrule (Python only).
- **Limit.** Keys that belong to later-phase targets are refused with a diagnostic, so a config using them builds
  only its phase 2 targets (D107).

### 2. It adopts the repository you already have, and your custom code survives

- **What it means.** `stainlex adopt` takes over a Stainless-generated SDK repository: it regenerates the last
  Stainless build, classifies the drift and commits the adoption. After that, `build --integrate` regenerates onto a
  `generated` branch and merges it into `next`, so hand-written code is never overwritten
  ([P5](../01-principles/principles.md)). A conflict becomes one pull request.
- **Evidence.** Ten synthetic regenerations each on hypeman-ts, lumaai-python and hypeman-go: 10 of 10 build, 0
  custom-code lines lost, and patch 09's planted conflict opens one PR on all three (D119). Release continuation
  carries on from the adopted version (hypeman-ts `release: 0.2.3` after v0.2.2; hypeman-go v0.22.0 after 0.21.0).
- **Against the field.** None of the alternatives documents an adoption flow for an existing Stainless repository.
  APIMatic claims custom code survives but documents no mechanism (UNCONFIRMED). stainful generates into a fresh
  folder.
- **Limit.** Automatic replay of past conflict resolutions, and a config-branch build reaching a later merge on a
  fresh CI runner, are phase 3 (F37, D123). When a parent fails only on environment errors, the merge vet lands it
  unvetted (D125).

### 3. Parity is measured, not claimed

- **What it means.** The parity suite compiles a pinned Stainless SDK's own tests against stainlex's output (check
  1), diffs the public surface (check 2) and compares wire recordings (check 3).
- **Evidence** ([parity report v2](../07-implementation/phase-2/parity-report-v2.md)):
  - hypeman-ts: check 1 at 0 failures.
  - lumaai-python: `[0, 10, 0]`, the 10 rows being a measured runtime-version difference (D109).
  - hypeman-go: checks 1 and 2 at 0. Its mock tests ship skipped; switched on, no request differs (2027-01-01).
  - Language-neutral conformance scenarios run against every target's runtime: 122 at the end of phase 2, over 150 today.
  - Runtime matrix: Node 24 and 22 pass 122/122, Node 20 120/122 (the D115 floor); Python 3.9 and 3.14 × Pydantic
    v1 and v2; Go 1.22 and 1.27 × both surfaces.
- **Against the field.** No alternative publishes a parity check against Stainless's own output. Ferrule diffs the
  public API against the last Stainless release, for Python only.
- **Limit.** Success metric M4 (0 failures of the old SDK's own tests, D276) is met for Python, 3 of 3. It is not met for TypeScript, 2 of 3, or for
  Go, 1 of 5 ([success metric](success-metric.md)).

### 4. The SDKs you generate are yours

- **What it means.** Stainlex is AGPL-3.0-or-later, so the generator stays open. Its generated-output exception
  (`LICENSE-EXCEPTION`, D128) licenses every file it writes into an SDK, runtime files included, under the licence
  the config names, or Apache-2.0.
- **Against the field.** Speakeasy's generator went AGPL-3.0 on 2026-09-17, and its output is AGPL-3.0-only unless
  a commercial licence token is bought. Fern's repository is Apache-2.0 (open core; Scalar reports the non-TS/Python
  generators as enterprise-only, competitor source). Scalar, liblab and APIMatic are closed and hosted.
- **Limit.** None for the customer. A company that modifies stainlex and offers it as a network service must share
  those changes, which is the AGPL's purpose.

### 5. Local-first: no account, no hosted service, no telemetry

- **What it means.** Everything runs on the developer's machine and in the customer's own CI with their own tokens
  ([P8](../01-principles/principles.md)). The GitHub Action builds previews, comments and merges; a GitLab CI template
  is provided. Publishing uses npm OIDC, PyPI trusted publishing and Go tags.
- **Evidence.** `tools/check-no-hosted-stainless.mjs` fails the build on any hosted-Stainless identifier in product
  source. Success criterion 7 was proven against local registry fakes: a spec change reaches npm, PyPI and the Go
  module proxy.
- **Against the field.** Scalar, liblab and APIMatic are hosted. Speakeasy can be built from source, but normal use
  goes through its hosted CLI. Fern is partly self-hostable.
- **Limit.** There is no web UI yet; the self-hosted Studio is phase 3 (F43).

### 6. Deterministic and loud

- **What it means.** The same inputs give the same bytes. A problem is a diagnostic with a code, a location and
  usually a fix; a shape a writer can't generate is refused, never written broken.
- **Evidence.** The determinism manifest (36 fixtures: TypeScript, Python, Go and `init` output) hashes identically
  across runs (task 652, SHA-256 `35b34f25…`). Diagnostics come from one catalogue with fixed codes and severities.
- **Limit.** The two-OS comparison (Windows against Linux) was not run at the phase 2 close; CI was stopped by the
  user (task 653).

## Where competitors lead today

- **Language count.** OpenAPI Generator has 50+ languages; Speakeasy, Fern, liblab and APIMatic have many.
  Stainlex has three. Phase 4 adds Java, Kotlin, Ruby, PHP and C#.
- **Terraform, CLI and MCP output.** Speakeasy ships all three. Cloudflare Forge ships a CLI, docs and an MCP server
  target. Stainlex's are phase 5 (F29, F30, F31).
- **Hosted UI and docs.** Scalar and the hosted tools have web dashboards and docs portals. Stainlex's Studio is phase
  3, and its docs site (F45) is phase 5.
- **Maturity and support.** Commercial vendors offer paid support and longer track records. Stainlex is new: it installs with
  `npm i -g @stainlex/cli` from npm.

## Search terms this positioning answers

Stainless alternative · open-source SDK generator · OpenAPI SDK generator · `stainless.yml` · TypeScript, Python
and Go SDK generator · Speakeasy, Fern and OpenAPI Generator alternative · self-hosted SDK generator · keep custom
code in a generated SDK.
