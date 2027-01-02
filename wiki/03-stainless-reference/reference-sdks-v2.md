---
title: Phase 2 reference SDKs (v2)
sources:
  - https://github.com/isaacus-dev/isaacus-typescript
  - https://github.com/isaacus-dev/openapi
  - https://github.com/kernel/hypeman-ts
  - https://github.com/kernel/hypeman
  - https://github.com/kernel/hypeman-go
  - https://github.com/lightsparkdev/grid-js-sdk
  - https://github.com/lightsparkdev/grid-api
  - https://github.com/knocklabs/knock-node
  - https://github.com/knocklabs/docs
  - https://github.com/OneBusAway/sdk-config
  - https://github.com/OneBusAway/go-sdk
  - https://github.com/OneBusAway/python-sdk
  - https://github.com/plastic-labs/honcho-python-core
  - https://github.com/plastic-labs/honcho-stainless-config
  - https://github.com/lumalabs/lumaai-python
  - https://github.com/lumalabs/lumaai-api
  - https://github.com/anomalyco/opencode-sdk-go
retrieved: 2026-11-10
---

# Phase 2 reference SDKs (v2)

This page carries every row of [v1](reference-sdks-v1.md) and adds what M7 task 600 found: the TypeScript pins, the
public-branch check for every adoption fixture, the real `kernel/hypeman` revisions after `ebac6953`, one stlc
snapshot, the rejections, and the qualifying count per language. v1 is superseded by this page and its text is
unchanged. Where v1 and v2 disagree, v2 holds.

**Sources.** Pinned, read-only reads (decision D97) on 2026-11-10: the GitHub REST API, `raw.githubusercontent.com`
at pinned SHAs, and GitHub code search to find public configs. Nothing downloaded was executed. A hash is called
**verified** only where this task computed it from the bytes and compared it with the SDK's `.stats.yml`. Anything
not observed is **UNCONFIRMED**.

## 1. Qualifying fixtures per language

A fixture **qualifies** when both hashes hold: the MD5 of the config equals `.stats.yml` `config_hash`, and the spec
hash is verified (the MD5 of the source spec equals `openapi_spec_hash`; the fetcher also pins its SHA-256). That is
tier A. The two Anthropic rows are tier B (derived config) and are counted for check 1 only.

| Language | Qualifying fixtures (tier A) | Count | Tier B, not counted |
|---|---|---|---|
| TypeScript | isaacus-typescript `3c85fd30`, hypeman-ts `22f83f9d`, grid-js-sdk `f876a478` | **3** | anthropic-sdk-typescript 0.85.0 |
| Python | isaacus-python `12b6674c` | **1 (shortfall of 2)** | anthropic-sdk-python v0.90.0 |
| Go | hypeman-go v0.21.0 | **1 (shortfall of 2)** | anthropic-sdk-go v1.31.0 |

**Shortfall (controller ruling ON-12).** After the search in sections 3 and 6, Python and Go each stay at 1. The
candidates rejected, and why, are in section 6. Two Python SDKs would qualify on both hashes
(honcho-python-core and lumaai-python) but their config repositories declare no licence, and a config is committed
only under a redistributable licence ([M1a plan](../07-implementation/phase-1/m1a-config-plan-v1.md)). They would
bring Python to 3 if the controller approves a fetch-only config pin (nothing committed). No Go SDK reaches both
hashes besides hypeman-go.

## 2. The fixture table

v1 rows first (v1 text is the source for them; v2 adds the tier and branch columns), then the new rows.

| Fixture | Language, surface | Pin | Tier | Branches public at the pin | Role |
|---|---|---|---|---|---|
| anthropic-sdk-typescript | TS | 0.85.0 (`43686025`) | B | not checked: parity fixture, not adoption | Parity (M4) |
| anthropic-sdk-python | Python, uv | v0.90.0 `40155dac9afd9a8ae5d2bb70e1269a2c2671026e` | B | not checked: parity fixture | Parity |
| isaacus-python | Python, Rye | `12b6674c5e050a83614c4f50fd0a6f848747aa94` | A | yes (§4) | Adoption |
| OneBusAway python-sdk | Python, Rye | v1.31.0 `b90fe1f15304f94c8af9ef80c489d118039b48c4` | C | no, layout constructed (§4) | Adoption |
| openai-python | Python | v2.54.0 `03b3ec474241fe3a73c4818dc6b886da28faaf91` | surface only | not checked | Surface only |
| anthropic-sdk-go | Go v2 | v1.31.0 `80df704eaf3b37a240e52bd22a46096637c6e2d7` | B | not checked: parity fixture | Parity |
| hypeman-go | Go v2 | v0.21.0 `8dd4897f39b16acbdbbfe1d72bfcd15a467719c8` | A | yes (§4) | Adoption, real `lib/` |
| OneBusAway go-sdk | Go v1 | v1.16.0 `f279718bf2808d8b49ca2d25869fc4aa97094c5a` | C | no, layout constructed (§4) | Adoption |
| knock-go | Go v1 | v1.5.0 `4b86a0d68f0ac65c1b1ccca2cca5b4893ee572ac` | D (spec not reproduced) | yes (§4) | Surface reference |
| **isaacus-typescript** | TS | `3c85fd30eb6909ad0a123dbf2276191e25c9cdaf` (2026-02-05) | **A** | yes (§4) | Adoption |
| **hypeman-ts** | TS | `22f83f9dc277e42fbe309c3672d4c621ec8bc069` (2026-04-08) | **A** | yes (§4) | Adoption |
| **grid-js-sdk** | TS | `f876a47852a0fdfba0aee529c19a928edc37f01f` (2026-02-05) | **A** | yes (§4) | Adoption |

v1 §5 (appended by M6 task 531) adds four second-tag pins (`anthropic-sdk-typescript-0.32.1`, `anthropic-sdk-python-0.40.0`,
`anthropic-sdk-go-0.2.0-alpha.5`, `openai-python-1.65.0`). They serve the surface-diff tests only, carry no spec or config
pairing, and are not counted in section 1.

New fixtures sit at `test/reference/isaacus-typescript-3c85fd30/`, `hypeman-ts-22f83f9d/` and
`grid-js-sdk-f876a478/`, each with a `reference.json` the fetcher verifies. All three SDKs are Apache-2.0 or MIT
licensed repositories whose configs and specs are also under MIT or Apache-2.0.

### The new pins and the hashes they carry

Each row compares bytes computed here with the SDK commit's `.stats.yml` (`configured_endpoints` in brackets).

| SDK commit | `config_hash` (MD5 of config) | Config source | `openapi_spec_hash` (MD5 of spec) | Spec source |
|---|---|---|---|---|
| isaacus-typescript `3c85fd30` [5] | `9040e7359f066240ad536041fb2c5185` | `isaacus-dev/openapi@4d7631bd`, byte-identical to the pinned `isaacus-dev-openapi` fixture; nothing added | `8343f878342e9d128695b85fecb93dc5` | `isaacus-dev/openapi@7055efce` `openapi.yaml`, SHA-256 `a9cacf65...` (the same spec as isaacus-python `12b6674c`) |
| hypeman-ts `22f83f9d` [52] | `d81afc6f4fabf65fc9291db9ddd79f87` | `kernel/hypeman@9f6b1712` `stainless.yaml`: new fixture `kernel-hypeman-9f6b1712` | `647ddb91aa6aca7034f2015071c30ce6` | `kernel/hypeman@9f6b1712` `openapi.yaml`, SHA-256 `52bc64e8...` (same commit as the config) |
| grid-js-sdk `f876a478` [43] | `c90ff9ebd07b8929e3dd398202a41333` | `lightsparkdev/grid-api@30fbd622` `.stainless/stainless.yml`: new fixture `lightsparkdev-grid-api-30fbd622` | `7a612504fbf15851804e7d1395a59cde` | `lightsparkdev/grid-api@30fbd622` `mintlify/openapi.yaml` (the `workspace.json` of the grid-api commit `e8dea1c4` names `../mintlify/openapi.yaml`), SHA-256 `9e0fa174...` (same commit as the config) |

Facts found on the way:

- **The URL hash of a hypeman spec is not usable** (v1 §3), so hypeman-ts rests on the MD5.
- **hypeman-ts has 36 more `.stats.yml` commits whose config and spec hashes both match a `kernel/hypeman`
  revision.** Their committer dates are mostly 2026-03-28 (a history rewrite), so the SDK date does not order them.
  After 2026-04-17 the file is hash-free, so the pin cannot be advanced to the `ebac6953` config era.
- **grid-js-sdk spec lives in `mintlify/openapi.yaml`**, not the repository root `openapi.yaml`; the root file
  matches no hash.
- **Two config fixtures were added, not four.** The isaacus config is byte-identical to the existing fixture, and
  the `ebac6953` and `7f0146cf` configs were already pinned by M4.

## 3. Evidence that rejects or limits a candidate

Task step 1 (TypeScript) and step 2 (Python and Go). "Matches" means the MD5 of some revision of the config's own
path equals the `config_hash` of an SDK commit.

| Candidate | Finding | Result |
|---|---|---|
| knock-node (TS) | `config_hash 2ae8965d...` matches the pinned `knocklabs-docs-7f0146cf` on all 37 inspected commits. The six spec hashes of v1.1 to v1.5 (`3740dc4d`, `ff864d7f`, `e0f6dd3a`, `e0fe11d0`, `f4c27128`, `1406cf9a`) appear in none of the 93 revisions of `data/specs/api/openapi.yml` | Tier D. Spec not reproducible, so it does not qualify. Same cause as knock-go |
| inbound-typescript-sdk (TS) | Its four `config_hash` values match none of the 8 revisions of `inboundemail/inbound` `stainless.yml` (the earliest is 2025-12-09; the SDK hashes start 2025-12-04 and one is 2026-01-10) | Rejected: no config revision matches |
| tambo typescript-sdk (TS) | Four `config_hash` values; the config path `stainless/openapi.stainless.yml` has one revision (`612a19eb`) that matches none | Rejected: no config revision matches |
| lightswitch (TS) | `.stats.yml` carries only `configured_endpoints` (7, Feb 2025), no hashes | Rejected: nothing to verify |
| inbound-python, inbound-golang-sdk | Hand-written: no `.stats.yml` anywhere in their history, and `inbound-python` is a TypeScript package | Rejected: not Stainless output |
| Hexlet (three configs) | The organisation has Ruby SDKs only (`amocrm-ruby`, `docker-ruby`, `yoomoney-ruby`), no Python, Go or TS | Rejected: no SDK in a phase 2 language |
| tambo (Python, Go) | No Python or Go SDK repository found in the organisation | Rejected |
| OneBusAway python-sdk, go-sdk | 19 pre-migration commits each carry hashes (`c28ddf5b...`, `ff7ff57d...`), but `OneBusAway/sdk-config` begins 2026-08-11 with two config revisions (`86da42c8`, `c42d3d0a`), none of which match | Stay tier C |
| kernel/hypeman-python, hypeman-ts after 2026-04-17 | No hash keys (v1 §2 for Python) | Rejected |
| scale-agentex-python | `config_hash 593e89b2...` at its last hashed commit matches neither of the 2 revisions of the config path | Rejected |
| sdk-python-apollo | Four hashed commits; the three config revisions match none | Rejected, as v1 (negative adoption test only) |
| open-mrp openmrp-go | Spec not public (v1 §4) | Rejected: spec unverified |
| opencode-sdk-go (MIT) | `config_hash 026ef000...` equals `anomalyco/opencode` `packages/sdk/stainless/stainless.yml@f993541e` for 13 commits. The spec is produced by running the server (`generate.ts`) and was not committed in that period (first spec commit 2025-12) | Config verified, spec not: does not qualify |
| honcho-python-core (Python, Apache-2.0), `9be4f056dd866fde6102220904de433b65211370` | Both hashes verified, config and spec at one `plastic-labs/honcho-stainless-config` commit `d0fe5dad` (`config_hash 33cde6f3...`, `openapi_spec_hash 905416e1...`) | Would qualify; **config repository declares no licence**, so no config fixture is committed |
| lumaai-python (Python, Apache-2.0), `6360134afa6bd6b2255006eada63cec14a31c83f` | Both hashes verified: config `lumalabs/lumaai-api@5b1e6b17` (`8017bd14...`), spec `@5834633b` (`0d7c51a7...`); a second hashed commit `575ffcfc` also pairs | Would qualify; **config repository declares no licence** |
| chamelaion-go, terminal-sdk-go, terminal-sdk-python | `chamelaion-go`: 12 distinct `config_hash` values, config history begins 2026-10, none match. `terminal-sdk-go` and `terminal-sdk-python`: the only config is `fwang/terminal` (one revision from 2024, no licence) | Rejected |

## 4. Are the `generated` and `next` branches public at the pin?

For each adoption fixture: whether both branches exist, how many commits each has within three days of the pin, and
whether a commit on `next` or `generated` has the pin's tree. The branch lineages are separate: `generated` shares
no recent history with `main`, so only tree equality and date proximity are evidence.

| Fixture | `generated` | `next` | Result |
|---|---|---|---|
| isaacus-python `12b6674c` | 46 commits within 3 days; no commit with the pin's tree | pin is itself a `next` commit | **Public pair** |
| isaacus-typescript `3c85fd30` | 49; none with the pin's tree | pin is a `next` commit | **Public pair** |
| hypeman-go `8dd4897f` | 3; none | pin is a `next` commit | **Public pair** |
| hypeman-ts `22f83f9d` | 3; none | pin is a `next` commit | **Public pair** |
| grid-js-sdk `f876a478` | 21; `ee95a3d3` has the pin's tree (one second before) | pin is a `next` commit | **Public pair**, and a generated commit equals the pin tree |
| knock-go `4b86a0d6` | 5 within 3 days; no common ancestor with the pin | pin is a `next` commit | Public pair, but `generated` is unrelated history |
| OneBusAway python-sdk `b90fe1f1` | branch exists, 0 commits within 3 days | exists, 0 within 3 days | **Not public at the pin**: layout constructed (ON-13 item 3) |
| OneBusAway go-sdk `f279718b` | exists, 0 within 3 days | 9 within 3 days; none with the pin's tree; pin is 3 commits ahead of `next` | **Not public at the pin**: layout constructed |
| lumaai-python `6360134a` (added 2026-12-06) | public, head `0fbb20a3` | public, head `23f1a89b` | **Public pair**; whether the pin lies on either branch is UNCONFIRMED: layout constructed (ON-13 item 3) |

The Anthropic parity fixtures were not checked: they are not adoption fixtures.

*Note (2026-12-06, task py-adopt fix round 1).* The lumaai row comes from one read-only `git ls-remote` of
`lumalabs/lumaai-python`, approved by the user and run by the controller (retrieved 2026-12-06T01:52:36Z). It lists the
branches `generated` (`0fbb20a3`), `next` (`23f1a89b`), `main` (`a58d384e`, also tag `v1.21.0`) and
`release-please--branches--main--changes--next` (`937bd8eb`), and the tag `v1.18.2` at `899e6f9c`. The pin `6360134a`
is no branch head. Whether it is an ancestor of `next` or `generated`, and how it relates to `v1.18.2`, was not checked,
because that needs a fetch, which was not approved. Unlike the rows above, no commit counts within three days were read.

## 5. The real `kernel/hypeman` revisions after `ebac6953`

`test/reference/hypeman-go/regenerations.json` lists **22 revisions**, oldest first (task 641 replays the first ten as
real). It is every `kernel/hypeman` commit after `ebac6953` (2026-07-28T19:43:32Z) that changed `stainless.yaml` or
`openapi.yaml`, with the MD5 and SHA-256 of both files at that commit (`IReferenceRegeneration`). The first ten:

| # | Commit | Committed | Config | Spec |
|---|---|---|---|---|
| 1 | `3d55a71b` | 2026-07-29 | same as `ebac6953` | changed |
| 2 | `af39e062` | 2026-08-05 | changed | changed |
| 3 | `c0236222` | 2026-08-05 | same | changed |
| 4 | `5668edbc` | 2026-08-05 | changed | changed |
| 5 | `07d2c6aa` | 2026-08-06 | changed | same |
| 6 | `6f580018` | 2026-08-10 | same | changed |
| 7 | `b7c500bc` | 2026-08-10 | same | changed |
| 8 | `784e4129` | 2026-08-11 | changed | changed |
| 9 | `a93bcbca` | 2026-08-13 | same | changed |
| 10 | `de955268` | 2026-08-17 | changed | same |

Revisions 11 to 22 run to 2026-10-21. The last config change is `f39c2325` (2026-09-01, MD5 `659c3687...`, the
config already pinned as `kernel-hypeman`). The listed revisions carry no SDK-side hash check: hypeman-go's
`.stats.yml` after v0.21.0 was not read, so a regeneration is real input, not a proven SDK match.

## 6. The stlc snapshot

OneBusAway/sdk-config keeps `stainless/custom-code/<lang>/<timestamp>-custom-code.json` for `go`, `java`, `kotlin`,
`node`, `python` and `ruby`: one 196-byte file per language, whose name never changes.

- **What it holds** is four keys and no code: `base` (a commit SHA), `integrated` (a commit SHA), `filename` (its own
  name) and `branch` (`main`). The go file at `5ff50227` (2026-08-24) is `base f12ab52b...`,
  `integrated f279718b...`, and `integrated` equals the pinned OneBusAway go-sdk commit. At `c1c9930b`
  (2026-08-23 07:13, two minutes after the SDK's `aef4cc0d`) `integrated` was `aef4cc0d`, the go-sdk's own commit.
  `integrated` therefore tracks the public `main` tip, and every seal commit moves it.
- **`base` is not in the public SDK repository.** `f12ab52b`, `1de9d97a`, `766075b5` and similar resolve to no commit
  in `OneBusAway/go-sdk`, so they name a private commit (the upstream generated build).
- **What it settles:** it ties an SDK commit to a config revision by SHA rather than by date, which tightens the
  OneBusAway pairing (the config at `c42d3d0a` was current at both seals). It does not carry hashes, so the pairing
  stays tier C, and it does not say where the custom-code delta itself is stored.
- **Owner.** The snapshot does not settle the meaning of the custom-code tracking for the 1021 M3 rows: the delta is
  not in the file and `base` is private. The owner stays **phase 3, re-check on new evidence**.

## 7. What is still UNCONFIRMED

- v1 §4 stands, except that the knock spec is now also unreproduced for knock-node (six hashes against 93 docs
  revisions) and the isaacus, hypeman and grid specs are verified on the TypeScript side.
- Whether the hypeman-go commits after v0.21.0 record hashes: not read.
- Whether honcho-stainless-config and lumaai-api carry an unstated licence beyond the missing `LICENSE` file: the
  GitHub licence API returns nothing for either.
- Python and Go candidates beyond the public configs GitHub code search returned (about 90 repositories): a private
  or differently named config would not appear.

## 8. Append 2026-11-10: fetch-only config pins (task 600b, ON-26)

Python now has **3 tier-A fixtures** (isaacus-python, honcho-python-core, lumaai-python). Go stays at **1** (the ON-12
shortfall stands); TypeScript stays at 3.

**The mechanism.** `reference.json` may carry a `config` record (`IReferenceConfigPin`): the raw URL at a config-repo
commit, that commit, the SHA-256, the MD5 (the SDK's `config_hash`) and a cache file name. `pnpm reference:fetch`
downloads it through the same `fetchPinnedFile` as the spec, refuses a SHA-256 or MD5 mismatch, and writes only into
the git-ignored `test/reference/.cache/`. The two fixtures commit no config or spec byte, only the record and the SDK
file hashes. This is how a licence-undeclared config serves as a reference without being redistributed.

| Fixture | SDK commit | Config repository pin | Config MD5 = `config_hash` | Spec MD5 = `openapi_spec_hash` | SDK licence |
|---|---|---|---|---|---|
| `honcho-python-core-9be4f056` | `9be4f056dd866fde6102220904de433b65211370` | `plastic-labs/honcho-stainless-config@d0fe5dad` | `33cde6f3...` | `905416e1...` | Apache-2.0 |
| `lumaai-python-6360134a` | `6360134afa6bd6b2255006eada63cec14a31c83f` | `lumalabs/lumaai-api@5834633b` | `8017bd14...` | `0d7c51a7...` | Apache-2.0 |

Both hashes were computed here from the fetched bytes and equal the values in the cached SDK `.stats.yml`. The honcho
spec's SHA-256 also equals the hash in the `openapi_spec_url` file name. The `storage.googleapis.com` spec URLs in the
`.stats.yml` files now answer 404, so the specs are pinned at the config-repository commit instead. For lumaai the
config bytes are identical at `5b1e6b17` (task 600's pairing) and `5834633b`; the pin uses `5834633b`, where config and
spec are at one commit. The SDK repositories are Apache-2.0 (GitHub licence API), which permits pinning their files
(hashes of them) and reading them as data; the config repositories stay licence-undeclared, which is why their bytes
are fetch-only. The unconfirmed item in §7 about an unstated licence is unchanged.

## 9. Append 2026-12-06: lumaai-python as an adoption fixture (M7, task py-adopt)

**The inputs are the pinned SDK commit's.** All read from the pinned caches, no network beyond `pnpm reference:fetch`:

| Evidence | Value | Equals |
|---|---|---|
| MD5 of the pinned spec `lumaai-api@5834633b` `openapi.yaml` | `0d7c51a7879bd64af744873592265d4b` | `openapi_spec_hash` in `.stats.yml@6360134a` |
| MD5 of the pinned config `lumaai-api@5834633b` `openapi.stainless.yml` | `8017bd140eecc6eedb1d788d7b0edb3b` | `config_hash` in `.stats.yml@6360134a` |
| SHA-256 of the pinned spec | `d1f79351570e22aabbc239b2ae4a855aef2695fdeae5c07275219399d28e446f` | the hash in `.stats.yml@6360134a`'s `openapi_spec_url` file name |
| stainlex's own build of the two (`StatsFileService`) | `.stats.yml` with `configured_endpoints: 13`, the same two hashes | `.stats.yml@6360134a` line for line |
| `stainlex adopt` of the pinned tree with the pinned config's own bytes, rungs 1 to 3 | rung 2 `pinned` (both MD5s equal, and the `openapi_spec_url` SHA-256 matches), rung 3 `passed` (13 endpoints) | — |

The matrix row is set `adopt: true`, on the hash pairing above and the public pair of §4 (the lumaai row, filled by
fix round 1). Whether the pin lies on `generated` or `next` is UNCONFIRMED, so the adoption layout is constructed
(ON-13 item 3).

**Release files re-pinned at the same commit.** `reference.json` now includes `.release-please-manifest.json` (root
package `1.18.2`), `release-please-config.json` (`release-type: python`, `extra-files: ["src/lumaai/_version.py"]`)
and `CHANGELOG.md` (newest entry `1.18.2 (2025-12-19)`). The re-pin listed the commit's tree afresh: the 90 earlier
SHA-256s did not move, and 3 files were added (93 in all).

## 10. Append 2027-01-02: Go has five, not one

A new search found four more Go SDKs whose config and spec are both verified by hash, so the shortfall for Go in §1 and §8 no longer holds: see
[reference SDKs v5](reference-sdks-v5.md).
