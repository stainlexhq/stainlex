---
title: The M20 docs site proof (v1)
version: 1
status: draft 2026-12-26
milestone: M20
---

# The M20 docs site proof (v1)

Milestone M20 of **stainlex**, the open-source SDK generator with the full functionality of Stainless, generates a
documentation site (F45) and publishes the OpenAPI spec with code samples (F32, F36). This page takes each acceptance
criterion of the design, section 10, and names the test that holds it and the commit that wrote the test. It then says
what is **not** proven.

The design and the plan are on the planning branch `docs/p3-plans-v2` until it is merged: `m20-docs-design-v1.md`,
`m20-docs-plan-v1.md` and `m20-docs-plan-tasks-2-v1.md`.

Task 1568 shipped both targets, so `stainlex build` writes them. The end-to-end tests run that command as it is.

The three real APIs are Swagger Petstore (19 methods), Spotify (12) and Honcho (37), in `test/fixtures/docs/`. Each has
TypeScript, Python and Go SDKs, the command-line tool, the site and the published spec.

## 1. Criteria to tests

An `.e2e` file is in `test/e2e/`. "Broken" says how the feature was broken to see the test fail (2026-12-26). The breaks
of the site and the samples ran on petstore only; the tests are the same code for each API.

| # | Criterion | Test | Commit | Broken |
|---|---|---|---|---|
| 1 | `astro build` passes for the three APIs, with no network | `m20-docs-site.e2e`: "is built and checked from the seeded packages, with no request made". A proxy that refuses everything got no request, and a control request reached it | `f703b77a2`, `65dfaaebf` | A request was added |
| 2 | Every method has a page in every language, counted from the SDK model | `m20-docs-site.e2e`: "has a route for every model method in every language". A skipped method: `m20-docs-pages.e2e`, "links a skipped method to the languages that have it" | `f703b77a2`, `aba46d628` | One Go page was left out |
| 3 | Every page has a Markdown twin, and `llms.txt` lists the HTTP pages and each language's overview, or resources only above 2,000 | `m20-docs-site.e2e`: "has a Markdown twin of every page, and lists every page in llms.txt". `llms.spec.ts`: "lists resources only above 2000 routes" | `f703b77a2`, `18a64defd` | It failed on a real fault: the HTTP overview was missing |
| 4 | Every sample compiles or parses | `m20-snippets-compile.e2e`: one test per SDK language, and "parse: curl with bash, PowerShell with PowerShell 7 where the machine has it" | `4fd391f0e` | A wrong call, a missing sample and an open quote, one at a time |
| 5 | `x-stainless-examples` shows the hand-written request and response | `m20-docs-pages.e2e`: "shows an x-stainless-examples request and response". The petstore fixture's own example: `docs-fixtures.spec.ts` | `aba46d628`, `6dec74bde` | Fixture only: the example was changed |
| 6 | Two builds give the same bytes | `docs-golden.spec.ts`: "is byte-identical in a second build", and "matches the docs golden for its scaffold and sdk.json". Between machines: `tools/hash-build-output.mjs` lists both targets for the three APIs | `49fc8ff78` | A random value in `sdk.json`; a changed runtime file |
| 7 | No Stainless package or host | `m20-docs-site.e2e`: "names no @stainless package or hosted host, and loads nothing from another host". `docs-target.spec.ts`: the same over the generated files | `f703b77a2`, `10ccd7203` | A script from another host was added |
| 8 | The user's files survive | `m20-docs-user-content.e2e`: "keeps a user guide across stainlex docs rebuilds", "keeps an edited astro.config.mjs under --integrate" | `fef413be8`, `d6c4129c2` | The scaffold was not protected |
| 9 | No broken link under `base: '/docs'` | `m20-docs-site.e2e`: "finds no broken internal link with base /docs" | `f703b77a2`, `414478247` | It failed on a real fault: the favicon was missing |
| 10 | F36 acceptance 1 to 5, F32 acceptance 1 to 3 | The next table | | |

| Acceptance | Test | Commit |
|---|---|---|
| F36.1: an entry per language on every configured operation, none elsewhere | `m20-openapi-target.e2e`: "writes identical samples to the site and the decorated spec", "adds nothing but the samples, and none to an operation without a method" | `b5eb37dfd` |
| F36.2: `readme` writes `x-readme` | `code-sample.service.spec.ts`: "writes x-readme.samples-languages for readme" | `848a57f64` |
| F36.3: curl only when it is asked for | `code-sample-settings.service.spec.ts`: "adds curl only when code_sample_languages turns it on" | `848a57f64` |
| F36.4: a hand-written snippet stays as it is | `code-sample.service.spec.ts`: "keeps a hand-written python snippet verbatim" | `848a57f64` |
| F36.5: every generated snippet type-checks | `m20-snippets-compile.e2e`, as in criterion 4. The published samples are the same text (F36.1) | `4fd391f0e` |
| F32.1: the input, the transformed file and the file with samples | `m20-openapi-target.e2e`: "are the input as it is, with the transforms, and with the samples", "applies the transforms in the file that is named for them" | `b5eb37dfd` |
| F32.2: `options.files` writes only what it lists | `published-file.service.spec.ts`: "writes only the custom files when options.files is set" | `9af6b3a76` |
| F32.3: two builds give the same bytes | `published-file.service.spec.ts`: "writes byte-identical files twice". `openapi-target.spec.ts`: "writes the default files of a real build, the input byte for byte, and the same twice" | `9af6b3a76` |

**On Linux**, every end-to-end file named here passed in CI run 51971773388 (2026-12-26, `05efdca6c`), PowerShell 7
samples included. That run as a whole failed, on tests of other milestones. On Windows they passed on their own branches.

## 2. The pinned output

`test/fixtures/docs/<api>/golden/` holds the nine starter files and the data of each site. The runtime files are
compared with their source by hash. A golden is rewritten with `vitest -u` on `docs-golden.spec.ts`, never by hand.

- **Petstore**: the whole `sdk.json`, about 0.6 MB.
- **Spotify and Honcho**: theirs is over 1 MB, so the golden is a summary, `sdk.json.summary.txt`. It holds the hash of
  the whole file, so any change fails, and a line per method, model and language, so the diff says where.

On 2026-12-27 the built command wrote the six outputs twice on Windows. The two lists of hashes were the same, and the
three `sdk.json` files had the hashes of the goldens, which another code path writes.

`test/fixtures/docs/petstore-v3/twins/` holds what the site prints as Markdown for petstore: every page of a language in one
file, and `llms.txt`. The hash of the runtime does not say what a changed line does to a page; these do. They are rewritten
with `vitest -u` on `markdown-golden.spec.ts`.

The version of stainlex in the folder's README is not pinned, as it changes with each release.

## 3. Not proven

| What | Why | Who closes it |
|---|---|---|
| **The end-to-end tests on today's code** | They passed on Linux at `05efdca6c`. Since then came the review fixes of the specs (`414478247`) and the response rows (`54db1601c`), which change the HTTP pages. On Windows every file but `m20-snippets-compile` passed again on 2026-12-27, at `3587c8b0f`; that one needs the seeded Go and Python caches | the next full CI run |
| **The same bytes on Windows and Linux** | CI writes the Linux list of hashes and keeps it as an artefact. Nothing compares it with a Windows list by itself | download the artefact of that run and compare it with `tools/compare-determinism.mjs` |
| macOS | No test has run there | nobody yet |
| Samples of the command-line tool | There are none. The three projects have the tool since 2026-12-27 and `build` writes it beside the site, but `sdk.json` holds only its README: SDKJSON has no snippet source and no declaration writer for it, so neither the site nor the published spec shows a command | a task of its own, as the plan's note on task 1570 says |
| Two methods without a TypeScript or Python sample | Petstore's `pets.upload_image` and Honcho's `workspaces.sessions.messages.upload` upload a file. Go, curl and PowerShell have a sample. The build reports them. The test lists what may be missing, and fails for any other method | open |
| Hand-written examples and snippets compile | They are the user's text and are never compiled (ruling R36) | nobody: accepted |
| Search and the language switch in a browser, on Spotify and Honcho | The browser test runs on petstore only, in Chrome or Edge | accepted: the code is the same |
| Links that the spec's own descriptions hold | A link that starts with `/` leads nowhere on the site. The link test leaves out exactly those (F45, Limits) | nobody: a limit |
| Installing the site with Yarn, against real packages | The end-to-end tests use pnpm. npm was run by hand on Windows on 2026-12-27, in the final review: `build` installed, built and checked the site. No test repeats it. Yarn is unit-tested with a stand-in | open |
| The dark theme, and how the pages look | No test looks at a picture | the maintainer, on a built site |

## 4. Tasks

Tasks 1540 to 1544, 1546 to 1562 and 1564 to 1573 are merged on `feat/p3-integration`; 1545 was dropped from the plan.
Task 1563 is criterion 6. Task 1568 is this page and the two targets leaving their preview.
