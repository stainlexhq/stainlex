---
title: Competitor reference
---

# Competitor reference — how others generate MCP servers, CLIs and docs

Stainlex researches every serious competitor before building a feature, and plans how their users move over
([P12](../01-principles/principles.md), [D165](../06-decisions/decision-log-phase-3-v2.md)). This folder holds that
research for phase 3: the generated MCP server (F31), the generated CLI (F30) and the docs site with code samples
(F45, F36). For phase 4 it also covers status pages
([F50](../02-spec/f50-status-page.md)). [Stainless reference](../03-stainless-reference/index.md) remains the authority on what Stainless did; the
pages here add what changed since and what Speakeasy, Fern, Mintlify and others do.

The pages are written in our own words. Every claim cites its URL and the date it was retrieved (2026-12-24; status pages 2026-12-28), or a
pinned repository under `test/reference/`. Anything not verified is marked **UNCONFIRMED**. Each comparison page ends
with recommendations for stainlex, which the phase 3 designs rule on.

| Page | What it covers |
|---|---|
| [MCP, Stainless](mcp-stainless.md) | The generated `packages/mcp-server` as seen in four pinned Stainless TypeScript SDKs: tools, code mode, docs search, transports, packaging. |
| [MCP, Speakeasy](mcp-speakeasy.md) | Speakeasy's MCP generation and its Gram hosted platform. |
| [MCP, Fern](mcp-fern.md) | Fern's MCP offering. |
| [MCP, other tools](mcp-others.md) | Other MCP-from-OpenAPI generators and runtimes. |
| [MCP, comparison](mcp-comparison.md) | Matrix across tools, and recommendations for F31. |
| [CLI, Stainless](cli-stainless.md) | The Stainless CLI target as seen in seven generated repos (four pinned), adding what is new since `targets/cli.md`. |
| [CLI, Speakeasy](cli-speakeasy.md) | Speakeasy CLI generation: Go and Cobra, agent mode, keychain auth, GoReleaser, and its output licence. |
| [CLI, Fern](cli-fern.md) | Fern's early-access Rust CLI generator. |
| [CLI, other tools](cli-others.md) | Restish, OpenAPI Generator `bash`, Kiota CLI, APIMatic. |
| [CLI, comparison](cli-comparison.md) | Matrix of seven tools across about twenty dimensions, and ten recommendations for F30. |
| [Docs, Stainless](docs-stainless.md) | Stainless docs: Astro/Starlight, `@stainless-api/docs`, SDKJSON, as seen in the pinned docs-platform and customer repos. |
| [Docs, Fern](docs-fern.md) | Fern Docs: config, API reference, try-it, hosting. |
| [Docs, Speakeasy](docs-speakeasy.md) | Speakeasy's docs and code-sample offering. |
| [Docs, Mintlify](docs-mintlify.md) | Mintlify: `docs.json`, API playground, search, llms.txt. |
| [Docs, other vendors](docs-others.md) | ReadMe, Scalar, Redocly, Docusaurus-OpenAPI and others. |
| [Docs, comparison](docs-comparison.md) | Matrix of docs platforms, and recommendations for F45 and F36. |
| [Status pages, Atlassian Statuspage](status-atlassian.md) | What Statuspage does up to its Enterprise plan: page types, prices, incidents, maintenance, subscribers, access, APIs, and what comes out when leaving. For F50. |
| [Status pages, other vendors and open source](status-others.md) | Hosted rivals and open-source projects, how status pages failed in real outages, and fifteen lessons for F50. |
