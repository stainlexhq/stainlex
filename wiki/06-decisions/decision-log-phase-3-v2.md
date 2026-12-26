---
title: Decision log — phase 3, planning pack v2
count: 3
date: 2026-12-24
---

# Decision log — phase 3, planning pack v2

These are the maintainer's decisions of 2026-12-24 that open the second phase-3 planning pack for **stainlex**, the
open-source SDK generator with the full functionality of Stainless: the generated MCP server (F31), the generated CLI
(F30), the generated docs site (F45 with F36), the stainlex MCP server (F47) and the move to `stainlex.yml`. They
continue the numbering after D163 ([decision log — phase 3, F49](decision-log-phase-3-f49.md)). Each entry says what
it costs if wrong.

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
