---
title: Reference SDKs (v5) — Go SDKs with both inputs public
sources:
  - https://github.com/imagekit-developer/imagekit-go
  - https://github.com/imagekit-developer/sdk-generation
  - https://github.com/browserbase/stagehand-go
  - https://github.com/browserbase/stagehand
  - https://github.com/ogx-ai/ogx-client-go
  - https://github.com/ogx-ai/ogx
  - https://github.com/OneBusAway/go-sdk
  - https://github.com/OneBusAway/sdk-config
  - https://github.com/stainlu/stainful
  - https://github.com/guardian-intelligence/verself
  - https://github.com/kernel/hypeman-go
  - https://github.com/kernel/hypeman
retrieved: 2027-01-02
---

# Reference SDKs (v5) — Go SDKs with both inputs public

This page holds the fresh search for Go that the owner asked for with [D275](../06-decisions/decision-log-phase-2-close.md): which public Go SDKs made by
Stainless have an OpenAPI file **and** a `stainless.yml` that are both public and match a release by hash. [v2](reference-sdks-v2.md) §1 knew one,
hypeman-go (ON-12). **There are five.** v2, [v3](reference-sdks-v3.md) and [v4](reference-sdks-v4.md) are unchanged; where v2's count for Go
disagrees, this page holds.

**Sources.** Read-only reads (D97) on 2027-01-02: GitHub code search, the REST and GraphQL API, and `raw.githubusercontent.com` at commit SHAs. Of the SDK
repositories only the metadata, the tags and `.stats.yml` were read, and no SDK source. Configs and specs were downloaded only to compute their
MD5, and nothing was executed. **Verified** means, as in v2, that the MD5 computed here from the bytes equals the `config_hash` or `openapi_spec_hash`
of the SDK's `.stats.yml`.

## 1. The result

"Releases" counts the SDK's tags whose `.stats.yml` matches a public config **and** a public spec. The pair shown is the newest such tag.

| SDK | Releases | Newest verified release | Config (MD5) | Spec (MD5) | Licences: SDK, config |
|---|---|---|---|---|---|
| **hypeman-go** | 30 | v0.22.0 `b7db5eef` | `kernel/hypeman@ebac6953` `stainless.yaml` (`6c3d12df...`) | `kernel/hypeman@3d55a71b` `openapi.yaml` (`dcaf246a...`) | Apache-2.0; as in v2. The fixture is v0.21.0 |
| **stagehand-go** | 19 | v3.21.1 `79985578`, 8 endpoints | `browserbase/stagehand@76403819` `stainless.yml` (`1fb12ae9...`) | `browserbase/stagehand@49575d62` `packages/server-v3/openapi.v3.yaml` (`37748bb6...`) | MIT; MIT |
| **imagekit-go** | 6 | v2.5.0 `abdeb073`, 48 endpoints | `imagekit-developer/sdk-generation@b9b474cc` `stainless-config/main.yaml` (`94f48fd1...`) | `imagekit-developer/sdk-generation@0d86115b` `openapi/v1.0.0.yaml` (`7c103e2d...`) | Apache-2.0; **none declared** |
| **ogx-client-go** | 1 | v0.4.0-alpha.1 `09986d12`, 96 endpoints | `ogx-ai/ogx@63137f9a` `client-sdks/stainless/config.yml` (`e8a35d9d...`) | `ogx-ai/ogx@eb545034` `docs/static/stainless-llama-stack-spec.yaml` (`fc699524...`) | MIT; MIT |
| **OneBusAway go-sdk** | 13 | v1.15.0 `932729b3`, 30 endpoints | **A copy in other people's repositories:** `stainlu/stainful@c2e5b714` and `guardian-intelligence/verself@9e17e91b`, both `examples/onebusaway/stainless.yml` in their trees (`c28ddf5b...`) | `OneBusAway/sdk-config@87fa8d3d` `openapi.yml` (`8df6b187...`) | Apache-2.0; MIT for both copies |

- **OneBusAway's config** was never published by OneBusAway itself: its own `sdk-config` begins later and matches nothing, as v2 §3 found. Two unrelated
  repositories hold the same bytes, and their MD5 is the SDK's `config_hash`, so the pair is proved by the hash and not by who published it. The fixture
  `onebusaway-go-1.16.0` is a later release without hashes, so it stays tier C.
- **imagekit's config** may be used only as a fetch-only pin, as honcho's and lumaai's are (v2 §8), because its repository declares no licence.
- **Nothing was added as a fixture.** Whether stainlex builds these four, and how they do on check 1, is **not measured**.

## 2. What was searched

| Step | Found |
|---|---|
| Go SDKs: code search for `.stats.yml` with a `config_hash`, and for the names of files with Stainless's generated-file line (`client.go`, `option.go`, `field.go`, `aliases.go`, `version.go`, `requestconfig.go`), and `api.md` with Go links | 1,005 repositories, 208 with a `go.mod`, 189 of these with a `.stats.yml` |
| Of these, the SDKs: without CLIs, Terraform providers and copies of openai-go, and with 5 added by name | 143 repositories |
| Every commit that touched their `.stats.yml` | 12,380 commits; 118 repositories carry hashes, 3,831 different `config_hash` values |
| Configs: code search for `stainless.yml`, `stainless.yaml`, `openapi.stainless.yml`, `.stainless/`, `workspace.json` with `stainless_config`, the config schema's address, `production_repo` with `client_settings`, and the upload action | 106 repositories with a readable config, 895 revisions, each hashed |
| Configs again, by looking for 17 usual paths in the public repositories of the SDKs' owners | Stopped at 74 of 164 owners by GitHub's rate limit: 4,245 repositories, and no config that the code search had missed |
| Specs of every match, over the whole history of the file | the table in §1 |

## 3. Matched in part, and rejected

| Candidate | Finding |
|---|---|
| opencode-sdk-go, and two copies of it (`ABOV3AI/abov3-sdk-go`, `enophics/claw-sdk-go`) | The config matches `anomalyco/opencode`; the spec was never committed in that period (v2 §3) |
| knock-go | The config matches `knocklabs/docs@7f0146cf`; no revision of the spec does (v2 §3) |
| chamelaion-go, openmrp-go, knock-mgmt-go | Hashes and a public config exist, but no revision of it matches |
| terminal-sdk-go | The only config found, in `fwang/terminal`, matches nothing (v2 §3) |
| The SDKs of the configs of `JGalbss/meter` and `phosra-spec/pcss` | The config names a Go repository that is not public |
| The other 100 or so SDKs with hashes | No public config found |

## 4. The same inputs make TypeScript and Python SDKs

A config serves every language, so the tags of the siblings were read too. Releases with both hashes verified:

| Inputs of | TypeScript | Python |
|---|---|---|
| imagekit | imagekit-nodejs: 9, newest v7.6.0 `69c37ad9` | imagekit-python: 7, newest v5.5.0 `26db0c7e` |
| stagehand | no Stainless SDK found under two likely names | stagehand-python: 18, newest v3.23.1 `365534e4` |
| ogx | ogx-client-typescript: 27, newest v1.1.0-alpha.8 `93a9bf2a` | ogx-client-python: 34, newest v1.1.0-alpha.3 `e932a74d` |
| OneBusAway | js-sdk: 13, newest v1.20.0 `f3ca3f47` | not read |

So TypeScript, which has two of the three SDKs that success metric M4 asks for, need not wait for grid: three more can be measured.

## 5. What is still UNCONFIRMED

- Code search reads default branches and not every file, so a config with another name, on another branch or in an unindexed repository would not appear.
- Whether a tag's tree is the unedited output of the generator. It is the SDK as released, with any custom code, as for every fixture.
- **The second look for configs covers fewer than half of the owners** (§2), so a sixth SDK is possible.
- `cloudflare/cloudflare-go` was left out: its history was not read.
