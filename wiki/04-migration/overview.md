---
title: Migration overview
sources:
  - https://www.stainless.com/blog/stainless-is-joining-anthropic (retrieved 2026-10-28)
  - https://app.stainless.com/transition (HTTP 522 on 2026-10-28)
  - https://www.stainless.com/docs/sdks/configure/custom-code/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/reference/workspace/ (retrieved 2026-10-28)
  - https://scalar.com/resources/stainless-wind-down (retrieved 2026-10-28; competitor-authored)
  - ../99-method/raw/04-wind-down-and-prior-art.md
  - ../99-method/raw/08-migration-research.md
---

# Migration overview

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. Easy migration from Stainless is its headline feature. This page
covers four things:

- what migrates;
- the order it migrates in;
- what a customer must export from Stainless **before access ends**;
- how success is proven.

The step-by-step checklist is the [runbook](runbook.md). The feature behind it all is
[F46](../02-spec/f46-stainless-migration.md).

**The bar:** a migrated customer regenerates, and their users see **zero breaking changes**
([success metric](../00-orientation/success-metric.md)).

---

## Why there is a deadline at all

On 2026-05-18 Stainless announced it was joining Anthropic and winding down its hosted products, the SDK
generator included. Customers keep the SDKs already generated, but regeneration goes away. No shutdown
date for existing projects has been published. Transition help was promised at `app.stainless.com/transition`,
but that page returned HTTP 522 on 2026-10-28, so its contents are **UNCONFIRMED**. Sources:
https://www.stainless.com/blog/stainless-is-joining-anthropic, retrieved 2026-10-28
([raw 04](../99-method/raw/04-wind-down-and-prior-art.md), [raw 08 §1](../99-method/raw/08-migration-research.md)).

The competitor-authored Scalar page makes a practical point: the real deadline is the customer's next
API change, because that is the first moment an SDK needs regenerating
([raw 08 §7](../99-method/raw/08-migration-research.md)). Export does not have to wait for that, and it
should not. The export list below only works **while Stainless access lasts**.

---

## What migrates

| What | Where it lived | How it migrates | Page |
|---|---|---|---|
| **Config**: `stainless.yml` | Stainless config repo and Studio | Imported once by `stainlex init`, which keeps its keys and writes `stainlex.yml`. `stainlex migrate` reports every key as honoured, honoured (local), renamed or unsupported | [compatibility mode](compatibility-mode.md), [key mapping](key-mapping.md) |
| **Spec extensions**: `x-stainless-*` | Customer's OpenAPI spec | Used unchanged | [key mapping: extensions](key-mapping-extensions.md) |
| **Repositories**: production SDK repos | Customer's GitHub org | Adopted in place. `generated` is rebuilt from stainlex output so that `generated..next` stays exactly the custom code | [repo adoption](repo-adoption.md) |
| **Release state** | release-please files and tags in each repo | Carried across unchanged | [repo adoption §5](repo-adoption.md) |
| **Publishing** | Stainless GitHub App, registry trust, hosted previews, docs and MCP | Each hosted piece is replaced by something in the customer's own CI or hosting | [publishing handover](publishing-handover.md) |

**What does not migrate:** Stainless-hosted state with no local counterpart. That means staging repos,
`pkg.stainless.com` preview URLs, `*.stldocs.app` and `*.stlmcp.com` hostnames, Studio build logs, and
AI commit-message settings. Each is either exported for reference or replaced
([publishing handover](publishing-handover.md)).

---

## The order

The order is fixed, because each step needs the one before it:

1. **Export everything** from Stainless (the next section). This can be done today, and it must be done
   before access ends.
2. **Migrate the config.** Run `stainlex migrate` and get to zero Errors in the report
   ([compatibility mode](compatibility-mode.md)). No repo is touched.
3. **Dry-run parity.** Run `stainlex build` at the **frozen** spec and config of the last Stainless build,
   in a scratch checkout. Then run the parity checks against that build
   ([output parity](output-parity.md)). Fix anything that fails *before* touching the real repos.
4. **Freeze Stainless.** Switch off spec sync and the Action, and remove the Stainless App's write access
   ([publishing handover §2](publishing-handover.md)).
5. **Adopt each production repo** with `stainlex adopt`: rebuild `generated`, integrate the generator
   drift once, and verify the custom-code invariant ([repo adoption](repo-adoption.md)).
6. **Hand over publishing.** Install the customer's bot, check trusted publishers and secrets, and move
   docs and MCP hosting ([publishing handover](publishing-handover.md)).
7. **Release** the first version produced by stainlex, as a patch or minor. Only then point stainlex at
   new spec changes.
8. **Retire Stainless** by archiving its branches and removing its secrets.

**Which phase each step needs.** Migration of TypeScript, Python and Go SDKs is available once phase 2
ships, because [F46](../02-spec/f46-stainless-migration.md), [F37](../02-spec/f37-custom-code-preservation.md)
and [F41](../02-spec/f41-breaking-change-detection.md) are phase 2 features. Other targets follow their
target writers in phases 4 and 5 ([specification index](../02-spec/index.md)). Until a target's writer ships,
its repo stays frozen on its last Stainless output, which keeps working.

---

## Export checklist: before Stainless access ends

**Export every item while access lasts.** Once the service stops, none of these can be recovered from
the customer's own repos alone. Secret *values* are never exported into files; only their names are
inventoried.

| # | Export | Why it is needed | How (UNCONFIRMED where noted) |
|---|---|---|---|
| X1 | **`stainless.yml`**, current `main`, with full history | It is the input for everything else | Clone the Stainless config repo, or copy the file from Studio. **UNCONFIRMED:** whether customers can clone the config repo directly |
| X2 | **The OpenAPI spec of each target's last build** | It pins the inputs for adoption ([repo adoption §3](repo-adoption.md)) | From the customer's own repo at the commit that was built. If Stainless polled a URL, download the copy Stainless stored (`.stats.yml` `openapi_spec_url`, where present) |
| X3 | **The transformed spec**, after `openapi.transforms` | Proves stainlex applies the transforms identically, before any code is compared. Scalar gives the same advice | The OpenAPI target's `openapi.with-transforms.yml`, the documented spec output, or the language server's live transformed spec |
| X4 | **Branch list**: Studio config branches, plus `preview/*` | Unmerged work would otherwise be lost | The Studio branch menu, or `stl` branch commands. Export each branch's config and spec |
| X5 | **Build history**: the last successful build per target, giving build id, config commit, spec, the `generated` commit SHA, and its diagnostics | It links G0 to its exact inputs | Studio build panel, or `stl builds` commands. **UNCONFIRMED:** what the Builds API exposes for export |
| X6 | **Staging repo mirrors**: every repo for the project in `stainless-sdks`, cloned with `git clone --mirror` | Custom code can live there, and open conflict PRs live there ([raw 08 §3](../99-method/raw/08-migration-research.md)) | git, with the access Stainless granted |
| X7 | **Open merge-conflict PRs**: resolve them in Stainless if possible, otherwise export both branches | Adoption refuses while a generated commit is not integrated | Merge them in Stainless, or keep the mirrored `generated--merge-conflict` and `integrated--merge-conflict` branches |
| X8 | **The custom-code patches** gist from the project overview | A second record of custom code, for cross-checking `generated..next` | Dashboard |
| X9 | **Secrets inventory**: *names* only, for each production repo and the API repo; trusted-publisher entries on npm and PyPI; release environment; Docker Hub and Homebrew settings | It drives the publishing handover | The GitHub repo settings and the registry settings pages |
| X10 | **Docs project fork**: the Astro repo from `stainless-sdks` | `*.stldocs.app` goes away | Fork it into the customer's org |
| X11 | **Hosted settings**: spec-sync URL, hosted MCP URL, pinned generator version, organisation settings | Each needs a replacement, and users of the MCP URL need a notice | Dashboard and Studio settings |
| X12 | **Public-surface snapshot**: the last released package artefacts, `api.md`, and the test directories at the release tag | The baseline for output parity. Scalar gives the same advice | Registry downloads and the git tag |

---

## How success is proven

Migration is complete for a customer when all of the following hold for every adopted repo:

1. **Config.** `stainlex migrate` reports zero Errors and zero Fatals. Any suppressed diagnostic carries
   a `reason` ([compatibility mode](compatibility-mode.md)).
2. **Custom code.** After adoption, `diff(generated, next)` equals the pre-migration custom code outside
   release-managed paths. This is checked mechanically ([repo adoption §4](repo-adoption.md)).
3. **Public surface.** The last release's public-API tests compile and pass against the stainlex output.
   The surface diff shows no breaking item, and the wire recordings match ([output parity](output-parity.md)).
4. **Release.** The first stainlex release is a patch or minor and is published through the customer's
   own pipeline ([publishing handover](publishing-handover.md)).
5. **Independence.** No workflow, script or secret refers to a Stainless host or identity. A build with
   networking to Stainless hosts blocked succeeds ([P8](../01-principles/principles.md)).

These are the per-customer form of metrics M1, M2, M4 and M5 in the
[success metric](../00-orientation/success-metric.md).
