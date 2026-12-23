---
title: F49 Postman collection names to confirm (v1)
version: 1
status: confirmed 2026-12-17 and 2026-12-18 (D162); applied 2026-12-18
milestone: F49
---

# F49 Postman collection names to confirm (v1)

Every new public name the [F49 design](f49-postman-design-v1.md) proposes for **stainlex**, the open-source SDK
generator with the full functionality of Stainless and native `stainless.yml` migration, with alternatives and a
recommendation, for the maintainer to rule on before tasks 1404, 1408 and 1410 start. Naming is suggest-and-confirm. The rules are in [naming conventions](../conventions/naming-conventions-v1.md). Public names
break scripts, CI jobs and docs links once released, so all are listed; internal class and file names follow the
M16 ruling of 2026-12-14 and are listed only where a file name is a convention (§5). Postman's own names
(`X-API-Key`, `.postman_collection.json`, `Pull changes`) are not new and are not listed.

**Confirmed by the maintainer on 2026-12-17 (D162).** Every name below is kept as recommended. The maintainer approved
explicitly: the commands `stainlex postman generate` and `push`; the flags `--out` (default `postman/`),
`--collection <uid>`, `--dry-run`, `--prune`, `--create` and `--workspace <id>`; `POSTMAN_API_KEY`; and the two file
names. Each row's last cell says **Confirmed**. Rows marked **New (2026-12-17)** come from the rulings D159–D161; the
maintainer confirmed them, with the three names added by the build, on 2026-12-17 and 2026-12-18 (see the rows' last
cell). **Applied 2026-12-18** means the name was found in the code.

## 1. Commands and flags

| Name | Where | Alternatives | Recommendation |
|---|---|---|---|
| `stainlex postman` | the group | `stainlex collection`; `stainlex export postman` | **Confirmed.** Keep: names the tool the user has in mind; a later Insomnia or Bruno output would be its own group. Applied 2026-12-18. |
| `postman generate` | writes the files | `postman build`; `postman write` | **Confirmed.** Keep: `monitor generate` already writes files from the spec. Applied 2026-12-18. |
| `postman push` | updates the remote collection | `postman sync`; `postman publish`; `postman upload` | **Confirmed.** Keep: it sends local to remote and nothing comes back; `sync` suggests two ways, `publish` suggests a public listing. Applied 2026-12-18. |
| `--out <dir>` | `generate` | `--dir`; `--output` | **Confirmed.** Keep: `monitor import` uses `--out`. Applied 2026-12-18. |
| `--collection <uid>` | `push` | `--collection-uid`; `--uid` | **Confirmed.** Keep: shorter; the help says "UID". Applied 2026-12-18. |
| `--api-key-env <NAME>` | `push` | `--token-env` (the Runscope import's); `--key-env` | **Confirmed.** Keep: Postman calls it an API key; the `-env` suffix matches `--token-env`. Applied 2026-12-18. |
| `--api-url <url>` | `push` | `--base-url`; `--region us\|eu` | **Confirmed.** Keep: the Runscope import's flag; `--region` hides the URL a proxy or a future host needs. Applied 2026-12-18. |
| `--prune` | `push` | `--remove-orphans`; `--delete-unknown` | **Confirmed.** Keep: short and familiar from git; the help names Postman's "Remove orphan requests". Applied 2026-12-18. |
| `--dry-run` | `generate`, `push` | — | **Confirmed.** Keep: the repo's existing flag. Applied 2026-12-18. |
| `--create` | `push` | `--create-missing`; `--init` | **Confirmed** (D159). Applied 2026-12-18. |
| `--workspace <id>` | `push --create` | `--workspace-id` | **Confirmed** (D159). Applied 2026-12-18. |
| `stainlex postman setup` | installs the converter | `postman install`; automatic only | **New (2026-12-17).** `setup`: `monitor setup` does the same for Deno (PC-18). Applied 2026-12-18. |

## 2. Environment variables

| Name | Read by | Alternatives | Recommendation |
|---|---|---|---|
| `POSTMAN_API_KEY` | `push` (default of `--api-key-env`) | `STAINLEX_POSTMAN_API_KEY` | **Confirmed.** Keep: Postman's own CLI reads it, so one secret serves both; the `RUNSCOPE_ACCESS_TOKEN` precedent. Applied 2026-12-18. |
| `STAINLEX_POSTMAN_CONVERTER_DIR` | `setup`, `generate` | `STAINLEX_POSTMAN_DIR`; none, always `<cache>/postman-converter` | **New (2026-12-17).** `STAINLEX_POSTMAN_CONVERTER_DIR`, as `STAINLEX_DENO_DIR`; default `<cache>/postman-converter/6.4.6`. Applied 2026-12-18. |
| `NPM_CONFIG_REGISTRY` | `setup` | — | Not new: npm's own variable, already read by `monitor setup` |
| `POSTMAN_COLLECTION_UID` | `push` (when `--collection` is absent) | `STAINLEX_POSTMAN_COLLECTION`; flag only, no variable | **Confirmed.** Keep: it holds a Postman identifier and sits beside `POSTMAN_API_KEY` in the same CI job; `STAINLEX_POSTMAN_COLLECTION` fits the `STAINLEX_*` family of stainlex's own settings, if the maintainer prefers that rule. Applied 2026-12-18. |

## 3. Files and output fields

| Name | What | Alternatives | Recommendation |
|---|---|---|---|
| `postman/` | the default `--out` | `.postman/`; `collections/` | **Confirmed.** Keep: visible, committed beside the spec. Applied 2026-12-18. |
| `<slug>.postman_collection.json` | the collection | `collection.json` | **Confirmed.** Keep: Postman's own export naming, recognised on import. Applied 2026-12-18. |
| `<slug>.<environment>.postman_environment.json` | each environment | `<environment>.postman_environment.json` | **Confirmed.** Keep: two APIs in one repo do not collide. Applied 2026-12-18. |
| `<slug>` | from `info.name`, lower-case, non-alphanumerics to `-` | the config's `organization.name`; the client class name | **Confirmed.** Keep: the collection's own name, which the user sees in Postman. Applied 2026-12-18. |
| `added`, `changed`, `removed`, `kept`, `unchangedCount` | `push --format json` | `created`, `updated`, `deleted`, `orphans` | **Confirmed.** Keep: `kept` says what happened to the team's requests. Applied 2026-12-18. |
| `files`, `requestCount`, `folderCount`, `endpointsNotInSdk` | `generate --format json` | `written`; `skippedEndpoints` | **Confirmed.** Keep. Applied 2026-12-18. |
| `created` (`{ uid }`, else `null`) | `push --format json` | `createdUid` | **New (2026-12-17).** `created`: an object leaves room for the workspace. Applied 2026-12-18. |
| `.cache/postman-converter/`, `tools/seed-postman-converter.mjs`, `pnpm seed:postman` | the repo's seeded cache | `seed:postman-converter` | **New (2026-12-17).** As `.cache/deno-dir`, `tools/seed-deno.mjs`, `pnpm seed:deno`. Applied 2026-12-18. |
| `packages/postman/converter/package.json`, `package-lock.json` | the pinned install | `packages/postman/pins/` | **New (2026-12-17).** `converter/`, as `packages/monitor/sandbox/`. Applied 2026-12-18. |

## 4. Exceptions and diagnostic codes

The family follows `Monitor/Runscope*` (`Postman/` plus a PascalCase state), not core's camelCase exception codes,
because these are a feature's codes in F4's catalogue.

| Code | Class | Exit | Alternatives | Recommendation |
|---|---|---|---|---|
| `Postman/ApiKeyMissing` | `PostmanApiKeyMissingException` | 2 | `Postman/TokenMissing` | **Confirmed.** Keep: Postman's term. Applied 2026-12-18. |
| `Postman/AccessDenied` | `PostmanAccessDeniedException` | 1 | `Postman/Unauthorized`; split into `Postman/KeyRejected` (401) and `Postman/NoEditAccess` (403) | **Confirmed.** Keep one code; the message names the status and the likely fix. Applied 2026-12-18. |
| `Postman/CollectionNotFound` | `PostmanCollectionNotFoundException` | 1 | `Postman/UnknownCollection` | **Confirmed.** Keep. Applied 2026-12-18. |
| `Postman/RateLimited` | `PostmanRateLimitedException` | 1 | `Postman/QuotaExhausted` for the monthly case | **Confirmed.** Keep one code; the message says which limit. Applied 2026-12-18. |
| `Postman/RequestFailed` | `PostmanRequestFailedException` | 1 | `Postman/ApiError` | **Confirmed.** Keep, matching `Monitor/RunscopeRequestFailed`. Applied 2026-12-18. |
| `Postman/ConversionFailed` | `PostmanConversionFailedException` | 1 | `Postman/ConverterRefused` | **Confirmed.** Keep. Applied 2026-12-18. |
| `Postman/CollectionFileMissing` | `PostmanCollectionFileMissingException` | 2 | `Postman/CollectionFileNotFound`; `Postman/NotGenerated` | **New (2026-12-17).** `Postman/CollectionFileMissing`: the message says "run `stainlex postman generate` first"; exit 2 as `checkDirectoryMissing`. Applied 2026-12-18. |
| `Postman/CollectionFileInvalid` | `PostmanCollectionFileInvalidException` | 1 | `Postman/CollectionFileUnreadable` | **New (2026-12-17).** Keep, exit 1 as `Monitor/ImportFileInvalid`. Applied 2026-12-18. |
| `Postman/ConverterMissing` | `PostmanConverterMissingException` | 2 | `Postman/ConverterNotInstalled` | **New (2026-12-17).** Keep: names `stainlex postman setup`. Applied 2026-12-18. |
| `Postman/ConverterSetupFailed` | `PostmanConverterSetupFailedException` | 1 | `Postman/ConverterInstallFailed` | **New (2026-12-17).** Keep, as `Monitor/DenoSetupFailed`. Applied 2026-12-18. |
| `Postman/EnvironmentNamesCollide` | `PostmanEnvironmentNamesCollideException` | 2 | `Postman/EnvironmentFileCollision` | **Confirmed 2026-12-18** (added by the build). Keep: two SDK environments whose names reduce to one file-name slug. Applied 2026-12-18. |
| `Postman/AuthKeywordUnsupported` | — (a Note) | — | `Postman/BasicKeywordIgnored` | **Confirmed 2026-12-18** (added by the build). Keep: a Basic scheme's custom `Authorization` keyword cannot be written in Postman's `basic` auth. Applied 2026-12-18. |
| `stainlex.postmanWorkspace` | commander usage error, `--create` without `--workspace` | 2 | — | **New (2026-12-17).** Keep. Applied 2026-12-18. |
| `stainlex.postmanCollectionFile` | commander usage error, several collection files | 2 | — | **Confirmed 2026-12-18.** Keep (PC-20). Applied 2026-12-18. |
| `stainlex.postmanCollection` | commander usage error, no UID | 2 | `stainlex.postmanUsage` | **Confirmed.** Keep, matching `stainlex.importInput`. Applied 2026-12-18. |
| `Postman/RequestUnmatched` | Warning | — | `Postman/UnmatchedRequest` | **Confirmed.** Keep: noun then state, as `Toolchain/NotFound`. Applied 2026-12-18. |
| `Postman/MethodNotConverted` | Warning (Note for a WebSocket method) | — | `Postman/MethodMissing` | **Confirmed.** Keep. Applied 2026-12-18. |
| `Postman/AuthVariableUnbound` | Note | — | `Postman/AuthWithoutOption` | **Confirmed.** Keep. Applied 2026-12-18. |
| `Postman/RequestKept` | Warning, push | — | `Postman/OrphanKept` | **Confirmed.** Keep: says the outcome. Applied 2026-12-18. |

None is a Stainless diagnostic; each is added to [F4](../../02-spec/f04-diagnostics.md) with "Specified on F49".

## 5. Packages, files and constants

| Name | What | Alternatives | Recommendation |
|---|---|---|---|
| `@stainlex/postman` (`packages/postman`) | the package | `@stainlex/collections`; `@stainlex/api-clients` | **Confirmed.** Keep. Applied 2026-12-18. |
| `PostmanConverterSetupService` | the install | `PostmanConverterInstallService` | **New (2026-12-17).** Keep, as `DenoSetupService`. Applied 2026-12-18. |
| `*.collection-converter.ts` | the new adapter suffix | `*.postman-converter.ts` | **Confirmed.** Keep: the port's role noun, `ICollectionConverter`. Applied 2026-12-18. |
| `seeded.random.ts` (`SeededRandom`) | the fixed-seed `IRandom` | `fixed-seed.random.ts` | **Confirmed.** Keep. Applied 2026-12-18. |
| `postmanFakerSeed`, `postmanIdNamespace`, `postmanConverterOptions` | constants | `postmanSeed`, `postmanUuidNamespace` | **Confirmed.** Keep. Applied 2026-12-18. |
| `docs/cli/guides/postman.md` | the CI guide | `docs/cli/guides/github-actions-postman.md` | **Confirmed.** Keep: covers more than GitHub. Applied 2026-12-18. |
| `f49-postman-proof-v1.md` | task 1416's page | — | **Confirmed.** Keep, as `m15-monitor-proof-v1.md`. Applied 2026-12-18. |
