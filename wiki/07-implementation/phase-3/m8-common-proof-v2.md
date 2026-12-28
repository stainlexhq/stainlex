---
title: The M8 common modules proof (v2)
version: 2
status: complete 2026-12-27
milestone: M8
---

# The M8 common modules proof (v2)

M8 of **stainlex**, the open-source SDK generator with the full functionality of Stainless, built what the MCP server, the CLI
and the docs site share: the model and config seams, the snippets, SDKJSON, the docs search entries, the conformance drivers and
the seeds. This page shows what proves each row of its gate, and what does not.

The gate is §8 of [the design](m8-common-design-v2.md).

**The runs,** both on `2945bd9b0`, 2026-12-27:
- **Linux:** CI [52128231028](https://github.com/stainlexhq/stainlex/actions/runs/52128231028), green in every job.
  1,269 spec files passed. Every spec named on this page is in its logs as passed.
- **Windows:** the same jobs on GitHub's Windows machines, [52128219445](https://github.com/stainlexhq/stainlex/actions/runs/52128219445).
  Every job is green but `release-tarball`, where 13 of 14 tests passed. The other one builds every fixture twice, and its limit of 10
  minutes for each build stopped it, two times. It had passed in the run before,
  [52090351955](https://github.com/stainlexhq/stainlex/actions/runs/52090351955). The limit is 20 minutes now, and the Windows run
  of the branch `release/0.4.0` repeats it before anything is published.

"Unit" below is the `Build and unit` jobs. What came after `2945bd9b0` is that limit, two test helpers, the
plans, and docs.

## 1. The gate

| Row | Evidence | Where |
|---|---|---|
| Renumber, and one owner for each feature and key | `python3 tools/verify-wiki.py` and `python3 tools/check-phase-gate.py`: `RESULT: PASS` each. `pnpm harness`, which runs `generate-key-ownership.mjs --check` | `Harness, formatting and wiki` |
| The writer split adds and takes nothing away | `pnpm typecheck`. `sdk-target-writer-guard.constant.spec.ts`; `generate-support-matrix.spec.ts`: "accepts a stub writer with no language profile, and lists no artefacts for it" | `Typecheck`; unit |
| The model and config seams only add | `pnpm typecheck`, and the golden specs of the three SDK targets. Goldens did change in this phase, each with a fix of its own, so **"every golden as before" is not shown** | `Typecheck`; unit |
| README bytes stay after the renderer moved | `readme-bytes.spec.ts`: "writes the same README bytes for every fixture", over hashes recorded with the move. Later commits only added slots and fixtures to them | unit |
| Snippets are right, and checked | `snippet-type-check.process.spec.ts`: "type-checks every … snippet of the fixture" and "fails a broken generated … snippet", for TypeScript, Python and Go | unit |
| `x-stainless-snippets` word for word; examples as `custom:` | `sdk-json.acceptance.spec.ts`: "keeps x-stainless-snippets text verbatim", "adds a custom:&lt;title&gt; snippet and snippet response per example" | unit |
| SDKJSON is the same each time, and the docs UI can address it | `sdk-json.service.spec.ts`: "writes the same bytes on two runs", "keys every snippet by a stainlessPath the docs UI parses", "lists every configured language and http in docs.languages" | unit |
| SDKJSON only when needed | `sdk-json-build.service.spec.ts`: "builds SDKJSON only when a selected writer needs it", "passes null to writers that do not need it" | unit |
| Docs search entries match the observed record | `docs-search.service.spec.ts`: "writes the E-9 record field for field for a two-language SDK" | unit |
| Drivers are keyed and staged | `conformance-runner.targets.spec.ts`: "builds typescript for a driver keyed mcp", "stages go beside a cli driver". `target-build.wiring.spec.ts`: "the … driver stays beside the SDK, and no customer gets a file of it" | unit |
| Two npm packages from one repository | `npm.registry-publisher.spec.ts`: "publishes . and the folder the MCP server is staged in", "keeps contents: read without a release asset", "publishes both paths and uploads the bundle" | unit |
| The guard bans the hosts | `check-no-hosted-stainless.spec.ts`, 10 tests. Generated SDKs are scanned in the e2e specs of M0, the README, Go's own tests, publishing, the CLI and the docs site: many fixtures, **not every one** | unit; `E2E rest`, `E2E go-checks` |
| The MCP skeleton works offline | `mcp-skeleton.e2e.spec.ts`, 10 tests: "writes no mcp file without mcp_server, and changes only what names the server", "lists execute and search_docs to the shared v2 client". M9 has since filled the skeleton | `E2E rest` |
| The CLI skeleton works offline | The skeleton's spec is gone. The real CLI took its place in `cli-conformance.e2e.spec.ts`: "the driver runs one await scenario through the built CLI, and go vet passes" | `E2E cli-conformance` |
| `pnpm check` is green on Windows | The Windows run has every step of `pnpm check` as a job. Each passed, but for the time limit above. `pnpm check` as one command was not run there | the Windows run |
| `pnpm check` grows by less than 10 % | **Not met:** about 45 %. See §2 | §2 |

## 2. How long `pnpm check` takes (task 730)

`pnpm check` runs its steps one after the other. CI runs the same commands on machines of its own, so this adds up the time of
each step over CI's jobs. Seeds, checkouts and installs are left out.

- **Before:** run 51919157649, the pull request of `main` into `develop`, which is `develop` of today but for pull request 57
  (one constant).
- **Mid-phase:** run 51979520200 on `499c9c1e8`, the integration branch on 2026-12-26.
- **Final:** the Linux run above.

| Step | Before | Mid-phase | Final |
|---|---|---|---|
| Harness, lint, types, build, toolchains | 4.1 min | 5.4 min | 5.1 min |
| `pnpm test` (unit) | 27.1 min | 44.7 min | 48.4 min |
| `pnpm test:e2e`: `rest` | 9.9 min | 24.2 min | 29.7 min |
| `python-go` | 45.5 min | 40.0 min | 31.4 min |
| `conformance` | 5.3 min | 6.6 min | 6.9 min |
| `release-tarball` | 8.3 min | 14.6 min | 18.4 min |
| `go-checks` | 6.0 min | 10.0 min | 9.2 min |
| `cli-conformance` | none | 7.1 min | 7.3 min |
| `typescript-target` | 5.1 min | 6.3 min | 4.3 min |
| **`pnpm check`** | **111 min** | **159 min (+43 %)** | **161 min (+45 %)** |

The same step differs a lot from run to run (`python-go`: 31 to more than 53 minutes), so read the numbers as rough. Unit time is the sum of three
machines, each of which loads the shared code again, so one machine probably needs less.

**`E2E python-go` has 90 minutes,** because one run of it came close to 60. `go-checks` has 90 as well, both through `timeoutMinutes`.

**What grew most** (measured mid-phase):
- **Unit specs, +18 to +25 minutes** (926 files to 1,153, 10,182 tests to 12,951). The longest new ones are
  `mcp.acceptance.spec.ts` (267 s) and `offline-run.process.spec.ts` (104 s), both of the stainlex CLI.
- **The `rest` shard, +14 to +15 minutes.** The generated MCP server's specs take 384 s, those of the docs site and the published
  spec 168 s, and `stainlex mcp` 112 s. The specs for the Worker and MCP conformance were merged after this run and add more.
- **CLI conformance, +6 to +7 minutes,** all of it new.

**Over 10 %, which is 11 minutes:** the unit step and the `rest` shard, each as a whole. No single spec is.

**The plan's rule** moves what adds more than 10 % from `pnpm check` to `check:matrix`. Nothing was moved. No one spec is over the
line, and which ones a developer can do without before a push is the maintainer's choice. **Recommendation:** leave
`cli-conformance` and the MCP conformance spec to CI, which runs both on every pull request.

## 3. CI's caches and shards (task 729)

| What the task asks | State | Held by |
|---|---|---|
| The SDK seed's key is made of `seedCacheKeyInputs`, `mcpServerDependencies` among them | Held | `seed-sdk-store.spec.ts`: "is exactly what the CI cache key hashes, and each input exists" |
| The Go seed's key follows its pins | Held: `setup-toolchains` asks `planGoSeed` for it | The key is the one the tool computes and records itself |
| The seeded Deno is pinned | Held: `computeDenoCacheKey` from `denoPins` (2.9.8) | The same |
| `setup-deno` is pinned to it | **Was missing:** the runtime matrix, which does not gate, took the newest Deno 2. Fixed | `mcp-deno-version.spec.ts`: "runs the CI runtime matrix on the pinned Deno" |
| The skeleton e2e is in a shard | Held: `mcp-skeleton` in `rest`; the CLI's in `cli-conformance` | `ci-e2e-shards.spec.ts` |
| Every e2e file is in exactly one shard | Held | `ci-e2e-shards.spec.ts`: "put every e2e spec file in exactly one shard" |

## 4. The review against the design

The self-review against appendix 1 was done by reading the code at `a69c45292`: of 77 items, 50 are built as designed, 26 differ by a
recorded ruling, task or commit, and one, `IMcpScenarioStep`, was removed on purpose by M9 task 762.

## 5. Not proven, or open

| What | Who closes it |
|---|---|
| Whether anything leaves `pnpm check` (§2) | The maintainer |

The maintainer confirmed [the names of the phase](phase-3-names-to-confirm-v1.md) on 2026-12-27.
