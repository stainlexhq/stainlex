---
title: Build order
phases: 5
---

# Build order

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. This page sets out what gets built when, and why in that order. Phases 1–3
together make up **v1.0**. Each phase ends in something a real user can run.

The feature list for each phase, with links, is in [the specification index](../02-spec/index.md).

---

## Phase 1 — Foundation and TypeScript

**Ends with:** `stainlex build` turns a spec plus an unchanged `stainless.yml` into a working TypeScript
SDK. That SDK passes the conformance suite and its own generated tests against a mock server.

| Group | Features |
|---|---|
| Pipeline | F1 ingestion · F2 config and schema · F3 editions · F4 diagnostics · F5 transforms · F6 resources and methods · F7 models and naming · F8 extensions |
| Runtime contract | F10–F19 (client, auth, retries, pagination, streaming, uploads, errors, webhooks, escape hatches, serialisation) |
| Targets | F20 target contract and conformance suite · F21 TypeScript |
| Artefacts | F34 README, `api.md`, scaffolding · F35 tests and mock server |
| Platform | F42 `stainlex` CLI (build, preview, diagnostics) |

**Why first.** Every later target consumes the SDK model, and every runtime feature is defined once by the
target contract. TypeScript goes first because the generator itself is TypeScript ([D2](../06-decisions/decision-log.md)),
so target writer bugs are cheapest to debug there.

---

## Phase 2 — Python, Go and migration

**Ends with:** a Stainless customer with TypeScript, Python and Go SDKs runs `stainlex migrate` and
`stainlex adopt`. Parity is proven, custom code survives, and the next release ships through their own CI.

| Group | Features |
|---|---|
| Targets | F22 Python · F23 Go |
| Workflow | F37 custom-code preservation · F38 versioning and release · F39 publishing · F40 preview builds and CI · F41 breaking-change detection |
| Platform | F46 Stainless migration · F9 config bootstrap (`stainlex init`) |

**Why here.** Migration needs all three v1 languages and the full workflow; any one missing leaves a
customer stuck. F41 lands alongside F46 because breaking-change detection is the parity proof
([output parity](../04-migration/output-parity.md)).

**Warning: reference fixtures come first.** Before any phase 2 feature is written, choose at least three
open-source, Stainless-generated reference SDKs per v1 language that have a public spec and real custom
code ([success metric](../00-orientation/success-metric.md) M4/M5). Without fixtures, "parity" cannot be
measured, only asserted.

---

## Phase 3 — Studio and language server (completes v1.0)

**Ends with:** a self-hosted Studio where users edit config and spec with live diagnostics, see the SDK
preview, manage config branches and run builds. The same diagnostics appear in VS Code.

| Group | Features |
|---|---|
| Platform | F43 Studio · F44 language server |

**Why last in v1.** Both are front ends over a pipeline that must already be complete ([P8](../01-principles/principles.md)).
Building them earlier would mean rebuilding them as the pipeline changes underneath.

---

## Phase 4 — Remaining SDK languages

| Group | Features |
|---|---|
| Targets | F24 Java · F25 Kotlin · F26 Ruby · F27 PHP · F28 C# · F32 OpenAPI target |
| Artefacts | F36 code samples and docs integrations |

**Order inside the phase:** Kotlin and Java together, since Stainless built Java on top of Kotlin
([raw 02](../99-method/raw/02-sdk-runtime-and-targets.md)). Then Ruby, then PHP and C#. F32 and F36 go
together, because the decorated spec is how code samples reach third-party docs.

---

## Phase 5 — Non-SDK targets and docs

| Group | Features |
|---|---|
| Targets | F29 Terraform (needs F23 Go) · F30 CLI (needs F23 Go) · F31 MCP server (needs F21 TypeScript) · F33 SQL (needs F22 Python) |
| Platform | F45 docs site and API reference |

**Why last.** Each of these wraps an SDK target that must already be stable. Stainless marked several of
them experimental.

---

## Sequencing rules that matter more than the order

1. **No target ships without passing the conformance suite** ([F20](../02-spec/f20-target-contract.md), [P7](../01-principles/principles.md)).
2. **No config key is silently ignored at any phase.** A key whose feature lands in a later phase is
   accepted. `Config/NotYetHonoured` says which phase will honour it: a Warning that skips a whole
   target not yet shipped, and an Error if the key would change a target that is being generated
   ([P1](../01-principles/principles.md), [F2](../02-spec/f02-config-file.md)).
3. **Re-check [build vs buy](../06-decisions/build-vs-buy.md) at the start of each phase.** The landscape
   moved fast after the wind-down.
4. **Each phase gets a versioned implementation plan** under [07-implementation](../07-implementation/index.md)
   before any code is written.

**Dated note, 2026-12-10 ([D132](../06-decisions/decision-log-phase-3.md), proposed).** The monitor ([F48](../02-spec/f48-stainlex-monitor.md)) is built first, ahead of the rest of phase 3.

**Dated note, 2026-12-25 (D168).** The phase order is now: phase 3 is the CLI target (F30), the MCP server (F31), code samples (F36), the docs site (F45), the stainlex MCP server (F47), the monitor (F48, built first) and Postman (F49); phase 4 is the Studio (F43) and the language server (F44), which complete v1.0 (phases 1–4); phase 5 is Java, Kotlin, Ruby, PHP, C# and the OpenAPI target (F24–F28, F32); phase 6 is Terraform and SQL (F29, F33). The sections above keep their original wording and are not rewritten; [the specification index](../02-spec/index.md) holds the current groups. D129 proposed this order and was never applied.

**Dated note, 2026-12-28 (D245, approved 2026-12-29).** The status page ([F50](../02-spec/f50-status-page.md)) joins phase 4, beside the Studio and the language server, and does not hold back v1.0. Its order: changes to the monitor (M22), Preview (M23, M24) and Core (M25, M26), then R2 Cloudflare, channels and comforts, R3 integrations and metrics, R4 teams and look, R5 private and audience pages ([decision log — phase 4, F50](../06-decisions/decision-log-phase-4-f50-v1.md)). The tasks, their order and the gates are in the [F50 plan](../07-implementation/phase-4/f50-status-page-plan-v1.md).
