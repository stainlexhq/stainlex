---
title: M18 fidelity against Stainless output (v1)
version: 1
status: draft 2026-12-23, numbers pending task 1372
milestone: M18
---

# M18 fidelity against Stainless output (v1)

How close the SDKs stainlex generates are to the Stainless SDKs they reproduce, per target and per file class
([M18 design 3](m18-python-go-gaps-design-3-v1.md) §12, decision H-24 (a)). The numbers are published as measured:
there is no threshold, and a threshold is a later decision once numbers exist. The baseline that motivated the
measurement is Honcho before M18 (13,187 differing lines of 20,026, with a config about three months older than the
SDK, so a lower bound).

## Method

`tools/measure-fidelity.mjs` compares a generated SDK directory with the pinned reference SDK directory (the
`tests.cacheDirectory` of a `test/reference/*/reference.json` pin, seeded by `pnpm reference:fetch`). It reads files
only: no network, no build.

```text
node tools/measure-fidelity.mjs --target <python|go> --generated <dir> --reference <dir> [--json]
```

- **Files are paired by path.** A file the reference has and the generated SDK lacks, or the reverse, counts in its
  class's totals but is never identical.
- **File identity.** A paired file is identical when its text is the same, line endings aside.
- **Line identity.** Per paired file, the lines that appear in both versions, matched as a multiset. A moved line
  counts, so the number is a lower bound on identity and not a diff size. The percentages divide by the reference's
  files and lines.
- **Classes.**

| Class | Python | Go |
|---|---|---|
| generatedApi | `src/<package>/resources/`, `src/<package>/types/`, `api.md` | `api.md` and every `.go` file outside the runtime and test files |
| runtime | the rest of `src/<package>/` (`_client.py`, `_utils/`, `_base_client.py` and the like) | `internal/`, `option/`, `packages/`, `shared/`, `field.go`, `aliases.go` |
| scaffolding | `pyproject.toml`, scripts, CI, tests, docs | `go.mod`, `go.sum`, scripts, CI, `_test.go` files, docs |

On Go, the generated API class is everything the runtime and scaffolding rows leave: a `.go` file outside those
directories and names counts as generated API even when it is not an API resource, so `client.go`, `examples/` and
`lib/` are in the generated API number (`tools/measure-fidelity.mjs`, `goRuntimePattern`).

Runtime files are written fresh by rule ([design 1](m18-python-go-gaps-design-v1.md) §1.2), so they are measured
here and never targeted: a low runtime number is by design, and the generated API number is the one that tracks
shape work.

Each fixture is built with its pinned config and pinned spec (hash-verified, [reference SDKs
v2](../../03-stainless-reference/reference-sdks-v2.md) §1), and the build's output directory is the `--generated`
input. The pinned fixtures are Honcho (Python), the Petstore v3 and Spotify specs, and the Go pins in `test/reference/`.

## Numbers

To be measured at the close (task 1372) on CI-seeded pins. The pinned reference sources are fetched into the
git-ignored `test/reference/.cache/`, which a lane worktree does not hold, and the numbers are only meaningful after
every lane has merged, so none are published from this lane. The table below is filled from the script's output at
the close, one block per target and fixture, with the date and the commit of the build.

| Target | Fixture | File class | Identical files / reference files | Identical lines / reference lines |
|---|---|---|---|---|
| Python | Honcho | generatedApi | to be measured | to be measured |
| Python | Honcho | runtime | to be measured | to be measured |
| Python | Honcho | scaffolding | to be measured | to be measured |
| Go | pinned Go fixture | generatedApi | to be measured | to be measured |
| Go | pinned Go fixture | runtime | to be measured | to be measured |
| Go | pinned Go fixture | scaffolding | to be measured | to be measured |
