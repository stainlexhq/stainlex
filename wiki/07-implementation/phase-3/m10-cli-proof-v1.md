---
title: The M10 CLI target proof (v1)
version: 1
status: draft 2026-12-26, not complete; section 3 lists what has not been run
milestone: M10
---

# The M10 CLI target proof (v1)

This page says what proves each acceptance criterion of [F30](../../02-spec/f30-cli-target.md), the generated command-line
tool, and what is not proven yet. The criteria are the ones on that page, with its dated notes.

**The runs.** Windows 11, 2026-12-26, commit `16405a943`, with the seeded Go module cache and no network for Go.
"Acceptance spec" is `test/e2e/m10-f30-acceptance.e2e.spec.ts`. "Custom-code spec" is
`test/e2e/m10-cli-custom-code.e2e.spec.ts`. One run of both ended with 19 passed, 1 failed and 2 skipped, which are
criterion 3's cases for the other surface. The failure is criterion 3 on v1, below.

## 1. Acceptance

| # | Criterion | Test in the acceptance spec | Go v1 | Go v2 |
|---|---|---|---|---|
| 1 | A list prints one JSON object per line across pages | `f30-acceptance-1`: three scripted pages, and the query of each request | pass | pass |
| 2 | A piped body is sent | `f30-acceptance-2` | pass | pass |
| 3 | A file is uploaded as multipart | `f30-acceptance-3`: name, file name and hash of the part | **not met** | pass |
| 4 | A method with `cli.enabled: false` has no command, and help does not list it | `f30-acceptance-4` | pass | pass |
| 5 | Completion scripts and the man page are the same in two runs | `f30-acceptance-5`: two builds in two folders | pass | pass |
| - | An API error prints the method, the URL and the status | `prints method, URL and status for an API error` | pass | pass |

**Criterion 3 on v1.** The v1 Go SDK refuses a multipart upload, so the CLI on it has no such command. The case that says
so failed: it expected exit code 3 and got 1. The test was changed after the run, and was not run again.

## 2. What else is proven

| Statement | Test | Result |
|---|---|---|
| Help, the man page and completion mark required flags and list allowed values (R82) | `cli-resource-file.process.spec.ts`, `marks required flags and lists allowed values`, and the Go tests of the runtime | pass, v1 and v2 |
| Custom CLI code can call a method the customer added to the Go SDK (R82) | Custom-code spec, `checks custom code against the methods the customer added to their Go SDK` | pass |
| A CLI still integrates while the Go SDK waits for a conflict review | Custom-code spec, `brings a new method to the CLI while the Go SDK waits for its conflict review` | pass |
| A customer's change in a runtime file survives, and a conflict is never dropped | Custom-code spec, `keeps a vendor auth hunk` and `reports a hunk that conflicts` | pass |
| The commands of the generated README work | `cli-readme.process.spec.ts` | pass |
| The CLI calls only names the Go SDK has | `cli-resource-file.process.spec.ts`, `compiles against the v1 and the v2 Go SDK of one spec` | pass |

## 3. Not proven

| What | Why |
|---|---|
| Every conformance scenario, on this commit (task 826) | Not run here. The report of the branch that wrote `cli-conformance.e2e.spec.ts` has no failing scenario, but the CLI changed since |
| An SDK without a CLI does not change by a byte | The manifests before and after were not compared |
| The CLI in the determinism manifest | The fixture is in the list, and the tool passes with a stand-in; no real manifest was written |
| The three real specs (tasks 824, 825) with the target shipped | They passed with the preview switch, before it was deleted |
| The commands of [the user page](../../../docs/targets/cli.md), from the build on | In the one run, the mock server did not start on a busy machine. `init`, `lint`, `build --skip-tests` and `diff` ran |
| That the review-focus tests fail without their fix | The tests exist; none was broken on purpose for this page |
| The structure against the pinned Stainless CLIs (task 828) | Another lane's work, `test/parity/m10-cli-structure.parity.spec.ts`; not run or read here |
| Linux, macOS, the release workflows on GitHub, and GoReleaser on a real tag | Not run |
| `$client` commands (U-1) and streaming output (U-3) as Stainless writes them | UNCONFIRMED: no published CLI we have checked has one |
