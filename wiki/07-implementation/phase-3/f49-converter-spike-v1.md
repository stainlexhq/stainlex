---
title: F49 converter spike and the pinned lock (v1)
version: 1
status: observed 2026-12-17 (task 1400)
milestone: F49
---

# F49 converter spike and the pinned lock

Task 1400 of the [F49 plan](f49-postman-plan-v1.md). It answers the question under
[design §2.5](f49-postman-design-v1.md) (D161, PC-19): does `npm ci --ignore-scripts` of a pinned `package.json` and
lock install `openapi-to-postmanv2@6.4.6` into a cache directory, offline after that, and convert deterministically
once seeded, as the scratch probe of [design §1.3](f49-postman-design-v1.md) found? **Yes on every count. PC-19 stays
(a); the fallback (b) is not triggered.** Node 24.22.2, npm 11.19.1, Windows 11, observed 2026-12-17.

## The lock

`packages/postman/converter/package.json` holds one dependency, `"openapi-to-postmanv2": "6.4.6"`. The lock was cut
once with `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` and is committed beside it as
`package-lock.json`.

| Check | Result |
|---|---|
| Lockfile version, packages | 3; 85 (the converter and 84 others), each a distinct name and version |
| `integrity` on every package | present on all 85; `openapi-to-postmanv2-6.4.6.tgz` is `sha512-6GjS/5nh+SErvNbZacauRHm4n9y38YNuxTMtEmRCb9O+YazsqulEZ15E2m4BcfIrbHzeYGQsYd7kiW1DW6j5TA==`, as design §2.5 records |
| `resolved` | all 85 under `https://registry.npmjs.org/` |
| `hasInstallScript` | none, so `--ignore-scripts` loses nothing |
| Release age (`minimumReleaseAge` 10080 minutes) | all 85 older than seven days as of 2026-12-17, from `time[version]` of each packument; the youngest is the converter itself, published 2026-12-02T11:06:14Z (15 days) |

## Install through a logging proxy

A 20-line proxy on `127.0.0.1:4873` forwarded to `registry.npmjs.org` and logged each request. Into an empty directory
with an empty npm cache:

```
NPM_CONFIG_REGISTRY=http://127.0.0.1:4873/ npm ci --ignore-scripts --no-audit --no-fund --omit=dev --cache <empty>
```

- **`NPM_CONFIG_REGISTRY` is honoured.** Every request went to the proxy, though the lock's `resolved` URLs name
  `registry.npmjs.org`: npm rewrites the host. A repeat with an empty cache made exactly 85 requests, all tarballs
  (`GET /<name>/-/<name>-<version>.tgz`), no packument and no other request. An unsilenced first run also made one
  `GET /npm` (npm's update check), which `--update-notifier=false` removes; `setup` passes it.
- **Cold time:** 11.9 s wall for `npm ci` with an empty cache, on a home connection. **On disk:** 49 MB, 5,102 files,
  85 packages in `node_modules` (stray copies included: the converter's tarball ships a `.claude/worktrees/` tree).
- **Offline load.** With the proxy stopped (`curl` to it refused), `createRequire(<dir>/package.json)` loaded
  `openapi-to-postmanv2` (version 6.4.6, `convertV2` a function) and the deep import
  `openapi-to-postmanv2/assets/json-schema-faker.js`; the probe below ran in that state.
- **Integrity is enforced.** Altering the last characters of the converter's `integrity` in the lock makes `npm ci`
  exit 1 with `EINTEGRITY ... integrity checksum failed when using sha512: wanted ...AAAA== but got ...j5TA==`, and
  no package is left in `node_modules`.

## Determinism probe, repeated

Each conversion in a fresh process, the faker's `random` option set to a mulberry32 generator seeded with a constant
through the deep import from the same `createRequire`, every UUID replaced by `<ID>`, two processes byte-compared.
Fixtures, as design §1.3: `test/fixtures/openapi/petstore-swagger2/openapi3.yaml`,
`test/fixtures/monitor/cards/openapi.yml`, `packages/conformance/fixtures/{pagination,auth}/openapi.yml`.
Options: `folderStrategy: Paths`, `includeAuthInfoInExample: false`, `schemaFaker: true`, `parametersResolution` as
shown. Cells are the count of differing lines between the two runs.

| Fixture | Schema, seeded | Schema, unseeded | Example, seeded | Example, unseeded |
|---|---|---|---|---|
| petstore | **0** | 28 | 12 | 92 |
| cards | **0** | 0 | **0** | 8 |
| pagination | **0** | 0 | **0** | 26 |
| auth | **0** | 0 | **0** | 0 |

- Seeded `Schema` is byte-identical on all four, which is design §1.3 item 3 confirmed. The seed matters on petstore
  alone under `Schema` (an enum is picked at random); the other three have no random choice.
- Seeded `Example` is identical on three of four. The petstore difference is the clock: `shipDate` differs by
  milliseconds (`...19:52:59.187Z` against `...19:52:59.665Z`), design §1.3 item 4. PC-6 (a) `Schema` avoids it.
- IDs are random on every run, as design §1.3 item 1; the `<ID>` replacement stands in for the stable-ID step (§3.5).
- **Conversion time**, petstore (the largest fixture, 17,958 bytes, 99,879 bytes of collection JSON), seeded `Schema`,
  in-process after the first require: 40, 44 and 47 ms.

## Result

1. PC-19 (a) holds: `npm ci --ignore-scripts` of the committed lock installs the pinned closure, honours
   `NPM_CONFIG_REGISTRY`, and refuses an altered integrity.
2. The install is one-off (about 12 s cold, 49 MB); the load and the conversion need no network.
3. A seeded faker with `Schema` makes the converter's output byte-stable once IDs are normalised.

4. The lock's deprecated entries (for example `uuid` 8.3.2, flagged by npm as no longer supported) are accepted as the
   converter pins them; the lock is not edited to replace them.

The logging proxy and the probe scripts that produced these numbers were throwaway and were not kept; the commands above
describe what they did, but nothing in the repo reproduces the measurements.
