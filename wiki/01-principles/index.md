---
title: Principles
---

# Principles

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. This folder holds the twelve rules that every feature must obey.

| Page | What it covers |
|---|---|
| [Design principles](principles.md) | P1–P12, each with the evidence behind it: `stainless.yml` compatibility as a contract, the public surface as someone else's promise, determinism, idiomatic output, custom code never lost, loud diagnostics, one runtime contract, local-first, editions, no paywalls, least brain work to use, and knowing the competition while making leaving it easy. |

Every feature page in [the specification](../02-spec/index.md) is constrained by all twelve rules. When a
feature looks over-engineered, look for the principle it is satisfying.
