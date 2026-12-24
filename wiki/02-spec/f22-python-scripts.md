---
id: F22
title: Python target, scripts and CI notes
status: notes
area: target
phase: 2
depends_on: [F22]
stainless_keys: []
---

# Python target: scripts and the CI file (M5 task 420)

Dated notes of task 420, on their own page to hold [Python](f22-python.md) under its line budget. Evidence letters: O =
OneBusAway python-sdk `@b90fe1f`, A = anthropic-sdk-python `@40155da`, L = lithic-python `@a345491`.

**Update 2026-11-14 (task 420, fix round 1).**
- **What is written.** `scripts/bootstrap`, `format`, `lint`, `mock`, `test`, `scripts/utils/ruffen-docs.py` and
  `.github/workflows/ci.yml`. The Rye form is O's scripts and the uv form A's, chosen as `pyproject.toml` is. The CI file is L's
  lint, build and test jobs without the hosted parts (P8). `settings.file_header` heads each script after its shebang.
- **Pydantic v1 skip (A `scripts/test:67-69`).** The uv `scripts/test` runs the lowest and highest supported Python under
  both Pydantic majors and skips v1 on the highest only when that is 3.14 or later, where v1 is unsupported. A range capped
  below 3.14 runs v1 on every bound.
- **`scripts/mock` omissions (UNCONFIRMED).** Three things in O's script are not written. The `--install` branch (O
  `scripts/mock:7-10`) only pre-fetches Steady. The `STAINLESS_OPENAPI_SPEC_URL` fallback (`:15-16`) and the embedded,
  gzipped copy of the spec (`:18-23`) are how O gets a spec with no argument. stainlex has no spec URL to embed, and its
  `.stats.yml` carries no `openapi_spec_url` (`StatsFileService`), so the spec comes only from the first argument or an
  `openapi_spec_url` line the customer adds (A `scripts/mock:7-18`).
- **The generated CI `test` job fails out of the box.** `scripts/test` starts the mock through `scripts/mock`, which stops
  with "No OpenAPI spec path/url provided" when it has neither, and the job sets no `TEST_API_BASE_URL`. A generated
  SDK's CI test job is red until the customer adds `openapi_spec_url` to `.stats.yml` or points `TEST_API_BASE_URL` at a
  server. Open item.
- **The uv-form `ci.yml` is UNCONFIRMED.** No uv SDK's `ci.yml` is pinned. The uv installer step and `uv build` are
  stainlex's own, and the generated file says so in a comment. The uv installer is not version-pinned, while Rye is (0.44.0).
- **Executable bit (built, 2026-11-14).** writer-kit `IOutputFile` has an optional `isExecutable`. The output file
  writer calls `IFileSystem.makeExecutable` (`chmod 0o755`, a no-op on Windows) after writing such a file, and the mode
  survives the rename into the output path. `scripts/bootstrap`, `format`, `lint`, `mock` and `test` are executable and
  `ruffen-docs.py` is not. **UNCONFIRMED:** that the references' scripts are `100755` and `ruffen-docs.py` `100644`; the
  pinned `reference.json` records no file mode. The behaviour follows the observed calls: `ci.yml` and `scripts/test` call
  `./scripts/x` directly (L `ci.yml:38,101,104@a345491`, A `ci.yml:35,92,95` and `scripts/test:33@40155da`, all read from
  the pinned cache; L's `scripts/` and A's `ci.yml` are now in the pins). The mode is part of the output's identity in
  the Python writer spec's hash, and not in the determinism manifest elsewhere. **Git:** the generated branch
  is built by `git add --all` from the output directory (`GeneratedBranchService.commitRootTree`), which records the
  executable bit from the file system. On Windows, where `core.fileMode` is false, git records `100644`; follow-up
  (not built, owner F37, M6b): stage executables with `git update-index --chmod=+x` from the files' flags.
- **`ruffen-docs.py`.** Written from behaviour. It honours `-l` (O's accepts it and always uses 100) and has no `-S`.
  Tests in `python-scripts.process.spec.ts` cover `-l`, the `pycon` prompts and the exit codes.
- **Repository files (M18 task 1349, 2026-12-23).** `CONTRIBUTING.md`, `SECURITY.md` and `CODEOWNERS` are written, and the README ends with a Contributing section; see the dated note on [F34](f34-readme-and-repo-scaffolding.md). The guide names `scripts/bootstrap`, `format`, `lint`, `mock` and `test` and the uv or Rye commands.
