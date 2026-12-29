---
title: Stack decisions v10
version: 10
status: S26 added 2026-12-29 (F50 task 1734); awaiting the maintainer's review
---

# Stack decisions v10

These are the technology choices for **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration. Version 10 adds one library: **S26**, which draws the Markdown of the
self-hosted status page ([F50](../02-spec/f50-status-page.md), [design part 3
§15](phase-4/f50-status-page-design-3-v1.md)).

**Changes from [v9](stack-decisions-v9.md):** S1–S25 are unchanged and carried by reference from v2–v9. S26 is new.

| # | Layer | Choice |
|---|---|---|
| S26 | Markdown in incident updates and postmortems (F50, `@stainlex/status`) | **`micromark` 4.0.3 and `micromark-extension-gfm` 3.0.0, both exact** (MIT) |

## Why S26

- **Safe unless told otherwise.** HTML in a text is written as text. Every tag in the output is micromark's own.
- **Nothing new is downloaded.** Both were in the lockfile already, for the docs site.
- **It runs on Workers.** Neither imports anything from `node:`. One package below them,
  `decode-named-character-reference`, has a second version for browsers that needs a `document`. A bundle for Workers has
  to resolve the condition `worker` or `workerd` before `browser`, as Wrangler does.
- **It is not in the page's script.** Pages are drawn on the server; the browser gets HTML.
- **Checked on 2026-12-29** on the npm registry, with everything they bring (38 packages): all are MIT, none has an
  install script, and the registry knows no advisory for these versions. MIT code may be part of a work under
  AGPL-3.0-or-later.

| Package | Released | Licence | Provenance |
|---|---|---|---|
| `micromark` 4.0.3 | 2026-09-26 | MIT | none |
| `micromark-extension-gfm` 3.0.0 | 2023-06-26 | MIT | none |

The newest of the 38 is from 2026-09-26, so all are older than the seven days of `minimumReleaseAge`.

## What we change in its output

All of it is in `incident-markdown.service.ts`, and each point has a test.

1. **Links.** micromark also lets `irc:`, `xmpp:` and addresses without a scheme through. We keep `https:`, `http:` and
   `mailto:`; any other link becomes its words.
2. **Pictures stay links.** The page asks no other host for anything.
3. **No footnotes and no task boxes.** A footnote has an id, which two updates could share. A box is a field without a
   label. Both stay as typed.
4. **Headings** move under the heading the text stands under, so that a page has one `<h1>`.

**Cost if wrong.** Low. One file uses the library, and a lint rule keeps it the only one that may call markup safe that
`safeHtml` did not make.
