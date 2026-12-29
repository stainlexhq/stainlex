# stainlex — engineering guidelines

**Stainlex is an open-source SDK generator with the full functionality of Stainless.** It
imports an existing `stainless.yml` once, with `stainlex init`, and it adopts existing Stainless-generated SDK
repositories with their custom code intact.

## Read before you write anything

**First, search the agent brain** ([`agent-brain/README.md`](agent-brain/README.md)): shared memory from earlier
agents (the maintainer's preferences, process, decisions, pitfalls). Start with [`agent-brain/AGENTS.md`](agent-brain/AGENTS.md).

| Order | Page | Why |
|---|---|---|
| 1 | [`wiki/README.md`](wiki/README.md) | Map of everything |
| 2 | [`wiki/00-orientation/what-we-are-building.md`](wiki/00-orientation/what-we-are-building.md) | The product in three minutes |
| 3 | [`wiki/01-principles/principles.md`](wiki/01-principles/principles.md) | **P1–P12: the constraints on every feature** |
| 4 | [`wiki/02-spec/index.md`](wiki/02-spec/index.md) | The 50 features. The index doubles as the build tracker |
| 5 | [`wiki/07-implementation/conventions/code-conventions-v1.md`](wiki/07-implementation/conventions/code-conventions-v1.md) | **Where a file goes, how big it may get, what fails if you get it wrong.** Adopted from Amethyst |
| 6 | [`wiki/07-implementation/conventions/naming-conventions-v1.md`](wiki/07-implementation/conventions/naming-conventions-v1.md) | Plain words (SDK model, target writer), verbs, exempt abbreviations |
| 7 | [`wiki/07-implementation/phase-2-plan-v1.md`](wiki/07-implementation/phase-2-plan-v1.md) | Phase 2's plan; §7 of [phase 1's](wiki/07-implementation/phase-1-plan-v1.md) engineering standards still applies |
| 8 | [`wiki/07-implementation/architecture-v2.md`](wiki/07-implementation/architecture-v2.md) | Packages, ports, the composition root |

**Status: phase 3 shipped in 0.4.0 (2026-12-28): the CLI target, the MCP server, the docs site, code samples,
`stainlex mcp`, the imports, Postman and the monitor.** Still open: the security review of the MCP server's `execute` tool
(F31, tasks 749 and 779), so F31 and the monitor (F48) are `in-progress`. Phase 4, the Studio (F43) and the language server (F44), is next. Phase 2 closed with D127 (2026-12-09).
Phase 1 closed with D96 (2026-11-10). Decisions D1–D96 are in the [decision log](wiki/06-decisions/decision-log.md),
its [phase 1 continuation](wiki/06-decisions/decision-log-phase-1.md) and
[phase 1, M2](wiki/06-decisions/decision-log-phase-1-m2.md). Phase 2's are in the
[phase 2 decision log](wiki/06-decisions/decision-log-phase-2.md) (D97–D113) and
[phase 2, close](wiki/06-decisions/decision-log-phase-2-close.md) (D114–D127). Phase 2 built the Python (F22) and
Go (F23) targets and part of the repo workflow (F37–F41, F46, F9); its plan is
[`phase-2-plan-v1.md`](wiki/07-implementation/phase-2-plan-v1.md), and the items it re-owned are listed per F-page
for phase 3.

---

## This project is standalone

Stainlex sits inside the Atoa multi-repo workspace, so the parent `CLAUDE.md` loads alongside this file.
**None of its host-specific bindings apply here.** That means none of these:

- `@atoa/payment-lib` or any shared schema or DTO library;
- `atoa-env-schema`, `PaymentException` or `BNPLException`;
- `ServiceUrlManager` or the InternalService auth;
- the AtoaPaymentProcessor logging quirk (`.warn` suppressed in prod);
- TypeORM migrations;
- any payment, BNPL or merchant business rule.

If a parent instruction names a package, class or service that is not in stainlex's own tree, it does not
apply.

What *does* carry over is generic craft, already restated in the conventions pages:

- `I`-prefixed interfaces in `interfaces/`;
- no `any` and no inline object types;
- typed domain exceptions;
- no `eslint-disable`;
- detailed JSDoc;
- surgical changes;
- never committing or pushing without the user's say-so.

**Stainlex contains no Atoa-specific code, names or configuration.** It is an independent open-source
project ([D1](wiki/06-decisions/decision-log.md)).

---

## Rules specific to this project

- **Never invent a Stainless key, default or diagnostic.** Every Stainless behaviour stainlex honours
  must trace to a cited source in `wiki/03-stainless-reference/` or `wiki/99-method/raw/`. Anything
  unverified is labelled UNCONFIRMED.
- **Paraphrase Stainless docs, never copy them.** Cite the URL with its retrieval date.
- **No config key is silently ignored** (P1). A key not yet honoured raises `Config/NotYetHonoured`.
- **Output is deterministic** (P3). Time and randomness come only through `IClock` and `IRandom`. LF
  only. No unordered iteration.
- **Custom code is never overwritten** (P5). Writers write to an output path or `generated`, never to the
  integrated branch.
- **No hosted service, no telemetry** (P8). No `stainless-sdks`, `pkg.stainless.com` or
  `STAINLESS_API_KEY` in source or output.
- **SDK runtime files (`packages/targets/*/runtime/`) follow the published Stainless SDK shape**, not
  generator conventions, because they ship into customers' SDKs.

## Wiki conventions

- Edit pages, never `wiki/_exports/`. Never modify `wiki/99-method/raw/`.
- Update the folder `index.md` whenever you add or remove a page. Run `python tools/verify-wiki.py`
  before finishing.
- Implementation pages are versioned (`-v1`, `-v2`). Never overwrite a version.
