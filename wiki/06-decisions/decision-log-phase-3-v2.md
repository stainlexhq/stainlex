---
title: Decision log — phase 3, planning pack v2
count: 5
date: 2026-12-24
---

# Decision log — phase 3, planning pack v2

These are the maintainer's decisions of 2026-12-24 that open the second phase-3 planning pack for **stainlex**, the
open-source SDK generator with the full functionality of Stainless: the generated MCP server (F31), the generated CLI
(F30), the generated docs site (F45 with F36), the stainlex MCP server (F47) and the move to `stainlex.yml`. They
continue the numbering after D163 ([decision log — phase 3, F49](decision-log-phase-3-f49.md)). Each entry says what
it costs if wrong. D240, from the 0.4.3 hotfix, and D272, on the TypeScript target, were added later.

### D164 — Least brain work to use (P11)

Every feature is designed so the common job is one command with zero or near-zero config, defaults work, migration
carries what a team has, errors say what to do next, and no new concept is needed before value. Every design carries a
least-brain-work check, and every new key, flag or step must justify itself or be cut.

**Why.** Setup effort is what decides a switch between SDK and docs generators.

**Cost if wrong.** Low. A rule that cuts features; a cut that proves wrong is added back with its reason.

### D165 — Research competitors and plan migration before building (P12)

Before a feature is designed, competitors' versions (Stainless, Fern, Speakeasy, Mintlify, ReadMe, Scalar, Redocly and
others found) are researched from their public docs, paraphrased with URL and retrieval date, and compared. Each design
says what stainlex does simpler or better and how a team moves over from each competitor.

**Why.** Switching cost is the product; stainlex must remove it for everyone, not only for Stainless customers.

**Cost if wrong.** Low. Research time per feature, recorded once and reused.

### D166 — `stainlex.yml` replaces `stainless.yml` after setup (amends D1 and P1)

Setup reads `stainless.yml` once and writes `stainlex.yml`, a superset of `stainless.yml` (the same keys and meaning,
plus stainlex-only keys). From then on stainlex reads `stainlex.yml`. After migration `stainless.yml` is deleted and the
other Stainless files are moved to stainlex equivalents. Importers for Fern, Speakeasy, Mintlify and others also write
`stainlex.yml`. The design (M19) settles the file list, whether deletion is automatic or confirmed, the workspace
folder and the spec extensions.

**Why.** The maintainer wants stainlex to own its configuration rather than depend on a competitor's format, while a
superset keeps the Stainless move lossless.

**Cost if wrong.** Medium. It changes `config`, `migrate`, `adopt`, `lint --fix`, the docs and the website; a superset
keeps a way back.

### D240 — A broken `$ref` that nothing generated reads is a Warning

Hotfix 0.4.3 (2026-12-28), on the maintainer's brief; the number and wording wait for the maintainer's review. It amends
[F1](../02-spec/f01-openapi-ingestion.md).

- `lint` and `build` check every internal `$ref` of the spec, also in an endpoint or a component no method uses. One that
  points at nothing is `OAS/ReferenceNotFound`, the code Stainless documents.
- It is an Error when the SDK model reads the reference, as before, and a **Warning** otherwise. Stainless documents the code
  as an Error only, so the Warning is stainlex's own, UNCONFIRMED against Stainless, as [D28](decision-log-phase-1.md) did
  for `OAS/NotValid`.
- Each broken reference is reported once, at its first `$ref`. No remote reference is fetched for the check.
- The mock spec (`scripts/mock-spec.json`, [F35](../02-spec/f35-tests-and-mock-server.md)) leaves out the `$ref`s this Warning names, because
  Prism does not start on a spec with any broken one (hotfix 0.4.4). One a method uses stays, so the mock refuses it.

**Why.** The reference was checked only when the SDK model read it, so a broken one elsewhere was silent. An Error would
fail the build of a spec that builds today.

**Cost if wrong.** Low. One amendment row and one call; a run with `--fail-on warning` may newly fail.

### D272 — A TypeScript resource namespace lists every model its file exports

Ruled by the controller on 2027-01-01. It closes `resource-namespace-omits-model`, open on [F21](../02-spec/f21-typescript.md) since M4.

- In the Anthropic SDK, two models that a resource file exports are missing from that resource's namespace:
  `WebSearchToolResultErrorCode` and `BetaIterationsUsage`. The records hold no rule that explains both.
- Stainlex keeps listing them. This is an **accepted difference**: we export one name more and never one fewer, so no code of a user breaks.
- **What would open it again:** one SDK built from a config we have, whose resource file exports a declared model that its
  namespace leaves out. That model's entry in the config, beside that of a model that is kept, shows the trigger.

**Options.** Guess a rule from two cases; leave it open; accept it. **Cost if wrong.** Low: a name too many in a namespace.
