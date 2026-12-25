---
title: Decision log — phase 3, M10 v2 (the generated Go CLI, F30)
count: 10 (amended by the challenge round, 2026-12-24)
date: 2026-12-24
---

# Decision log — phase 3, M10 v2

These are the decisions for milestone M10 v2 of **stainlex**, the open-source SDK generator with the full
functionality of Stainless and native `stainless.yml` migration. M10 v2 builds the generated Go CLI
([M10 CLI design v2](../07-implementation/phase-3/m10-cli-design-v2.md), [F30](../02-spec/f30-cli-target.md)).

The maintainer delegated these rulings for the night of 2026-12-24. Each picks the scalable, long-term option, at
Stainless parity first, and each is **pending the maintainer's morning review**. The pin keys C, L, M and S are
defined in the design.

### D200 — The CLI is its own repo and Go module, requiring the published Go SDK

The CLI lives in `targets.cli.production_repo`, as its own Go module. It requires the Go SDK at a version and does
not bundle a client or sit in a subpath of the SDK repo. Checks and conformance wire the sibling SDK through a
check-only `go.work`, so a local build never needs a publish.

**Why.** S, L and M require the published SDK (`go.mod:18`, `:13`, `:6`). C's `replace` is a local change that
breaks `go install` (`README.md:21`).

A `cli` target with no `go` target stays refused by `MissingDependencySDK`, saying "add `targets.go`" (R-3).

**Cost if wrong.** High: a Go module path is permanent once published.

### D201 — The CLI supports both Go surfaces, v1 and v2

**Why.** v1 is the default without `enable_v2`, and M18 completed v1 pagination. The CLI uses only the client, empty
params, `AutoPaging` and the shared `option` package. The one v1 difference, the page-item raw JSON, is one template
slot.

**Cost if wrong.** Low.

### D202 — urfave/cli v3 and the newest pin's library set; runtime written fresh

The libraries are S's: urfave/cli/v3 v3.6.2, cli-docs/v3 v3.1.0 (stable), bubbletea v1.3.10, x/term v0.2.2 and
goccy/go-yaml v1.19.2, seeded offline. The fixed runtime keeps the pins' paths and behaviour, plus S's generator
deltas, and is never copied (the M5 rule). **Vintage policy (R-5):** the seeded set follows the newest admissible
Stainless CLI pin and is bumped in one task.

**Note (2026-12-25, ruling R55, binding):** bubbletea, bubbles and lipgloss are not used. bubbletea
questions the terminal in its package `init`, so on a terminal that does not answer, every command took 5 extra
seconds. The explorer has its own screen loop on `charmbracelet/x/term`. No generated command may question the terminal
at start-up.

**Why.** S is the newest generator output, and its runtime differs from C, L and M only in small generator deltas. An
alpha docs library should not ship in every customer's `go.mod`. The runtime is 4,827 lines plus 2,676 test lines.

**Cost if wrong.** Medium. A framework swap rewrites the runtime.

### D203 — Colon-joined command groups; the body travels as request options

Groups sit at the root, named like `parent:child`, and each method is a leaf. A handler passes empty typed params and
sends path, query, header and body through `option.*`.

**Why.** C `cmd.go:121` and `audience.go:204`. This avoids a per-surface params mapping. F30's space form gets a dated
note.

**Cost if wrong.** Low.

### D204 — The CLI target gets Go names through one narrow subpath

`@stainlex/target-go/naming` is allowed from `packages/targets/cli` only.

**Why.** The CLI must emit the SDK's exact names. Moving Go naming to a shared package would serve one consumer, and
a second writer in `targets/go` would break the one-module-per-directory rule that the support matrix reads.

**Cost if wrong.** Low.

### D205 — The pins' seven formats; terminal-only explorer, pager and colour (off under `NO_COLOR`); config defaults as flag defaults

`auto` means `json`. `default_format`, `default_error_format`, `default_json_get_format`, `cli.format` and
`cli.filter` set command defaults (UNCONFIRMED rendering, U-2). There is no table or TOON format.

**Why.** C `cmdutil.go:30,391-404,479,301-312`; S `cmdutil.go:348-352` and no-color.org for `NO_COLOR`.

**Cost if wrong.** Low.

### D206 — Credentials and agent behaviour at parity

Each client option is a global flag with its `read_env` as the env source, and the flag wins. `--environment` is
added for several environments. Off a terminal, output is plain JSON and errors go to stderr with exit 1. There is no
keychain, stdin-secret flag, login, dry-run or agent detection.

**R-2.** Vendor auth is added by editing `getDefaultRequestOptions` in the fixed `cmdutil.go`, and F37's merge keeps
the hunk (task 835). There is no hook file.

**Why.** C `cmd.go:81-84`, M `cmd.go:86-89`, C `main.go:43,63`. None of the extras is in the generated base; vendors
add them (M's keychain is pure Go, `zalando/go-keyring`). Login is API-specific, and agent extras belong to M11.

**Cost if wrong.** Low. Each extra is additive.

### D207 — The release pipeline is the pins' GoReleaser file, Linux packages included

The file has completion and man-page hooks, three builds and archives, and `nfpms` always. `homebrew_casks` is added
with `publish.homebrew`, and `notarize` with `publish.macos`, enabled only when `MACOS_SIGN_P12` is set. The publish,
CI and release-doctor workflows (S's set) come with it, without Stainless-hosted steps. There is no
release-please workflow: stainlex's F38 opens the release PR and tags. **R-1:** the CLI keeps its own version line in
its own repo, and an SDK release bumps it by a `fix(deps)` patch PR carrying the SDK's `go.sum` lines. **R-4:** npm,
curl installers and WinGet are not generated; F37 keeps hand-added ones.

**Why.** All four pins emit `nfpms` (C `.goreleaser.yml:68-80`), and S `:81-111`. This amends F30's "Linux packaging
out of scope" and settles "`macos: true` without secrets": notarisation is skipped.

**Cost if wrong.** Low.

### D208 — Proof through a Go conformance driver running the built binary, plus generated tests against F35

The driver reuses the protocol, the scripted server and the `builtBinary` kind. Generated tests follow
C `audience_test.go` and S `org_test.go`. Inexpressible scenarios are N/A one by one, with a reason.

**Why.** Conformance imports no generator code, and no new runner kind is needed.

**Cost if wrong.** Low.

### D209 — Zero-config defaults; no new stainlex keys

`targets.cli: {}` works. The repo defaults to the Go repo with a trailing `-go` swapped for `-cli`, else the Go repo
name plus `-cli`. The binary name defaults to the repo name. A `CLI/DerivedName` Note fires every time a value is
derived. The SDK version defaults to the Go repo's released version.

**Why.** All four pins follow `<x>-go` → `<x>-cli`, `binary_name` defaulting to the repo name is Stainless's rule,
and P11 applies.

**Cost if wrong.** High: the derived name becomes a permanent module path and binary. The every-time Note mitigates it.

## Challenge round outcome

Challenge: `.superpowers/sdd/p3-plans-v2/m10-challenge.md` (2026-12-24). Every REVISE was accepted.

| D# | Original ruling | Challenge | Final ruling | Why |
|---|---|---|---|---|
| D200 | Own repo, requires the published SDK; cost Medium | UPHOLD; raise cost; seams S6/S8 contradict separate repos (P-1) | Upheld; cost **High**; S6 reads the Go repo's own manifest; S8 is a cross-repo bump (task 833); R-3 folded in (refuse without `go` via `MissingDependencySDK`) | A module path is permanent; nested modules need Pro-only `tag_prefix` |
| D201 | v1 and v2 | UPHOLD; mark v1 CLI as UNCONFIRMED parity | Upheld; U-11 added; cost Medium (double variants) | A v2-only CLI breaks zero config |
| D202 | C/L/M versions (urfave v3.3.2, cli-docs alpha6) | REVISE: seed S's newer, stable versions; correct size | S's versions (v3.6.2, cli-docs v3.1.0, bubbletea v1.3.10); S's generator deltas; R-5 vintage policy | Newest admissible output; no alpha library in customer `go.mod` |
| D203 | Colon groups, body as request options | UPHOLD | Unchanged | — |
| D204 | `@stainlex/target-go/naming` subpath | UPHOLD | Unchanged | — |
| D205 | Seven formats, TTY-only colour via `FORCE_COLOR` | REVISE: add `NO_COLOR` | `NO_COLOR` checked before `FORCE_COLOR` | S `cmdutil.go:348-352`; no-color.org |
| D206 | Parity credentials; "keychain needs cgo" | REVISE: false rationale; rule the vendor-auth seam | Parity kept; rationale corrected; R-2: no hook file, F37 keeps hunks in fixed files, proved by task 835 | S edits `cmdutil.go` directly; a hook file is an abstraction no pin has |
| D207 | GoReleaser file plus release-please | REVISE: drop release-please (hand-added); fix `go.sum` at release (P-2) | release-please dropped; S's three workflows; R-1 own version line with `fix(deps)` bumps; R-4 out of generation; tasks 833 and 834 | C's file says it was added by hand; S has none; F38 owns release PRs |
| D208 | Go driver plus generated tests | UPHOLD | Unchanged; the 832 proof run fails if parity spec 828 skipped (P-4) | — |
| D209 | Zero config; Note when wrong; cost Low | REVISE: Note every time; non-`-go` fallback; cost High | `CLI/DerivedName` every time; append `-cli` fallback; cost **High** | The generator cannot know a default is wrong; all four pins override the binary |

Plan defects fixed:
- **P-1:** S6 and S8 are restated as cross-repo seams, and task 833 is added.
- **P-2:** `go.sum` lines come from S6 at release, and task 834 runs the hooks under `-mod=readonly`.
- **P-3:** release-please is removed from tasks 821 and 828.
- **P-4:** task 832 fetches the pins and fails on a skip.
- **P-5:** the API-error process case moves from 805 to 827.

## Seam reconciliation applied (2026-12-25)

Source: `.superpowers/sdd/p3-plans-v2/m8-challenge.md`, the "Seam reconciliation" table and the M10 edit list.
- **S6** is final as `ITargetWriterContext.dependencyReleases: ReadonlyMap<string, IDependencyRelease>`, with
  `IDependencyRelease { version; goSumLines }`. M8 733 fills `version` in `build`, and M10 833 fills `goSumLines` in
  release mode.
- **Duplicates.** M10 790 is deleted in favour of M8 713, which keeps 790's interface and test. M10 791 is deleted in
  favour of M8 711, with one generic placement rule.
- **D209.** The derived repo and binary name are resolved in the model by M8 707 (`isProductionRepoDerived`,
  `isBinaryNameDerived`). M10 793 raises the Note from those flags.
- **jsonl.** Method-level `jsonl` is M8 705. Both M19 requests are withdrawn.
- **Seam owners.** S1–S3 → M8 707; S4–S6 → M8 733; S7 → M8 722; S8 → M10 833.
- **Other changes.**
  - `ICliTargetModel.publish` is added by M10 820.
  - Diagnostic codes use the `CLI/` category (suggest-and-confirm).
  - The hosted-name list is M8 726's single list.
- **Tasks.** The plan is now 44 tasks (792–835: 7 L, 22 M, 15 S). Briefs for 833–835 already existed in tasks 2 from
  the challenge round. They were updated for the final seam owners.
