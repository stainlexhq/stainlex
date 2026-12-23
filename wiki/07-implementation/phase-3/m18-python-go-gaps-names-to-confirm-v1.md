---
title: M18 Python and Go gaps names to confirm (v1)
version: 1
status: confirmed 2026-12-15
milestone: M18
---

# Python and Go gaps names to confirm (v1)

Every new user-facing name the [M18 design](m18-python-go-gaps-design-v1.md) proposes, with alternatives and a
recommendation, for the maintainer to rule on before tasks 1311 and 1313 start. Naming is suggest-and-confirm:
nothing here is final. The rules are in [naming conventions](../conventions/naming-conventions-v1.md). User-facing
names break scripts, CI gates or docs links once released, so they are all listed; internal code names follow the
M16 ruling of 2026-12-14 (deferred where only internal). Stainless's own keys (`skip`, `readme_title`,
`enable_v2`, `requirements-dev.lock`) are not new and are not listed.


**Confirmed by the maintainer on 2026-12-15.** Every name below is kept as listed, except three: the skip flag is
`--skip-unsupported`, the version code is `Toolchain/VersionMismatch`, and Python check environments live in the user
cache directory, not in the project. The other designs and plans already use these names.
## 1. Flags

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `--skip-unwritable` | `build`, `preview` | `--skip-unsupported`; `--allow-partial`; `--best-effort` | `--skip-unsupported`: "unsupported" is the user's word and matches the `Unsupported/*` family; "unwritable" is the internal term |
| `--target <name>` (repeatable) | `init` | `--targets <a,b>`; `--language` | Keep. `build`, `conformance` and `build --integrate` already take `--target` |
| `--offline` | `build` (check environments) | `--no-network`; `--cache-only` | Keep, if no global flag of that name exists; task 1350 checks `docs/cli/global-flags.md` first |

## 2. Diagnostic codes

| Name | Severity | Alternatives | Recommendation |
|---|---|---|---|
| `Unsupported/Skipped` | Warning | `Unsupported/SkippedMember`; `Build/Skipped` | Keep: the family is the reason, the suffix the outcome |
| `Toolchain/VersionDiffers` | Warning | `Toolchain/UnpinnedVersion`; `Toolchain/VersionMismatch` | `Toolchain/VersionMismatch`: the usual phrase |
| `Toolchain/TestDependencyMissing` | Error | `Toolchain/MissingTestDependency`; `Breaking/PrerequisiteMissing` | Keep, matching `Toolchain/NotFound`'s noun-then-state form |
| `Toolchain/EnvironmentUnavailable` | Error | `Toolchain/EnvironmentCold`; `Toolchain/OfflineCacheEmpty` | Keep: covers both no network and a cold cache |
| `Model/SharedUsesUnshared` | Error | `Model/SharedReferencesResource`; `Shared/UsesResourceModel` | Keep: says what is wrong in the user's terms |

None is a Stainless diagnostic: each is a stainlex code, added to [F4](../../02-spec/f04-diagnostics.md) with
"Specified on" its feature, so no Stainless code is invented.

## 3. Output fields and files

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `detail` | `--format json` diagnostics | `debug`; `internal`; `evidence` | Keep: holds the owner, the phase and the evidence together |
| `skipped` | `--format json` build summary | `omitted`; `unsupported` | Keep: matches `Unsupported/Skipped` |
| `applied` | `lint --fix --format json` | `fixes`; `patched` | Keep |
| `.stainlex/surface-positions.json` | written with the output | `.stainlex/positions.json`; inside `.stats.yml` | Keep; `.stats.yml` is Stainless's file and stays as Stainless writes it |
| `.stainlex/cache/python-check/` | the check environment | a user cache dir (`~/.cache/stainlex`) | the user cache dir: environments are shared across projects, and it keeps the repo clean |

## 4. Generated SDK names

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `path_<name>` | Python, a path parameter clashing with a body field | `<name>_path`; `<name>_param` | Keep, pending task 1310's search (U-5) |
| `OffsetPage[T]`, `OffsetPageAutoPager[T]` | Go pagination | the config scheme's name only | the scheme's name, as every other page kind (`offset_page` → `OffsetPage`); the AutoPager suffix as AG writes it |
| `types/shared_params/` | Python | `types/shared/params/` | Keep, following P (U-6) |

## 5. Docs pages and tools

| Name | What | Alternatives | Recommendation |
|---|---|---|---|
| `docs/targets/support-matrix.md` | the generated per-target page | `docs/cli/targets.md`; `docs/support.md` | Keep: a `targets/` folder leaves room for one page per target |
| `tools/generate-support-matrix.mjs` | its generator | `tools/generate-target-support.mjs` | Keep, matching `generate-diagnostic-catalogue.mjs` |
| `tools/measure-fidelity.mjs` | the B8 measurement | `tools/compare-with-stainless.mjs` | Keep |
| `m18-fidelity-v1.md` | the wiki page with the numbers | `m18-parity-numbers-v1.md` | Keep |
