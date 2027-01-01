---
title: Method and raw evidence
---

# Method and raw evidence

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. Its specification rests on research into what Stainless actually did. This
folder is that research's working record: how it was run, whether it covered everything, and the
paraphrased notes it produced.

It exists so the research can be **re-run or challenged**. If a requirement looks unjustified, the evidence
for it is here.

| Page | What it covers |
|---|---|
| [Research method](research-method.md) | Sources in order of authority, the three research rounds, the rules every researcher followed, and the known limits. |
| [Coverage](coverage.md) | Proof that every documented Stainless key, extension, target and workflow feature maps to a reference page, a stainlex feature and a migration row, and the gaps that remain. |
| [`raw/`](#the-raw-evidence) | Seventeen research records. Immutable. |

---

## The raw evidence

**Do not read these end to end.** Grep them for a key, extension or feature. Every file is paraphrased
(no Stainless documentation is copied) and every source carries its retrieval date. Archive copies are at
`https://web.archive.org/web/2026*/<url>`.

| File | Round | What it holds |
|---|---|---|
| [01-config-schema.md](raw/01-config-schema.md) | 1 | The `stainless.yml` schema from the public config reference, plus the record of attempts to recover the machine schema |
| [02-sdk-runtime-and-targets.md](raw/02-sdk-runtime-and-targets.md) | 1 | Runtime features shared by every generated SDK, and the per-target options |
| [03-platform-and-workflow.md](raw/03-platform-and-workflow.md) | 1 | Studio, CLI, GitHub Action, repo model, release, OpenAPI handling, docs platform, pricing |
| [04-wind-down-and-prior-art.md](raw/04-wind-down-and-prior-art.md) | 1b | The 2026-05-18 wind-down, Cloudflare Forge, stainful, Scalar and other alternatives |
| [05-spec-runtime-research.md](raw/05-spec-runtime-research.md) | 2 | Research behind F1–F19: config semantics, extensions, and runtime behaviour confirmed from generated SDK source |
| [06-spec-targets-workflow-research.md](raw/06-spec-targets-workflow-research.md) | 2 | Research behind F20–F46: per-language targets, artefacts, workflow and platform |
| [07-reference-research.md](raw/07-reference-research.md) | 2 | Research behind the Stainless reference, including the **machine config schema recovered from a 2026-05-17 Wayback capture** |
| [08-migration-research.md](raw/08-migration-research.md) | 2 | Research behind migration: export, repo adoption on real Stainless repos, publishing handover |
| [09-m1b-research.md](raw/09-m1b-research.md) | M1b | Research behind the M1b unknowns (Task 25, D38): the 19 rows Q11–Q29, from the live Stainless docs and public generated SDKs, with every dead end |
| [10-monitor-research.md](raw/10-monitor-research.md) | Monitor | Research behind F48, stainlex monitor (2026-12-10): Runscope today (BlazeMeter API Monitoring: model, scripts, schedules, notifications, export JSON, API, pricing, user pains), the API-monitoring market (hosted, open-source, CI scheduling limits, Slack, OpenAPI drift, MCP), and how the feature fits stainlex |
| [11-runscope-script-api.md](raw/11-runscope-script-api.md) | Monitor | Spike 902 (2026-12-11): the globals and members a Runscope (BlazeMeter API Monitoring) user script sees (`request`, `response`, `variables`, Chai `assert`, `log`, helpers, libraries), each cited or UNCONFIRMED, for the importer's Deno shim |
| [12-serverless-runner-facts.md](raw/12-serverless-runner-facts.md) | Monitor | Task 1000 of M16 (2026-12-12): provider documentation facts for the serverless runners (Lambda, Workers, Cloud Run), per appendix §G item, each cited with its URL or UNCONFIRMED |
| [13-release-tooling-facts.md](raw/13-release-tooling-facts.md) | Release | Task 1140 of release 0.1 (2026-12-13): official-docs facts for the release tooling (npm trusted publishers and tokens, release-please options, Docker attestations and the classic store, GHCR visibility, trivy flags), each cited with its URL or UNCONFIRMED |
| [14-monitor-gap-facts.md](raw/14-monitor-gap-facts.md) | Monitor | Task 1200 of M17 (2026-12-18): provider documentation facts for appendix §G1–G6 (PagerDuty `event_action` and `severity`, Slack webhook errors, R2 create-only write, D1 size limits, Better Stack heartbeat methods), each cited with its URL or UNCONFIRMED |
| [15-statuspage-atlassian-research.md](raw/15-statuspage-atlassian-research.md) | Status page | Atlassian Statuspage (2026-12-28): 174 numbered features (SP-1 to SP-174) with their lowest plan and limits, prices, the public and Manage APIs with their live shapes, what can be exported, outages and complaints |
| [16-status-page-market-research.md](raw/16-status-page-market-research.md) | Status page | Other status pages (2026-12-28): hosted products and prices, open-source projects and their health, real outages of status pages, automatic incidents, sign-in libraries, email and SMS rules, privacy, accessibility |
| [17-status-hubs-research.md](raw/17-status-hubs-research.md) | Status page | Hubs (2026-12-30): one page that shows the state of several status pages. How Atlassian's own is made and what it does when a product does not answer, other vendors, 14 large companies, the public files of 27 pages, requests and complaints |
| [18-statuspage-import-answers.md](raw/18-statuspage-import-answers.md) | Status page | What a Statuspage trial page answers (2026-12-30, task 1800): `indicator` under maintenance, one-day uptime, how each list pages, where its shapes differ from the reference, its refusals, and what a trial cannot show |
| [19-instatus-import.md](raw/19-instatus-import.md) | Status page | What Instatus gives to an import (2026-12-31), from its own documentation and public files, without an account: the key, lists and limits, every field of pages, components, outages, incidents, maintenances, templates, notices, metrics and subscribers, what neither API nor export gives, who else imports from it, and eleven questions only a real account answers |
| [20-instatus-import-answers.md](raw/20-instatus-import-answers.md) | Status page | What an Instatus trial page answers, first part (2026-12-31, task 1905): refusals, limits of requests by address, a documented address that is refused, `visibilityState`, fields the reference lacks, updates without order, where a postmortem is, what the role Editor may not read, the public page, and which of the eleven questions are still open until the page is filled |
| [21-instatus-import-answers-2.md](raw/21-instatus-import-answers-2.md) | Status page | What a filled Instatus page answers (2026-12-31, task 1905): private incidents are in the list as `UNPUBLISHED`, children stand inside their group, each update says the state of its components, texts are HTML, maintenances with their real end, and the exact rule behind the uptime figure |
| [22-instatus-import-answers-3.md](raw/22-instatus-import-answers-3.md) | Status page | What the public page of Instatus shows without a key (2026-12-31, task 1908): the text of a published postmortem is in the visible HTML, a private incident leads to the front page, and no field of the API tells a draft |
| [23-instatus-import-answers-4.md](raw/23-instatus-import-answers-4.md) | Status page | What Instatus gives of subscribers, and what a real import showed (2027-01-01, task 1912): the role Member with "Can only view" is enough, 45 requests in 5 minutes, the 36 fields with `createdAt`, that somebody who left is most likely not listed, and what the import did with the real page |
