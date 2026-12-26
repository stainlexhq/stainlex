---
title: The M10 CLI target proof (v1)
version: 1
status: draft 2026-12-26, sign-off pending
milestone: M10
---

# The M10 CLI target proof (v1)

This page says what proves each acceptance criterion of [F30](../../02-spec/f30-cli-target.md), the generated command-line
tool, and what is not proven yet. The criteria are the ones on that page, with its dated notes.

**The runs,** all on 2026-12-26:
- **CI:** run 51968970419 on commit `fa71eac99`, Ubuntu, Go modules from the seeded cache. Every spec named
  below passed there. Three jobs, `E2E go-checks` among them, ended red on other specs: two lists of conformance fixtures,
  corrected on the integration branch since, and seven tests of TypeScript packages, where a package was missing from the
  seeded pnpm store.
- **Windows 11:** the same commit, or the one named in the row.

"Acceptance spec" is `test/e2e/m10-f30-acceptance.e2e.spec.ts`. "Custom-code spec" is
`test/e2e/m10-cli-custom-code.e2e.spec.ts`.

## 1. Acceptance

The acceptance spec passed in the CI job `E2E go-checks`: 12 passed and 2 skipped, which are criterion 3's cases for the other
surface. On Windows it ran on `16405a943`, where every case passed but the v1 case of criterion 3, since corrected.

| # | Criterion | Test in the acceptance spec | Go v1 | Go v2 |
|---|---|---|---|---|
| 1 | A list prints one JSON object per line across pages | `f30-acceptance-1`: three scripted pages, and the query of each request | pass | pass |
| 2 | A piped body is sent | `f30-acceptance-2` | pass | pass |
| 3 | A file is uploaded as multipart | `f30-acceptance-3`: name, file name and hash of the part | **not met** | pass |
| 4 | A method with `cli.enabled: false` has no command, and help does not list it | `f30-acceptance-4` | pass | pass |
| 5 | Completion scripts and the man page are the same in two runs | `f30-acceptance-5`: two builds in two folders | pass | pass |
| - | An API error prints the method, the URL and the status | `prints method, URL and status for an API error` | pass | pass |

**Criterion 3 on v1.** The v1 Go SDK refuses a multipart upload, so the CLI on it has no such command. A test shows what the
user gets instead: exit code 3, and an error that names the unknown command.

## 2. What else is proven

| Statement | Test | Run |
|---|---|---|
| No conformance scenario fails on the CLI, on either surface (task 826) | `cli-conformance.e2e.spec.ts`: 142 scenarios. Not applicable, each with a reason: 16 on v1 and 17 on v2. Not run, because the Go SDK refuses the fixture: 61 on v1 and 46 on v2 | CI, `E2E cli-conformance` |
| The CLIs of three real specs build, pass `go vet` and their own tests, and hold no hosted name (tasks 824, 825) | `m10-cli-fixtures.e2e.spec.ts` | CI, `E2E go-checks` |
| Custom CLI code can call a method the customer added to the Go SDK (R82) | Custom-code spec, `checks custom code against the methods the customer added to their Go SDK` | CI, `E2E go-checks`; Windows, `16405a943` |
| A CLI still integrates while the Go SDK waits for a conflict review | Custom-code spec, `brings a new method to the CLI while the Go SDK waits for its conflict review` | The same |
| A customer's change in a runtime file survives, and a conflict is never dropped (task 835) | Custom-code spec, `keeps a vendor auth hunk` and `reports a hunk that conflicts` | The same |
| Help, the man page and completion mark required flags and list allowed values (R82) | `cli-resource-file.process.spec.ts`, `marks required flags and lists allowed values` | CI, `Build and unit` |
| The CLI's files, flags, release keys, workflows and scripts match the pinned Stainless CLIs, with each difference explained (task 828) | `test/parity/m10-cli-structure.parity.spec.ts` | CI, `Parity` |
| An upgrade from 0.3 does not stop the SDKs (R92). There `targets.cli` was ignored with a Warning, and it is built now. `init` gives it an output path when it can be built, else `skip: true` with the reason; `docs` and `openapi` get a path too. `migrate` previews the same | `packages/core/src/services/init-new-targets.acceptance.spec.ts` | Windows |
| Help, the man page and completion mark what the spec deprecates: a flag, a field of an object, a command, a resource | `cli-flag-mapper.service.spec.ts`, `cli-resource-file.service.spec.ts` and `cli-root-command.service.spec.ts` | Windows |
| An SDK without a CLI does not change by a byte | `tools/hash-build-output.mjs`, without the Postman collections, on `2c26b2224` (without this milestone's last tasks) and on `fa71eac99`: the same bytes for all 55 fixtures. The 56th is the CLI's own, which only the second has | Windows |
| The commands of [the user page](../../../docs/targets/cli.md) work, from `init` to a call, with a mock of the API | A script that types steps 1 to 4 of the page as they stand, and the piped example | Windows |

**Each test can fail.** The code was broken on purpose, one place at a time, and the test named failed each time (Windows,
`fc7ebac4d` and `fa71eac99`):

| Review focus | What was broken | What failed |
|---|---|---|
| 1. The CLI calls a name the SDK does not have | The method name in a handler | `compiles against the v1 and the v2 Go SDK of one spec`: the CLI does not compile |
| 2. A flag goes to the wrong location | Query parameters go to the body | `routes path, query, header and body flags to their locations` |
| 3. Standard input and flags merge wrongly | Piped data overwrites a flag | `TestLetsAFlagWinOverTheSameStdinKey` |
| 4. The explorer opens off a terminal | The check for a terminal | `TestPrintsPlainJSONWhenStdoutIsNotATerminal` |
| 5. The CLI keeps a method the SDK skipped | The skips are not passed on | `leaves out the CLI command of a method the Go SDK skipped` |
| 6. Man pages or completions drift | The process number goes into the compressed page | `writes byte-identical man pages and completions twice` |
| 7. A hosted name leaks | One is added to a written CLI | `check-no-hosted-stainless.mjs --sdk-output` exits 1 |
| 8. Flags leave the shared order | The order is reversed | `orders flags as the shared property order` |
| 9. A refusal has no matrix row | A row is deleted | `generate-support-matrix.mjs --check` exits 1 |

The tests of R82 were checked in the same way: without the marks and values in help, the values in completion, the fields of an object,
the values read from the spec, the customer's Go SDK, or the fallback during a review, a test fails each time.

## 3. Not proven

| What | Why |
|---|---|
| The rest of the user page: files, formats, the explorer, colors, Tab in a shell, `--debug` | Checked by the generated CLI's own tests in part, and by hand in task 830. Not typed again on this commit |
| macOS | No run |
| The release workflows on GitHub, the package files and the signing | GoReleaser accepts the written config; no release was made |
| `stainlex adopt` on a CLI repository | It refuses one, as read in the code. Not run |
| `$client` commands (U-1) and streaming output (U-3) as Stainless writes them | UNCONFIRMED: no published CLI we have checked has one |
