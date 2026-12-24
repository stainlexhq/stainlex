---
title: M18 fidelity against Stainless output (v1)
version: 1
status: draft 2026-12-24, Python measured after M18, Go not measurable (no pinned config)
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

Measured 2026-12-24 after M18 (feature branch `feat/m18-python-go-gaps` at `a1113f00a`, every lane merged), with
`tools/measure-fidelity.mjs` on the pinned fixtures, one build at a time. The numbers are as the script printed them.
Before M18 the only figure is the baseline above (Honcho, 13,187 differing lines of 20,026); it was not taken with
this script, so it is not set beside these numbers.

**Python, Honcho.** Built offline with `stainlex build --target python --offline` from the vendored, hash-verified
spec and config (`test/fixtures/openapi/honcho`, equal to the `honcho-d0fe5dad` pins), exit 0, 139 files, checks and
tests passed. Reference: `honcho-python-core-9be4f056-source`.

| Target | Fixture | File class | Identical files / reference files | Identical lines / reference lines |
|---|---|---|---|---|
| Python | Honcho | generatedApi | 0 / 69 (0.0%) | 5961 / 6596 (90.4%) |
| Python | Honcho | runtime | 1 / 30 (3.3%) | 4478 / 7092 (63.1%) |
| Python | Honcho | scaffolding | 1 / 39 (2.6%) | 5055 / 9805 (51.6%) |

The generated side has 70, 30 and 39 files and 6,532, 6,721 and 10,527 lines in the three classes. Line identity is
a lower bound (a moved line counts, a changed one does not), and no generated API file is byte-identical: the line
number shows how close the content is, the file number how far from a byte copy.

**Go, not measured.** No pinned Go reference has the Stainless config it was built from: the `test/reference/*-go-*`
pins carry the SDK source and, for some, the spec, but `config` is empty in each, and Honcho's Go SDK
(`honcho-go`) is not pinned at all. A Go build from a config stainlex wrote itself would measure the config, not the
generator, so no Go number is published. Pinning a Go SDK together with its config (for example by adding Honcho's Go
SDK to `test/reference/` with `pnpm reference:fetch`) is the step that makes the Go rows measurable; until then the
Go rows are open.

| Target | Fixture | File class | Identical files / reference files | Identical lines / reference lines |
|---|---|---|---|---|
| Go | none pinned with its config | generatedApi | not measured | not measured |
| Go | none pinned with its config | runtime | not measured | not measured |
| Go | none pinned with its config | scaffolding | not measured | not measured |
