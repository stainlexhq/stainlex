---
title: Pricing and tiers
sources:
  - https://www.stainless.com/pricing
  - https://www.stainless.com/docs/enterprise/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/sdks/configure/webhooks/
  - https://www.stainless.com/docs/sdks/test/generated-tests/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/tools/github-member-sync/
  - https://www.stainless.com/docs/mcp/remote/
retrieved: 2026-10-28
---

# Pricing and tiers

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records which Stainless capabilities were free, which were
paid, and which were Enterprise-only. Every one of them is free in stainlex ([P10](../01-principles/principles.md)).

**The pricing is now moot.** Stainless stopped new signups on 2026-05-18 ([overview](overview.md)).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [PR] | https://www.stainless.com/pricing. Only the Free column renders in the static HTML; paid prices load through JavaScript. |
| [ENT] | https://www.stainless.com/docs/enterprise/ and its 13 sub-pages |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [ST] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [WH] | https://www.stainless.com/docs/sdks/configure/webhooks/ |
| [T] | https://www.stainless.com/docs/sdks/test/generated-tests/ |
| [R] | https://www.stainless.com/docs/reference/config/ |
| [GM] | https://www.stainless.com/docs/tools/github-member-sync/ |
| [MR] | https://www.stainless.com/docs/mcp/remote/ |
| [WEB] | A web-search summary of the live pricing page, plus third-party listings (Fern, G2, toolradar and others). Weak evidence. |

## Plans

**Plan names.** The pricing page lists **Free**, **Starter**, **Pro** and **Enterprise** [PR]. Its FAQ also
mentions a **Business** plan, which may be an older name [PR].

**What counts as a generator.** A single SDK, docs site or MCP server [PR].

**How SDKs are counted.** Only SDKs published to the customer's own GitHub org count. Iterating in staging
is free [PR].

| Plan | Price | Confirmed limits |
|---|---|---|
| Free | $0 [PR] | Up to 5 generators. 5 seats. At most 25 endpoints. 100 CI preview builds a month, capped at 25 a day. Custom code in "limited files only". Email support. Standard terms [PR]. |
| Starter | **UNCONFIRMED:** $79 per generator per month [WEB]. Older third-party figures: $250 per SDK, or about $99 | Free for qualifying non-commercial open-source projects [PR]. Endpoint overage is billed per SDK per endpoint [WEB]. |
| Pro | **UNCONFIRMED:** $499 per generator per month [WEB]. One third-party figure: about $800 | — |
| Business | UNCONFIRMED | Pay by purchase order or invoice. SOC2 report available on request [PR, FAQ]. |
| Enterprise | Custom | Everything under [ENT]. |

**Billing and cancellation** [PR].
- Billing is monthly or annual, by card or ACH.
- On cancellation the customer keeps the SDK code, which is Apache-2.0, but receives no further updates.
- On-premise deployment of the generator was not offered.

## Capability by tier

In the tier column, "Paid" means the docs say "a paid feature" without naming the tier.

| Capability | Stainless tier | Evidence | stainlex: free (P10) |
|---|---|---|---|
| SDK generation, all GA languages | Free (within the limits above) | [PR] | ✔ free (P10) |
| More than 25 endpoints, more than 5 generators, more seats | Paid | [PR] | ✔ free (P10) |
| Preview builds beyond 100 a month or 25 a day | Paid | [PR] | ✔ free (P10): runs in your own CI |
| Private SDKs | Early access, free while in early access | [PR] | ✔ free (P10) |
| Custom code beyond "limited files" | Paid | [PR] | ✔ free (P10) |
| Removing "powered by Stainless" (`readme.include_stainless_attribution: false`) | Paid | [R][PR] | ✔ free (P10) |
| OAuth 2.0 (client credentials, plus authorization-code guidance) | Paid | [C] | ✔ free (P10) |
| Webhook unwrap and verification | Paid | [WH] | ✔ free (P10) |
| SSE streaming | Paid | [ST] | ✔ free (P10) |
| "Webhooks, streaming, and async" row on the pricing page | Plan-dependent; tier UNCONFIRMED | [PR] | ✔ free (P10) |
| Mock-server endpoint tests | Paid | [T] | ✔ free (P10) |
| GitHub member sync (full org) | Paid | [GM] | ✔ free (P10): not applicable, no hosted org |
| Hosted remote MCP (`*.stlmcp.com`) | Paid, since deprecated | [MR] | ✔ free (P10): self-hosted |
| Docs features: custom domain, AI Markdown, custom JS/CSS, component library, Git source of truth, AI chat, password-protected docs | Plan-dependent; tier per feature UNCONFIRMED | [PR] | ✔ free (P10) |
| Breaking-change detection (`codeflow.detect_breaking_changes`) | Enterprise | [ENT][R] | ✔ free (P10) |
| Generator version pinning | Enterprise | [ENT] | ✔ free (P10) |
| Code owners (`codeflow.code_owners`) | Enterprise | [ENT] | ✔ free (P10) |
| AI helpers (stream accumulators, structured output, tool-call helpers) | Enterprise | [ENT] | ✔ free (P10): scope set by [F21](../02-spec/f21-typescript.md) and the other target features |
| Advanced release management (commit messages, annotated release PRs, publish on approval) | Enterprise | [ENT] | ✔ free (P10): automation only, no managed service |
| GitHub team sync, SSO (WorkOS), SCIM (in development), audit logs | Enterprise | [ENT] | ✔ free (P10): not applicable, no hosted accounts |
| Issue triage, account manager and SLAs, premium support, white-glove onboarding, migration support | Enterprise services | [ENT] | ✔ free (P10): community support only, no paid services |

## Notes

- **Why tiering mattered.** It shaped which configs customers actually wrote. For example, only paid
  customers could set `include_stainless_attribution: false` or use `webhook_unwrap`. Stainlex must still
  accept all of these keys ([P1](../01-principles/principles.md)).
- **Exact Starter and Pro prices are still UNCONFIRMED.** The static page does not render them. Wayback
  copies of `/pricing` from before 2026-05-18 may resolve this.
