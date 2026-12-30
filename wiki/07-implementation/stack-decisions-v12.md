---
title: Stack decisions v12
version: 12
status: S29 added 2026-12-29 (F50 task 1776); awaiting the maintainer's review
---

# Stack decisions v12

These are the technology choices for **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Version 12 adds one tool for our own tests: **S29**, which checks the pages
of the self-hosted status page ([F50](../02-spec/f50-status-page.md)) against WCAG 2.2 AA.

**Changes from [v11](stack-decisions-v11.md):** S1–S28 are unchanged and carried by reference from v2–v11. S29 is new.

| # | Layer | Choice |
|---|---|---|
| S29 | The accessibility check of the status page and its admin (F50, `test/e2e`) | **`axe-core` 4.14.1, exact, a dev dependency of the workspace root** (MPL-2.0) |

## Why S29

- **It knows the rules we would forget.** It has the WCAG rules that a machine can judge, target size of 2.2 among them, and
  names the element and the reason.
- **It needs no other package.** One script goes into the page through the browser the end-to-end tests drive already. The
  wrappers for Playwright or Puppeteer would bring a second browser driver.
- **It says when it does not know.** It leaves open the contrast of text on a gradient and the edges of fields.
  `test/e2e/access-measures.ts` measures those, with the keyboard, forced colours and text set apart.

| Package | Released | Licence | Size | Dependencies | Install script | Provenance |
|---|---|---|---|---|---|---|
| `axe-core` 4.14.1 | 2026-11-16 | MPL-2.0 | 3.4 MB on disk, 654 KB used | none | none | yes |

**Checked on 2026-12-29** on the npm registry, which knows no advisory for this version. It is older than the seven days of
`minimumReleaseAge`.

**The licence fits.** Only our tests load it, unchanged, and nothing we publish holds it: not the CLI, the images or a
customer's page. MPL-2.0 asks for the source of the files it covers, and only of whoever hands them on. It could also be
part of a work under AGPL-3.0-or-later: that licence is one of its "secondary licences", and `axe-core` does not
carry the notice that would rule that out.

**Cost if wrong.** Low. One file loads it.
