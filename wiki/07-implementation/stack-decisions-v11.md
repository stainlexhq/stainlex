---
title: Stack decisions v11
version: 11
status: S27 and S28 added 2026-12-29 (F50 tasks 1781 and 1782); awaiting the maintainer's review
---

# Stack decisions v11

These are the technology choices for **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Version 11 adds two libraries: **S27** and **S28**, which read the CSS
and the HTML a team writes for its self-hosted status page ([F50](../02-spec/f50-status-page.md),
[D263](../06-decisions/decision-log-phase-4-f50-v1.md)).

**Changes from [v10](stack-decisions-v10.md):** S1–S26 are unchanged and carried by reference from v2–v10. S27 and S28 are new.

| # | Layer | Choice |
|---|---|---|
| S27 | The check of a team's own CSS (F50, `@stainlex/status`) | **`@csstools/css-tokenizer` 4.0.3, exact** (MIT) |
| S28 | The check of a team's own HTML header and footer (F50, `@stainlex/status`) | **`parse5` 8.1.1, exact** (MIT) |

## Why S27

- **A pattern is not enough.** `u\72l(…)`, `@import "…"` and `image-set("…")` all load a file. A tokenizer that follows
  the CSS standard sees each of them, without its escapes and with its place in the text.
- **It only reads.** The team's CSS is published byte for byte as it was written.
- **It runs on Workers.** It imports nothing.
- **What was in the repository already does not fit.** `css-tree` 3.2.1 has a tokenizer without types, and brings 3 MB
  with its two dependencies. `postcss` reads declarations and leaves their values as text.

| Package | Released | Licence | Size | Dependencies | Install script | Provenance |
|---|---|---|---|---|---|---|
| `@csstools/css-tokenizer` 4.0.3 | 2026-11-17 | MIT | 41 KB | none | none | none |
| `parse5` 8.1.1 | 2026-11-07 | MIT | 387 KB | `entities` | none | none |
| `entities` 9.0.0 | 2026-10-29 | BSD-2-Clause | 424 KB on disk | none | none | yes |

**Checked on 2026-12-29** on the npm registry, which knows no advisory for these versions. All are older than the seven
days of `minimumReleaseAge`. MIT and BSD-2-Clause code may be part of a work under AGPL-3.0-or-later.

## Why S28

- **It reads HTML as browsers do.** It follows the HTML standard, so what the check sees is what a browser would make of
  the text: ` jAva&#10;script:` is an address with a script, and `<img/onerror=…>` has an event attribute.
- **Nothing new is downloaded.** It was in the lockfile already, for the docs site.
- **It runs on Workers.** Neither it nor `entities` imports anything from `node:`.
- **It changes nothing of a text that passes.** Only a text that should not be there, and came into the database in
  another way, is written anew, with all its tags closed.

**Cost if wrong.** Low. One file uses each, and the page's Content-Security-Policy holds without them.
