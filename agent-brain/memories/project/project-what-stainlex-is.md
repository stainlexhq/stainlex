---
id: project-what-stainlex-is
title: "What stainlex is"
type: project
tags: [stainlex, overview]
updated: 2026-12-09
source: "stainlex wiki and phase 2 close (2026-12-09)"
related: [project-phase-status, reference-repo-map]
---
Stainlex is an open-source SDK generator with the full functionality of Stainless. It reads an unchanged
`stainless.yml` natively and adopts existing Stainless-generated SDK repositories with their custom code intact.
Stainless wound down its hosted generator on 2026-05-18 (it joined Anthropic). Targets built: TypeScript, Python, Go.
Principles P1-P12 (`wiki/01-principles/principles.md`): nothing silently ignored, public surface belongs to users,
deterministic output, custom code never lost, loud diagnostics, local-first with no telemetry, editions, no paywalls.
