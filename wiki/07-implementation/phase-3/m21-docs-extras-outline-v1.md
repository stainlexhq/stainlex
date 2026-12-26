---
title: M21 docs extras outline (v1) — Fern/Speakeasy-style extras on top of the M20 docs site
version: 1
status: outline 2026-12-24; no tasks yet
milestone: M21
---

# M21 docs extras outline

This is a short outline of milestone M21 for **stainlex**, the open-source SDK generator with the full functionality
of Stainless and native `stainless.yml` migration. M21 adds the extras that Fern, Speakeasy, Mintlify and others offer
on top of the Stainless-parity docs site of [M20](m20-docs-design-v1.md). The maintainer ruled them out of M20. This
page has no tasks. A design and plan follow once M20 lands. The research behind each item is on the
[docs comparison](../../03-competitor-reference/docs-comparison.md).

Every item builds on M20's seams:
- the vendored runtime in `src/stainlex/`;
- the SDKJSON in `ITargetWriterContext`;
- the Pagefind filter attributes;
- `targets.docs` as the only key.

No item may add a hosted service (P8). Each new key must pass the P11 check.

## Candidate items, in a proposed order

1. **Search language facet.** Moved into M20 task 1551 in the challenge round (2026-12-24), so it is no longer an
   M21 item.
2. **`llms-full.txt`**, the whole site in one file, built from the twins M20 already serves. Small.
3. **Try-it request builder.** Embed the MIT `@scalar/api-client`. Requests go browser-direct, with an optional
   user-run CORS proxy and no hosted proxy. Auth comes from `security_schemes`, kept in `sessionStorage`, with a server
   allowlist. This is Stainless's own experimental request builder, done properly.
4. **Spec-diff changelog.** One dated page per release, plus an RSS/Atom feed. It is computed from stainlex's
   breaking-change detection (F41), as Bump.sh does, rather than hand-written.
5. **Side-by-side versions** (moved from F45 by D228). Evaluate `starlight-versions` first; it versions only the
   docs collection, so the reference still needs archived SDKJSON. SDKJSON is archived per release tag under
   `src/stainlex/versions/`, with a version switcher and a route prefix. It needs the release state to know past tags.
6. **Theming tokens.** A small token set (colours, fonts, logo) mapped onto Starlight's CSS variables. There is no
   React header/footer API, because Starlight component overrides already cover that.
7. **Docs content importers.** These convert, once:
   - Mintlify `docs.json` / `mint.json` navigation to the Starlight sidebar;
   - Fern `docs.yml` navigation to the Starlight sidebar;
   - MDX component shims (`Accordion`, `Card`, `Columns`, `Frame`, `Tabs`, callouts), which also serve Stainless sites
     that used `mintlify-compat`.

   A redirect map comes from the old sitemap, and URL preservation is the first acceptance test (migration map §3).
   These are owned with M19's importer framework.
8. **OpenAPI Overlay output** beside the decorated spec, as Speakeasy writes, which Mintlify applies natively.
9. **Spec-change pull-request comment** through the existing CI workflow (F40), as GitBook's Changes check does.
10. **Dynamic snippets** that follow try-it parameters, generated from SDKJSON declarations. This is the largest item,
    so it comes last.

AI chat stays out of scope (F45).

## Open questions for the M21 design

- Whether the try-it engine is embedded as an npm dependency (MIT) or vendored like the M20 runtime.
- Whether the versions item needs a `targets.docs.versions` key, or reads the tags alone.
- Which importer owns docs content: M19's `migrate`, or a `stainlex docs import` subcommand. M20 ruled one command per
  job, so `migrate` is favoured.
