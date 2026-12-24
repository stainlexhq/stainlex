---
title: M18 Python and Go gaps design (v1) — decisions, evidence, hotfix, skip-and-warn, messages, support matrix
version: 1
status: approved 2026-12-15 (decisions H-1 to H-26 ruled)
milestone: M18
---

# M18 Python and Go gaps design

This page describes what milestone M18 of **stainlex** would deliver. Stainlex is the open-source SDK generator with
the full functionality of Stainless and native `stainless.yml` migration. M18 fixes every Python and Go SDK-generation
issue in the maintainer's product evaluation of CLI 0.1.3 (2026-12-15): U1–U5, P1–P8, G1–G8, B1–B8 and C1–C7 of the
issue list, plus the Python, Go and cross-target generation issues the evaluation's four findings files raise that the
list does not (C8–C13, G9–G13, §2.2). Issues outside SDK generation are kept, with where each belongs, on the
[appendix](m18-python-go-gaps-design-appendix-v1.md) §A.

**Nothing on these pages is decided.** Every choice with more than one reasonable option is in §0 with its options, a
recommendation marked "Recommended (pending maintainer decision)", and what it changes. The rest of the design is
written as if the recommendations were taken, so each section reads whole; a ruling against a recommendation changes
the sections and task briefs it names. The proposed decision-log entries D147–D154 stay "(proposed)".

The pages: this one (§0–§6: decisions, sources, the issue map and order, the hotfix, skip-and-warn, messages, the
support matrix); [design 2](m18-python-go-gaps-design-2-v1.md) (§7–§8: the Python and Go shapes);
[design 3](m18-python-go-gaps-design-3-v1.md) (§9–§16: checks in `build`, `diff --breaking`, init and config, fidelity,
back-compatibility, tests, risks, decisions to record); the [appendix](m18-python-go-gaps-design-appendix-v1.md)
(other findings, the UNCONFIRMED register, the claim check). Tasks: the [M18 plan](m18-python-go-gaps-plan-v1.md),
[tasks 2](m18-python-go-gaps-plan-tasks-2-v1.md), [tasks 3](m18-python-go-gaps-plan-tasks-3-v1.md). Names:
[names to confirm](m18-python-go-gaps-names-to-confirm-v1.md).

The design argues from `develop` at `a67d4108` (the 0.1.3 source; the worktree tip `16cb90fd` changes only `docs/`
and `wiki/`), read on 2026-12-15, and from the evaluation's transcripts (`notes/product-eval/*/transcript`, a private
note quoted where used). Paths are relative to the repository root.

---

## 0. Decisions for the maintainer

Each row: the question, the options (detail in the section named), the recommendation, and what it changes. Tasks
that wait on a decision say "Waits on H-n".

**Ruled by the maintainer on 2026-12-15.** Every decision H-1 to H-26 takes the recommended option, with these readings:
- **H-1:** all six hotfix items ship now, in the open 0.1.4.
- **H-26:** M18 ships as each part lands rather than as one milestone release. A `feat` bumps the minor (0.2.0) and a
  `fix` bumps the patch (0.1.x), as `release-please-config.json` is set.
- **Release notes:** no stability notice anywhere. A release that breaks something lists its breaking changes in its
  notes, taken from `feat!:` / `fix!:` commits or a `BREAKING CHANGE:` footer. A release with none says nothing about
  breaking changes.
D147 to D154 are approved.

| # | Question | Options | Ruled 2026-12-15 (the recommendation; H-26 see note) | What it changes |
|---|---|---|---|---|
| H-1 | Which items ship as a 0.1.x hotfix (§3) | (a) U1, U2, U3 (honest refusal), U4, B1, B2; (b) the evaluation's three: U1, U2, U3; (c) none, all in M18 | (a): each is S, user-blocking, touches no shared seam, and has a failing case to test; B1 and B2 make `go build` and `gofmt -l` fail on every Go SDK | the hotfix task list, the 0.1.4 notes |
| H-2 | How U2 (no-op `diff --breaking` exits 1) is fixed (§3.2) | (a) run the baseline check against the base output too and report only errors new in the head; (b) require the pinned pyright 1.1.399; (c) change `tests/utils.py`'s annotation; (d) (a) and a version warning | (d): (a) removes every environment-made false break; the warning tells the user why pyright drifted. (c) moves stainlex's bytes off Stainless's, which ship the same code | `baseline-compile-check.service.ts`, one new Warning |
| H-3 | How U3 (Python/Go conformance from npm) is fixed (§3.3) | (a) refuse cleanly: "runs from a source checkout", exit 2; (b) ship the seeds and build the environments online on first use; (c) (a) as the hotfix, (b) in M18 | (c): the seeds point at repository caches (`.cache/uv-python`, `.cache/gomod`) that the tarball must not carry, so shipping the files alone does not work | task 1302 (hotfix), task 1355 (M18) |
| H-4 | How U1 (adopt's 20,000-character git cap) is fixed (§3.1) | (a) bound the queries (`--since=<freeze>`, probe with `-n 1`) and give list reads their own larger limit; (b) raise the one cap; (c) stream git output | (a): the bot-commit probe needs one commit, not all; (b) only moves the cliff; (c) changes the writer-kit runner for every command | `git-history.service.ts`, one constant |
| H-5 | Skip-and-warn: the mechanism (§4.2) | (a) a `build` flag that skips every unwritable method, model or scheme; (b) a config key; (c) no automatic skip: each `NotYetWritten` carries a patch adding `skip: [<target>]`, applied by `lint --fix`; (d) (a) and (c) | (d): (c) is Stainless's own key (`resources.*.methods.*.skip`), explicit and reviewable (P1, P6); (a) gets a first SDK in one command | `build` options, the finding mapper, lint fixes |
| H-6 | Skip-and-warn: default on or off (§4.3) | (a) off, opt in per run; (b) on, `--strict` to refuse; (c) on only for `preview` | (a): P6, nothing falls back silently; today's exit codes and CI gates keep their meaning | the default, docs |
| H-7 | What a skipped method looks like (§4.4) | (a) absent from code, README and `api.md`, listed in the build summary and a `Unsupported/Skipped` Warning each; (b) a stub that raises "not available"; (c) (a) plus a README "Not yet available" list | (a): the same as a config `skip` today; (b) invents a public surface Stainless never had (P2); (c) puts generator state into the user's README | the writers' exclusion path |
| H-8 | Skip-and-warn exit code (§4.5) | (a) 0 when everything else is written and checked; (b) 1 always when anything was skipped; (c) a dedicated code | (a): the user asked for the skip; the Warnings and summary carry it; `--fail-on warning` already turns it into 1 | `exit-code.service.ts` |
| H-9 | Message format (§5.2) | (a) one user sentence with the fix; owner, phase and evidence in a `detail` field shown by `--debug` and in `--format json`; (b) keep owners, drop only pinned-SDK refs; (c) a docs link per kind | (a): the user can act on "write `skip: [python]` or wait for support of integer path parameters"; maintainers keep everything behind `--debug` | `IDiagnostic`, the finding mapper, every refusal reason |
| H-10 | Note volume (§5.4) | (a) group repeated Notes per code into one line with a count, full list behind `--verbose`; (b) leave as is; (c) hide Notes by default | (a): a Spotify build prints 114–129 diagnostics, 85 of them `Endpoint/NotConfigured` | `diagnostics-reporter.service.ts` |
| H-11 | Support-matrix form (§6) | (a) a docs page generated from a registry in code, checked in CI with `--check`; (b) a hand-written page; (c) a `stainlex targets` command; (d) (a) and (c) | (a): one source of truth; (c) can come later from the same registry | a registry refactor, a generator, a page |
| H-12 | Unsourced shapes (§1.3, §7, §8) | (a) a time-boxed spike pins new Stainless SDKs that show them (D97-style reads), then write what is seen; whatever stays unseen is written by analogy and marked UNCONFIRMED; (b) write all by analogy now; (c) keep refusing | (a): D103 item 4 made "phase 3, re-check on new evidence" the owner of exactly these; (c) leaves Petstore unbuildable | task 1310, every shape task's evidence line |
| H-13 | Which Go surface the shape fixes cover (§8.1) | (a) both v1 and v2; (b) v2 only, and `init` writes `enable_v2`; (c) v1 only | (a): migrated v1 SDKs must keep their surface (P2), new SDKs follow current Stainless Go (v2) | the Go lane's size |
| H-14 | Python integer path parameter guard (§7.1) | (a) keep `if not x: raise ValueError` for `str` only; (b) check `is None` for every type; (c) no guard | (a): `0` is a valid id; Stainless's guard exists only for strings (no pin shows another type) | one writer branch |
| H-15 | Python parameter-name clash (§7.7) | (a) rename the path parameter to `path_<name>`; (b) rename the body field to `body_<name>`; (c) refuse with a fix telling the user to set `param_name` | (a) if task 1310 finds no Stainless example; positional path arguments rarely appear by keyword | one rename rule |
| H-16 | P5 naming of an object inside a map (§7.5) | (a) in the shared IR for every target; (b) Python only | (a): one naming rule; the TypeScript output gains a named interface only where it wrote an inline one, checked by goldens | `nested-type-naming.service.ts`, TS goldens |
| H-17 | Python/Go checks in `build` (§9.1) | (a) run when the toolchain is found, else one Warning "not checked"; (b) always, fail without the toolchain; (c) opt-in `--check` | (a): matches TypeScript's run-by-default without making Python/Go a hard dependency of every build | `checkCommands`, two profiles |
| H-18 | Python check environment (§9.2) | (a) `uv` creates a cached venv from the generated `pyproject.toml` and `requirements-dev.lock`, online unless `--offline`; (b) the user's active environment; (c) the repository's seeded wheels only | (a): reproducible and isolated; (b) checks the user's machine, not the SDK; (c) works only in a checkout | the Python check runner |
| H-19 | Go tests against a started mock (§9.3) | (a) yes, the same Prism TypeScript uses, on a free port; (b) `go build` and `go vet` only | (a): the generated tests exist and only need `TEST_API_BASE_URL` | the Go profile writes `mockSpec` |
| H-20 | Python lock file (B4, §9.4) | (a) write `requirements-dev.lock` as Stainless does (A, lumaai); (b) cap pydantic in the dev group; (c) document only | (a), once the spike confirms the lock's form: pinned SDKs ship one, and it ends the pydantic drift | a new artefact |
| H-21 | `go.sum` (B1, §3.5) | (a) a constant `go.sum` beside the module requirements; (b) run `go mod tidy` in `build` | (a): deterministic and offline (P3, P8); the hashes are the ones Stainless's own SDKs commit | one constant, one file |
| H-22 | `diff --breaking` across targets (C5, §10) | (a) one position-aware policy (request or response) shared by every target, the writer recording each symbol's position; (b) align TypeScript to Python's rules; (c) document the difference | (a): oasdiff and P2 both judge by position; a user with TS and Python must get one answer | the surface model, each target's rules |
| H-23 | `init` and Python/Go (C7, §11.1) | (a) `init --target <name>` (repeatable), TypeScript by default, with `output_path` written per target; (b) write all three; (c) keep TypeScript only and print how to add one | (a): a user asks for what they need; (b) would fail on Petstore until M18 lands | `init`, its docs |
| H-24 | The fidelity goal (B8, §12) | (a) measure and publish file and line identity per target and per file class (generated API, runtime, scaffolding) on the pinned fixtures, no threshold; (b) set a threshold now; (c) byte parity as an aim, runtime included | (a): runtime files are written fresh, never copied (M5 standing rule), so byte parity of runtime is not a goal; measure first, set a target after | a report page, a parity script |
| H-25 | Milestone order (§2.4) | (a) hotfix, then seams (messages, registry, skip-and-warn), then four parallel lanes (Python, Go ×2, checks, tooling), close; (b) the evaluation's order; (c) skip-and-warn alone first as 0.2.0 | (a): skip-and-warn and messages help every spec at once and the registry is touched by every shape fix | the plan's order and estimate |
| H-26 | Release vehicle for M18 (§2.4) | (a) one minor release (0.2.0) after the gate; (b) a minor per lane; (c) a release after the seams, then one at the close | (c): skip-and-warn makes real specs build a whole lane-set earlier | release-please notes |

---

## 1. Intent and constraints

### 1.1 Intent

Make Python and Go usable on the specs the evaluation used (Petstore v3, Spotify, Honcho), make every remaining gap
visible before build time, and make a build's verdict trustworthy (the output is checked, a no-op diff is clean).
Stainless parity is the goal ([principles](../../01-principles/principles.md) P1, P2, P4, P7): each shape is written
the way a pinned Stainless SDK writes it, and where none shows it, §1.3 applies.

### 1.2 Constraints

- **P6.** Nothing falls back silently: skip-and-warn is opt-in per run or explicit in config (§4).
- **P3.** Every new file (`go.sum`, a lock, the support page) is deterministic; no build-time resolution.
- **P8.** Builds stay offline-capable: online steps (H-18) are optional and cached; nothing phones home.
- **P9.** A shape that was refused and is now written changes no previously written output, so no edition is needed;
  any change to already-written output (P5's naming if H-16 (a), B2's comment) is checked by goldens and listed in §13.
- **M5 standing rule** ([M5 design](../phase-2/m5-design-v1.md) §1): runtime files are written fresh to the reference's
  public surface and behaviour, never copied. D103 item 2 (provenance) and item 4 (unsourced items) hold.

### 1.3 Evidence and its gaps

Evidence letters (pinned clones, read-only, `test/reference/.cache/<pin>-source`): **H** honcho-python-core@9be4f056,
**A** anthropic-sdk-python 0.90.0, **O** onebusaway-python 1.31.0, **I** isaacus-python@12b6674c, **P** openai-python
2.54.0 (Castiron, a lead only, ON-66); **L** lithic-go 0.116.0, **K** knock-go 1.5.0, **Y** hypeman-go 0.21.0,
**AG** anthropic-sdk-go 1.31.0, **OG** openai-go@e75e3aaf; **B** believe-typescript@e335bef3.

**Correction, 2026-12-24 (ruling R46).** openai-go@e75e3aaf is Castiron output ("generated … by Castiron",
`conversations/item.go:1`), which D103 item 2 does not admit as evidence. M18's openai-go cites use **OG**
openai-go@a157b3db (tag v2.7.1, Stainless-bannered) instead, whose `conversations/item.go` is pinned read-only under D97.
The line above is kept as written.

| Shape | Pinned Stainless evidence | Status |
|---|---|---|
| P2 whole body | H `resources/workspaces/sessions/peers.py:112-153, 201-238`, `types/workspaces/sessions/peer_add_params.py:13-17` | seen |
| P4 page with plain `total` | H `pagination.py:13-37`; H config `openapi.stainless.yml:136-165` | seen |
| P5 object in a map | H `types/deriver_status.py:7-40` (`class Sessions`, `Dict[str, Sessions]`) | seen |
| C6 `readme_title` | H `README.md:1,6`; H config `:95` | seen |
| G2 header params | L `card.go:54-55, 1324` (v1); AG `betafile.go:51` (v2) | seen |
| G3 raw body and query | Y `volume.go:76-82, 185-222` (v2) | seen (v2 only) |
| G7 `shared` imports | every pin's `shared/shared.go:5` imports no root package | seen |
| B1 `go.sum` | committed in L, O, OG, AG, Y, K; Y and AG hold our four requirements | seen |
| P1 / G1 non-string path | no Python or Go pin; TypeScript writes any scalar | UNCONFIRMED |
| P3 / G8 offset page | no Python or Go pin; B `src/core/pagination.ts:110-170` (TS) | UNCONFIRMED |
| P6 alias with format | alias (A `types/beta/file_list_params.py:33`) and format (O `arrival_and_departure_list_params.py:21`) apart | UNCONFIRMED |
| P7 name clash | none | UNCONFIRMED |
| P8 `shared_params` | P `types/shared_params/__init__.py:1-16` (lead only) | UNCONFIRMED |
| G4 array whole body | K `user.go:435-440` and Y `instance.go:1787` root-marshal a model, not an array | UNCONFIRMED |
| G6 top-level map response | Y `instance.go:695` map field; no `res *map[...]` | UNCONFIRMED |

Task 1310 (H-12) searches published Stainless SDKs for each UNCONFIRMED row; the [appendix](m18-python-go-gaps-design-appendix-v1.md)
§B is the register.

---

## 2. The issue map and the order

### 2.1 Every issue and where it is handled

| Issue | Section | Tasks | Class |
|---|---|---|---|
| U1 adopt cap | §3.1 | 1300 | hotfix (H-1) |
| U2 / B6 no-op `--breaking` | §3.2, §10.3 | 1301, 1352 | hotfix + M18 |
| U3 / C4 conformance seeds | §3.3, §9.5 | 1302, 1355 | hotfix + M18 (H-3) |
| U4 TS cross-resource page item | §3.4 | 1303 | hotfix |
| B1 `go.sum`, B2 gofmt | §3.5, §3.6 | 1304, 1305 | hotfix (H-1) |
| U5 / C1 skip-and-warn | §4 | 1313 | M18 |
| C2 messages | §5 | 1311, 1315 | M18 |
| C3 support matrix | §6 | 1312, 1370 | M18 |
| P1–P8 | design 2 §7 | 1320–1327 | M18 |
| G1–G8 | design 2 §8 | 1330–1336 | M18 |
| B3, B7 checks in build | design 3 §9 | 1350, 1351 | M18 |
| B4, B5 mypy/pyright | design 3 §9.4 | 1353 | M18 |
| C5 `--breaking` parity | design 3 §10 | 1360, 1361 | M18 |
| C6 `readme_title` | design 3 §11.3 | 1328 | M18 |
| C7 init | design 3 §11.1 | 1362 | M18 |
| B8 fidelity | design 3 §12 | 1371 | M18 |

### 2.2 Issues the findings add (not in the issue list)

| # | Issue | Evidence | Section, task |
|---|---|---|---|
| C8 | the same unwritable-shape failure exits 2 in one run, 1 in another | SG `08-build-petstore.txt` exit=2, `09-…-all.txt` exit=1 | §5.5, 1314 |
| C9 | `--breaking` does not check pytest/respx first; one missing import gives 57 errors | SC `10a-diff-breaking-0-envfail.txt` | §10.3, 1354 |
| C10 | per-parameter `explode: true` is not honoured in any target | SG `03-init-petstore.txt` (`Parameter/StyleNotHonoured`) | §11.4, 1364 |
| C11 | `init` keeps a relative server URL, which fails its own lint | SG `03-init-petstore.txt` (`Environment/InvalidURL`) | §11.2, 1363 |
| C12 | `init` names `Pet2`/`User2` (cause UNVERIFIED) | sdk-generation FINDINGS §1 | §11.2, 1366 |
| C13 | `lint --fix` changes the file without saying what it changed | spec-change FINDINGS bug 4 | §11.5, 1365 |
| G9 | `targets.go.enable_v2` (outside `options`) is silently ignored | `surface-selection.service.ts:47` | design 2 §8.9, 1337 |
| G10 | v2-only refusals: `int32` properties, query arrays, a date body param, Spotify responses | scratch v2 rebuild of both specs | design 2 §8.10, 1338 |
| G11 | Go writes no deprecation and drops README code examples | SG `22-…`, `16-…` | design 2 §8.11, 1339 |
| G12 | Go writes no `CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS`, `MIGRATION.md` | SG `22-…`, `23-…` | design 2 §8.11, 1340 |
| G13 | Go refuses a client whose operations need credentials no option supplies | SG `06-lint-petstore-tuned.txt` | design 2 §8.12, 1341 |

### 2.3 What the evaluation got wrong or could not see

The [appendix](m18-python-go-gaps-design-appendix-v1.md) §C checks each claim against its transcript. The ones that
change the plan: **B6** is Stainless's own code (A, I and H `tests/utils.py` carry the same `@contextlib.contextmanager`),
flagged only by pyright newer than the pinned 1.1.399; the defect is that the baseline check never subtracts errors the
base already has (§3.2). **B4/B5** reproduce on Stainless's isaacus SDK under the same pins: pydantic drift after 2.12.5
and the uninstalled `aiohttp` extra, not a stainlex rewrite bug (§9.4). **U3** is not only packaging (§3.3). **Go** ran
on the default v1 surface; v2 writes three of the refused shapes and refuses others (§8.1). The "ghost binding is
silent" finding did not reproduce: 0.1.3 raises `Endpoint/NotFound` (appendix §A).

### 2.4 Order (H-25, H-26)

Recommended (pending maintainer decision), and where it differs from the evaluation's suggested order (§E there):
1. **Hotfix 0.1.4** (1300–1307): U1, U2, U3's honest refusal, U4, B1, B2, and the automatic `main` → `develop`
   back-merge the maintainer asked for (1307). The evaluation put B1/B2 fourth and U2/U3
   seventh; they are each an S fix that unblocks a user today, so they go first.
2. **Seams** (1310–1315): the evidence spike, user-facing messages, the refusal registry, skip-and-warn, exit codes,
   Note grouping. The evaluation put path parameters first; skip-and-warn helps every spec at once, and the registry is
   touched by every shape fix, so it lands before the lanes branch. Release 0.2.0 here (H-26 (c)).
3. **Lanes in parallel:** Python shapes (P1 first, as the evaluation says); Go A (path, header, bodies); Go B
   (pagination, maps, shared, v2 rows, files); checks (B3, B7, B4); tooling (C5, C7, C10–C13). The evaluation ran
   checks fourth, after pagination; here they run beside the shapes, so each shape lane's output is checked as it lands.
4. **Close** (1370–1373): the support matrix generated from the final registry, the fidelity report, names and proof,
   the gate. Release 0.3.0.

---

## 3. The hotfix items

Each ships on a `hotfix/0.1.4` branch from `main`, merged into `main` and back into `develop` (D141).

### 3.1 U1 — `adopt` fails on any mature repository

**Root cause.** `gitOutputLimitChars = 20_000` (`packages/repo/src/constants/git-command-limits.constant.ts:15`), set on
every git call by `GitCommandService.toRequest` (`git-command.service.ts:211`). `listAuthoredCommitsAfter`
(`git-history.service.ts:316-347`, called from `adoption-precondition.service.ts:64`) lists every bot commit with no
date bound and filters by time in JS; at about 70 characters a line it fails near 280 commits with "its output was too
long" (`assertListComplete`, `:533-540`). Transcripts MG `06`–`08` show the failure; the 895-commit count is the
evaluator's and is not in a transcript.

**Design (H-4 (a)).** The probe asks git for at most one commit after the freeze (`--since=<freeze>` on the committer
date, `-n 1`), keeping the author-versus-committer caveat at `:311-314` by checking the date in JS on the one line.
List reads that must be complete (`git cherry`, `for-each-ref`, `ls-files --others`, `diff --name-only`,
`listTrailerValues`) get a separate `gitListLimitChars` (8 MB, as `gitFileLimitChars` is for files). **Risk:** a list
above 8 MB still fails, with the same honest message. **Tests:** a fixture repository with 1,000 bot commits adopts;
`it('probes for one bot commit after the freeze')`; the existing adopt specs.

### 3.2 U2 — a no-op `diff --breaking` exits 1

**Root cause.** `BaselineCompileCheckService.checkDirectory` (`packages/core/src/services/baseline-compile-check.service.ts:183-195`)
reports every type error in a copied baseline test as a break and never checks the base itself. The CLI runs whatever
pyright `STAINLEX_TOOLCHAIN_PYRIGHT` or `PATH` gives (`packages/core/src/constants/external-toolchains.constant.ts:56-62`);
the evaluation's 1.1.414 flags `contextlib.contextmanager` as deprecated (SC `10a-diff-breaking-noop.txt`, exit=1), and
1.1.399 does not (verified by the M18 research on the generated file and on I's `tests/utils.py:153`).

**Design (H-2 (d)).** The check runs the same command on the base output with the base tests, and a head error counts
only when the same (file, rule, message) is absent from the base run. The pyright version is read once (`--version`);
one Warning `Toolchain/VersionMismatch` names the pinned and the found version. **Cost:** one more type-check per
target per run (`--breaking` already takes 1–2 minutes). **Tests:** `it('reports nothing for diff --breaking HEAD
HEAD')` under a stub pyright that always reports one error; `it('reports an error new in the head')`.

### 3.3 U3 — Python and Go conformance from the npm package

**Root cause.** The drivers resolve `repositoryRoot` from `import.meta.url` (`packages/targets/python/src/services/python.conformance-driver.ts:62-65`,
`packages/targets/go/src/constants/go-conformance-driver.constant.ts:35`), which the bundle rewrites to `dist/tree/`
(`tools/lib/ship-assets.mjs:79-107`). `tools/seeds` is in neither shipped list (`apps/cli/tools/bundle-cli.mjs:44-49`,
`ship-assets.mjs:27-37`). Shipping it is not enough: the seeds point at `.cache/uv-python`, `.cache/gomod` and
`.cache/wheelhouse` (`python.conformance-driver.ts:165,174-191`), which the tarball test forbids (`pack-cli.spec.ts:203-210`).

**Design (H-3 (c)).** The hotfix detects the missing seed before any work and refuses with a usage error (exit 2, not
3): "Python conformance runs from a stainlex source checkout in 0.1.x; see docs/cli/commands/conformance.md." The
release tarball e2e (`test/e2e/release-tarball.e2e.spec.ts:167-186`) gains Python and Go runs that expect that refusal.
M18 task 1355 makes conformance run from the package (design 3 §9.5).

### 3.4 U4 — TypeScript misses a cross-resource page-item import

**Root cause.** `ResourceTypeDeclarationService.listUsedModelNames` (`packages/targets/typescript/src/services/resource-type-declaration.service.ts:259-291`)
never collects `method.pagination.itemType`; the item is rendered (`resource-method.service.ts:423-426`) but not imported
by `buildModelImports` (`resource-file.service.ts:326-344`). Honcho's `workspaces.peers.sessions.list` pages over
`Session`, owned by the cousin resource `workspaces.sessions` (MG `13-build-typescript-full.txt`: six `TS2552` errors).
**Design.** Collect the page item's model names with the response scope. **Tests:** an acceptance spec with a
cousin-owned page item that type-checks; the same fixture through Python and Go in M18 (task 1350's checks).

### 3.5 B1 — no `go.sum`

**Root cause.** Deliberate: `go-package-files.service.ts:12-14` and [M5 design](../phase-2/m5-design-v1.md) decision 10
("resolving needs the network"). The requirements are fixed (`go-module-requirements.constant.ts:10-13`: gjson 1.18.0,
sjson 1.2.5, match 1.1.1, pretty 1.2.1), and Y and AG commit exactly their ten `go.sum` lines. **Design (H-21 (a)).**
A `goModuleSums` constant beside the requirements, one entry per version, written as `go.sum`. **Tests:**
`it('has an h1 and a go.mod line for every requirement')`; an offline `go build` with `GOFLAGS=-mod=readonly` in a Go
process spec. A requirement bump without its sums fails the first test.

### 3.6 B2 — seven files fail `gofmt -l`

**Root cause.** `GoSourceService.wrapComment` (`packages/targets/go/src/services/go-source.service.ts:77-91`) splits a
description ending in `\n` (YAML `|`) and writes the empty last paragraph as `//`; gofmt rewrites it only on top-level
declarations (`V1StructService.renderEnum`, `v1-struct.service.ts:203`). **Design.** Trim trailing blank lines before
wrapping, as Python's docstrings do (`python-docstring.constant.ts:69-74`). **Tests:** a `|` description in a fixture
of a gofmt-checked process spec (`test/support/gofmt-check.mts`). Field comments lose the same stray `//` (§13).

---

## 4. Skip-and-warn (C1, U5)

### 4.1 Problem

`reportUnwritableShapes` (`packages/core/src/services/target-build.service.ts:85-135`) raises one error per shape and
blocks the target when any exists (`:132`); `write()` also throws on any shape (`typescript.writer.ts:147-153`). One
integer path parameter means no Python SDK; 18 Spotify methods meant no TypeScript SDK (SG `15-init-spotify.txt`).
`diagnostics.ignored` hides the message but does not unblock (the block reads `shapes`, not the collector).

### 4.2 Mechanism (H-5 (d))

- **Config path, always on.** Each `Unsupported/NotYetWritten` whose shape belongs to one method, one model or one
  pagination scheme carries a `patch` that adds that language to the member's `skip` list (`resources.*.methods.*.skip`,
  `resources.*.models.*.skip`; Stainless's own keys, honoured today, `honoured-keys.constant.ts:303,325`). `lint --fix`
  applies it like the two patches it applies today (`lint-fix.service.ts:54-105`). A scheme's patch skips every method
  that uses it. A client-level shape has no patch.
- **Flag path, opt-in.** `build --skip-unsupported` (name on the names page) synthesises the same exclusions in memory,
  before `toWrittenModel`, then re-inspects: a skipped model that a written type still uses (`excludedModelUsed`,
  `resource-type-declaration.service.ts:315-338`) skips the methods that use it, until a fixed point. A client-level
  shape still blocks the target.

### 4.3 Default (H-6 (a))

Off. Without the flag nothing changes: same diagnostics, same exit codes.

### 4.4 What a skipped member looks like (H-7 (a))

Absent from the code, `api.md` and the README, exactly as a config `skip` (the writers already drop `excludedTargets`
members through `MemberExclusionService`). Each skip raises one **Warning** `Unsupported/Skipped`: "Skipped
`pets.retrieve` in the python SDK: integer path parameters are not supported yet. To keep this out of the SDK on
purpose, add `skip: [python]` to the method (`stainlex lint --fix` does it)." The build summary ends with "python:
written without 6 methods (see the Warnings)." `--format json` lists them under `skipped`.

### 4.5 Exit codes (H-8 (a))

0 when the rest is written and passes its checks; 1 when a check fails or a client-level shape blocks; `--fail-on
warning` makes any skip 1. The table in `docs/cli/exit-codes.md` gains the row.

### 4.6 Risks

A cascade can empty a resource; the summary names each skipped member so a large cascade is visible. The fixed point
terminates because each pass only adds exclusions from a finite set.

---

## 5. User-facing messages (C2)

### 5.1 Problem

The mapper writes "The python target cannot write method pets.retrieve: parameter petId: positional, and no string
path parameter yet (F22 (M5)), so python is not built." (`packages/core/src/services/target-finding-mapper.service.ts:98`).
Owners are constants (`pythonSkeletonOwner`, `python-target.constant.ts:11`; `goShapeOwner` and `goPhase3Owner`,
`go-written-scope.constant.ts:29,35`), and reasons carry pinned-SDK refs (G8's `L:pagination.go:14-121@008aeaf`).
`IDiagnostic` (`packages/diagnostics/src/interfaces/i-diagnostic.ts:11-27`) has no field for them; `--debug` prints
only an internal error's stack.

### 5.2 Format (H-9 (a))

- **Message:** what is not supported, in user words, and the two ways forward: "The python SDK cannot include
  `pets.retrieve` yet: integer path parameters are not supported. Skip it with `skip: [python]` on the method, or
  build with `--skip-unsupported`."
- **Detail** (new optional `detail` on `IDiagnostic`): the owner, the phase, the internal reason and the evidence refs.
  Printed under the message with `--debug`; always in `--format json`.
- Every reason becomes a registry row with a user phrase and an internal reason (§6), so no shape is left with
  maintainer text.

### 5.3 Other internal references in user output

`Config/NotYetHonoured` ("(F34, phase 1)", `unhonoured-key-report.service.ts:298`) and the migrate report's wiki paths
(`migration-report.service.ts:19`, `migration-renames.constant.ts:6,25`) move the same way: owner and phase into
`detail`; wiki paths replaced by public docs pages.

### 5.4 Volume (H-10 (a))

Repeated Notes of one code print as one line, "85 endpoints are in the spec but not in the config
(Endpoint/NotConfigured); `--verbose` lists them." Warnings and errors are never grouped.

### 5.5 Exit codes (C8)

The same blocked target exits 2 in `08-build-petstore.txt` and 1 in `09-…` (verified by the claim check). Task 1314
reproduces both commands, finds the path that maps a blocked target to usage (2), and makes it 1 (failed), matching
`exit-code.service.ts:21-26`. The root cause is UNVERIFIED (appendix §B).

---

## 6. The support matrix (C3)

### 6.1 Problem

A user learns which shapes a target writes only at build time. There is no registry: TypeScript has a kind-to-owner
table (`packages/targets/typescript/src/constants/unwritable-shape-owners.constant.ts`), while Python and Go reasons are
strings inside rule functions (`unwritable-shape-rules.constant.ts`, 432 lines; Go's `*-refusal` and `*-scope`
constants). `docs/` has no per-target page.

### 6.2 Design (H-11 (a))

- **Registry** (task 1312): each target exports a table of refusal rows (`IUnwritableShapeRow`: kind, user phrase,
  internal reason, owner, evidence status), and every refusal is built from a row. The TypeScript table is extended,
  not duplicated. The finding mapper (§5) reads the row.
- **Page** (task 1370): `tools/generate-support-matrix.mjs` writes `docs/targets/support-matrix.md` from the registries,
  `writer.releaseState`, `artefactSupport.writtenArtefacts` and `keyOwnership`: one table per target (shape, written or
  not, since which version), one table of targets (written, no writer). `--check` runs in CI like
  `generate-diagnostic-catalogue.mjs --check`.
- **Tests:** `it('builds every refusal from a registry row')` per target; the generator's `--check`.
