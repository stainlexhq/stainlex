---
title: Decision log — phase 3, F49
count: 8
date: 2026-12-17
---

# Decision log — phase 3, F49

These are the maintainer's decisions about **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration, for [F49](../02-spec/f49-postman-collection.md): Postman collection
generation and sync ([F49 design](../07-implementation/phase-3/f49-postman-design-v1.md)). They continue the numbering
of the phase 3 logs: [decision log — phase 3](decision-log-phase-3.md) ends at D141 on `develop`, and the M17 and M18
plans (D142–D154, approved 2026-12-15) sit on the `docs/m17-monitor-gaps-plan` branch, not yet merged; F49 starts at
D155 so the numbers never collide. F49 has its own page, as M18 does, because the phase 3 log is near the page budget
and the M17 branch appends to it.

D155 to D158 record the maintainer's first rulings of 2026-12-17. D159 to D162 record the rulings on the design's
PC-1 to PC-17 the same day: three changed (D159–D161), the rest as recommended (D162). The questions those changes
raise, PC-18 to PC-20, were ruled as recommended the same day (D163). Each entry says what it costs if wrong.

### D155 — F49, Postman collection generation and sync, has its own F-page

The maintainer's decision (2026-12-17). [F49](../02-spec/f49-postman-collection.md) is added in phase 3, area
`platform`, with no Stainless parity: Stainless had no Postman output. It is built from tasks 1400–1419
([F49 plan](../07-implementation/phase-3/f49-postman-plan-v1.md)).

**Why.** API teams share a Postman collection with each new client and update it by hand on every API change; one spec
change should flow to the collection as it flows to the SDKs. It is a feature of its own, not part of F20's targets
(it writes no SDK) nor F48's monitor (it runs nothing).

**Cost if wrong.** Low. Additive: a command group and a package; nothing in `build` changes.

### D156 — Postman's converter does the conversion, pinned to one exact version

The maintainer's decision (2026-12-17). Postman's open-source `openapi-to-postmanv2` (Apache-2.0) converts the
transformed spec, pinned to one exact version (no range), so Postman maintains the conversion. Stainlex adds a thin
layer only:
- regroup and rename the output to the SDK model: a folder per resource and a request named per SDK method, such as
  `pets.retrieve`, matched by HTTP method plus path;
- drop the endpoints the `stainless.yml` hides or skips;
- emit an environment file holding `baseUrl` and the auth variables.

The layer also makes the output deterministic (P3), because the converter's IDs and faked values are random (design
§1.3).

**Why.** Converting OpenAPI to Postman is Postman's own domain, with many edge cases it already handles and maintains;
stainlex's value is the SDK model's names and the sync.

**Cost if wrong.** Medium. The converter's output can change between versions; the exact pin and the goldens make
every upgrade a reviewed task. How it ships is D161.

### D157 — Its own command, `stainlex postman`, with no `stainless.yml` key

The maintainer's decision (2026-12-17). F49 is `stainlex postman` with subcommands (proposed: `generate` and `push`,
names page), not part of `build`. No `stainless.yml` key is added or read: stainlex reads that file unchanged and
Stainless has no such key (P1). Every setting is a flag or an environment variable.

**Why.** `build` stays an SDK build with its verdicts and exit codes unchanged, and a team can run the collection
step on its own schedule (after a release).

**Cost if wrong.** Low. A later key would need Stainless to define one; until then flags carry everything.

### D158 — Push to the user's Postman workspace is allowed under P8 (a ruling on P8)

The maintainer's decision (2026-12-17). `stainlex postman push` updates an existing collection in the user's own
Postman workspace through Postman's public API (`PUT /collections/{collectionId}`). It is opt-in (only that command
makes the call) and uses the user's own API key, read from an environment variable. **An opt-in call to a third-party
API, made with the user's own credentials, is allowed under P8**, as the registry publishing of
[F39](../02-spec/f39-publishing.md) runs with the user's tokens in their own CI, and as F48's Runscope bucket pull uses
the user's token. There is no account with stainlex, no hosted service and no telemetry; nothing is sent anywhere but
the Postman API base URL the user runs against. `generate` stays offline. [F42](../02-spec/f42-stainlex-cli.md)'s
"Offline" rule gains this command as an exception through a dated note (task 1415); P8's text is unchanged.

**Why.** The user problem is the sync, not only the file; asking every team to script the Postman API by hand would
leave the manual step in place.

**Cost if wrong.** Low. The command can be removed and `generate`'s file imported by hand; nothing else calls the API.

### D159 — Push may create a missing collection, only with `--create --workspace` (PC-11, changed)

The maintainer's decision (2026-12-17), changing PC-11's recommendation. By default a missing collection is still
`Postman/CollectionNotFound` (exit 1). A new flag `--create` makes push create it with Postman's
`POST /collections?workspace={workspaceId}` and print the new UID
([create a collection](https://learning.postman.com/api-docs/api-reference/collections/create-collection), retrieved
2026-12-17). `--create` requires `--workspace <id>`, because the API otherwise creates the collection "in the oldest
personal Internal workspace you own"; `--create` without it is a usage error (exit 2).

**Why.** A first push from CI should not need a manual import, but where the collection lives is the user's choice.

**Cost if wrong.** Low. One flag pair and one endpoint; removing it restores the default.

### D160 — Push uploads the file `generate` wrote (PC-13, changed)

The maintainer's decision (2026-12-17), changing PC-13's recommendation. `push` reads
`<out>/<slug>.postman_collection.json` (default `postman/`), never rebuilds it in memory, and validates it against the
Postman collection v2.1 schema before any request. A missing file is `Postman/CollectionFileMissing` (exit 2), telling
the user to run `stainlex postman generate` first; an invalid one is `Postman/CollectionFileInvalid` (exit 1). The merge
rule (PC-12) still applies: remote IDs and the team's edits are kept. The CI guide runs `generate`, then `push`.

**Why.** What is pushed is exactly the file a reviewer saw committed beside the spec change, and push needs neither the
spec, the config nor the converter.

**Cost if wrong.** Low. A stale file can be pushed if `generate` is skipped; the CI guide runs both, in order.

### D161 — The converter is an optional install into the stainlex cache, not bundled (PC-16, changed)

The maintainer's decision (2026-12-17), changing PC-16's recommendation. Postman's converter is neither bundled into
the CLI nor a dependency of a stainlex package. The pinned `openapi-to-postmanv2@6.4.6` is installed, from a lock holding
every package's integrity, into a stainlex cache directory (`STAINLEX_POSTMAN_CONVERTER_DIR`, default
`<cache>/postman-converter/6.4.6`), honouring `NPM_CONFIG_REGISTRY`, and is offline after that. This follows the
monitor's Deno (`monitor setup`, `tools/seed-deno.mjs`, `STAINLEX_DENO_DIR`). Specs and CI use a seeded cache
(`pnpm seed:postman`); no spec reaches the network (P8). Whether the install is an explicit `stainlex postman setup` or
automatic on the first `generate`, and how it is performed, are ruled in D163 (PC-18, PC-19). `setup` reaching the npm registry
is the same kind of opt-in, pinned fetch as `monitor setup`.

**Why.** Users who never run `postman` pay nothing: the CLI tarball and its install stay the size they are.

**Cost if wrong.** Low. Each user installs 49 MB once; the lock pins exactly what they get.

### D162 — The other F49 decisions take their recommendation; the names are confirmed

The maintainer's decision (2026-12-17). PC-1 to PC-10, PC-12, PC-14, PC-15 and PC-17 take the recommended option of
[design §0](../07-implementation/phase-3/f49-postman-design-v1.md): dotted request names (`pets.retrieve`) in nested
resource folders; members dropped for `document: false` or a skip on every enabled target; unconfigured endpoints
dropped; one request per endpoint, aliases named in its description; `parametersResolution: Schema`; the converter's
own faker seeded; auth variables named by the SDK client option, at collection level; one environment file per SDK
environment; the merge rule that keeps the team's edits and remote IDs, with `--prune`; a synchronous PUT; the
`@stainlex/postman` package; version 6.4.6. Every name on the
[names page](../07-implementation/phase-3/f49-postman-names-to-confirm-v1.md) is confirmed, with the commands, flags,
`POSTMAN_API_KEY` and the file names approved explicitly.

**Cost if wrong.** Low. Each is local to one task of the plan.

### D163 — The converter is installed by an explicit `postman setup` with `npm ci`; several collection files are an error

The maintainer's decision (2026-12-17), taking the recommended option of each of PC-18 to PC-20 in
[design §0](../07-implementation/phase-3/f49-postman-design-v1.md):

- **PC-18.** The converter is installed by an explicit `stainlex postman setup`. Until it has run, `generate` refuses
  with `Postman/ConverterMissing` (exit `2`) naming the command, so `generate` never reaches the network, as with
  `monitor setup`.
- **PC-19.** `setup` runs `npm ci --ignore-scripts` from the pinned `package-lock.json` (integrity for every package of
  the closure), through the npm toolchain stainlex already resolves (`STAINLEX_TOOLCHAIN_NPM`), honouring
  `NPM_CONFIG_REGISTRY`. No install script runs, and npm refuses a tarball whose integrity differs.
- **PC-20.** `push` finding more than one `*.postman_collection.json` under `--out` is a usage error naming them
  (`stainlex.postmanCollectionFile`, exit `2`); each API gets its own `--out`.

**Cost if wrong.** Low. Each is local to one task (1418, 1400 and 1412), and an automatic install or pushing several
files can be added later without changing these behaviours.
