---
id: F49
title: Postman collection generation and sync
status: built
area: platform
phase: 3
depends_on: [F1, F4, F5, F6, F10, F11, F42]
stainless_keys: []
---

# F49 — Postman collection generation and sync

**Area: platform · Phase 3 (D155) · Stainless parity: none (Stainless had no Postman output; stainlex's own feature)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature writes a **Postman collection** of the API from the same spec and config that build the SDKs,
and can **push** it to an existing collection in the user's own Postman workspace. It is a command of its own,
`stainlex postman`; `build` is unchanged.

**The user problem.** API teams share a Postman collection with every new client. Each time the API changes, a
developer updates that collection by hand, along with every other place that lists the endpoints. They want one
spec change to flow everywhere: the SDKs, and the collection their clients import or fork.

**The pitch.** The collection your clients use, named the way your SDK is named, regenerated from the spec on every
release and pushed to Postman by your own CI with your own key.

The maintainer's rulings of 2026-12-17 are D155 to D163 in the
[decision log — phase 3, F49](../06-decisions/decision-log-phase-3-f49.md). The design is
[F49 design](../07-implementation/phase-3/f49-postman-design-v1.md) and
[part 2](../07-implementation/phase-3/f49-postman-design-2-v1.md); the tasks (1400–1419) are on the
[F49 plan](../07-implementation/phase-3/f49-postman-plan-v1.md) (tasks 1400–1419). Design §0 records the rulings on
PC-1 to PC-17 and PC-18 to PC-20 (D163); the public names are confirmed on the
[names page](../07-implementation/phase-3/f49-postman-names-to-confirm-v1.md) (2026-12-17).
The converter spike and the pinned lock (task 1400, 2026-12-17) are on the
[spike note](../07-implementation/phase-3/f49-converter-spike-v1.md).

**Must do**

- **Postman's converter does the conversion (D156).** Postman's open-source
  [`openapi-to-postmanv2`](https://github.com/postmanlabs/openapi-to-postman) (Apache-2.0), pinned to exactly 6.4.6,
  turns the transformed spec ([F5](f05-openapi-transforms.md), the document
  `stainlex spec --transformed` prints) into a Postman collection v2.1. Postman maintains the conversion; stainlex
  never reimplements it.
- **The converter is an optional install, not bundled (D161).** `stainlex postman setup` installs the pinned
  converter, from a lock holding every package's integrity, into the stainlex cache (`STAINLEX_POSTMAN_CONVERTER_DIR`,
  default `<cache>/postman-converter/6.4.6`), honouring `NPM_CONFIG_REGISTRY`, as `monitor setup` installs Deno. After
  that, `generate` is offline; without it, `generate` refuses with `Postman/ConverterMissing` (exit `2`) naming the
  command (PC-18, D163). `push` never needs the converter.
- **A thin layer matches the collection to the SDK model** ([F6](f06-resources-and-methods.md)):
  - **one folder per resource**, nested for sub-resources, in the config's order;
  - **one request per SDK method**, named by its dotted path, such as `pets.retrieve` (the name a monitor `call`
    step uses, [F48](f48-stainlex-monitor.md)), found by HTTP method plus path. A method on the client itself (no
    resource) sits at the collection's root;
  - **hidden and skipped members are dropped:** a method or resource with `document: false`, or one the config
    skips for every enabled target (PC-3). Spec endpoints bound to no method are dropped too (PC-4);
  - **an environment file per SDK environment** holding `baseUrl` and the auth variables, with empty values
    (PC-10).
- **Auth** maps the client's security schemes ([F11](f11-authentication.md)) to collection-level auth plus
  environment variables (PC-8, PC-9). **No secret value is ever written:** not by `generate`, not by `push`.
  Every auth variable is written empty and typed `secret`.
- **Deterministic output** ([P3](../01-principles/principles.md)). The converter is not byte-stable on its own: it
  gives every item a random UUID and fakes values with an unseeded random source (design §1.3, observed
  2026-12-17). Stainlex seeds the faker with a fixed seed and replaces every ID with one derived from the item's
  SDK name, so two runs write the same bytes, LF only.
- **Commands** (D157). Each honours the global `--spec`, `--config`, `--format pretty|json` and `--debug`.

| Command | What it does |
|---|---|
| `stainlex postman setup` | Installs the pinned converter into the cache once; makes no request when it is already there |
| `stainlex postman generate [--out <dir>] [--dry-run]` | Writes the collection and its environment files under `--out` (default `postman/`). Offline. `--dry-run` lists the files and writes none |
| `stainlex postman push [--out <dir>] [--collection <uid>] [--create --workspace <id>] [--api-key-env <NAME>] [--api-url <url>] [--prune] [--dry-run]` | Uploads **the file `generate` wrote** (`<out>/<slug>.postman_collection.json`) into an existing collection in the user's workspace through the Postman API, keeping what the team edited by hand (PC-12); with `--create`, creates the collection when it is missing. `--dry-run` reads the remote collection, prints what would change and sends nothing |

- **No `stainless.yml` key.** Stainlex keeps the keys of `stainless.yml` in `stainlex.yml` and Stainless has no Postman key
  ([P1](../01-principles/principles.md)), so everything is a flag or an environment variable.
- **Push (D158).** Opt-in, run only when the user types `postman push`:
  - **Source (D160).** The one `*.postman_collection.json` under `--out`, validated against the collection v2.1
    schema before any request. No file is `Postman/CollectionFileMissing` (exit `2`), telling the user to run
    `stainlex postman generate` first; an invalid one is `Postman/CollectionFileInvalid` (exit `1`). Push never
    rebuilds the collection.
  - **Target.** The collection's UID from `--collection`, else the `POSTMAN_COLLECTION_UID` variable. Neither,
    without `--create`, is a usage error (exit `2`).
  - **Credentials.** The user's own Postman API key, read from `POSTMAN_API_KEY` (or the variable
    `--api-key-env` names), sent only in Postman's `X-API-Key` header, never logged, written or put in a message.
    A missing key is `Postman/ApiKeyMissing` (exit `2`), raised before any request.
  - **Endpoints.** `GET /collections/{collectionId}` then `PUT /collections/{collectionId}`
    ([Postman API](https://learning.postman.com/api-docs/api-reference/collections/put-collection), retrieved
    2026-12-17). The PUT replaces the collection's content, and Postman recreates any item sent without its ID, so
    push keeps the remote ID of every request it matches.
  - **A missing collection** is `Postman/CollectionNotFound` (exit `1`) by default, naming two fixes: import the
    generated file once in Postman and set its UID, or rerun with `--create`. **With `--create` (D159)**, push
    creates it with `POST /collections?workspace={id}` in the workspace `--workspace <id>` names and prints the new
    UID ([create a collection](https://learning.postman.com/api-docs/api-reference/collections/create-collection),
    retrieved 2026-12-17). `--create` without `--workspace` is a usage error (exit `2`), because Postman otherwise
    picks "the oldest personal Internal workspace you own".
  - **Rate limits.** A `429` is waited out from `Retry-After`, at most twice, then `Postman/RateLimited` (exit
    `1`); a monthly quota (`serviceLimitExhausted`) is never retried
    ([rate limits](https://learning.postman.com/api-docs/api-reference), retrieved 2026-12-17).
  - **Errors** are typed `Postman/*` exceptions on the [F42](f42-stainlex-cli.md) exit codes: `1` for a refusal
    by Postman, `2` for invalid usage, `3` for a fault in stainlex.
- **Forks.** A client who forked the collection is told of the update and pulls it with Postman's **Pull changes**,
  manually or automatically (collections of HTTP requests only)
  ([forking](https://learning.postman.com/docs/collaborating-in-postman/using-version-control/forking-elements),
  retrieved 2026-12-17). Whether an update made through the API shows as pullable is UNCONFIRMED; task 1416 checks
  it on a real workspace.
- **CI.** A documented GitHub Actions job runs `stainlex postman setup` (cached), `generate`, then `push` after the
  SDK release, with
  `POSTMAN_API_KEY` from a repository secret ([design 2](../07-implementation/phase-3/f49-postman-design-2-v1.md)
  §7).
- **P8 compliance (D158, D161).** `generate` is offline. `setup` fetches the pinned packages from the npm registry
  once, as `monitor setup` does. `push` is the maintainer's ruling on P8: an opt-in call to a
  third-party API, made with the user's own credentials, is allowed, as the registry publishing of
  [F39](f39-publishing.md) and the Runscope bucket pull of F48 are. There is no account, no hosted service and no
  telemetry: no request goes anywhere but the Postman API base URL the user runs against.

**Hosted pieces and their stainlex replacements**

| What teams do today | stainlex |
|---|---|
| Edit the shared collection by hand after each API change | `postman generate` from the spec, on every release |
| Name requests after the spec's summaries | Requests named as the SDK names its methods |
| Postman's own spec-to-collection sync, started by hand in the Postman app ([generate collections](https://learning.postman.com/docs/design-apis/specifications/generate-collections), retrieved 2026-12-17) | `postman push` from the user's CI, from the spec in Git |

**Evidence:** design §1 (the converter, its options and the determinism probe) and design 2 §5 (the Postman API).

**Acceptance**
1. `postman generate` on each fixture in design 2 §8 writes a collection that validates against the Postman
   collection v2.1 JSON schema, and matches its golden byte for byte.
2. Two runs of `postman generate` on the same inputs write byte-identical files.
3. Every request is named by its SDK method's dotted path and sits in its resource's folder; a method with
   `document: false` or skipped for every target has no request.
4. No file `generate` writes holds a credential value, and `push` never prints the API key.
5. Against the fake Postman API, `push` keeps the remote IDs of matched requests, keeps the hand-edited
   collection description and scripts, and reports added, changed and removed requests; `--dry-run` sends no PUT.
6. A missing key exits `2`; a missing collection, a `401` and an exhausted rate limit each exit `1` with their
   `Postman/*` code.
7. The documented GitHub Actions job runs `setup`, `generate` and `push` after a release with the key from a secret.
8. `push` with no collection file under `--out` exits `2` with `Postman/CollectionFileMissing`; with `--create
   --workspace <id>` against the fake API it creates the missing collection and prints its UID; `--create` without
   `--workspace` exits `2`.
9. `postman setup` against a seeded registry installs exactly the pinned lock and refuses an altered integrity; a
   second run makes no request; `generate` without it exits `2` with `Postman/ConverterMissing`, offline.
*Note 2026-12-18, built on `feat/f49-postman`:* tasks 1400–1415, 1418 and 1419 are done. Pending: 1416 (the real-workspace proof, which needs the maintainer's Postman key) and 1417 (the gate). The commands are `stainlex postman setup`, `generate` and `push`; `generate` is offline, `push` reaches only `--api-url` (D158) and `setup` only the npm registry (D161). The maintainer confirmed every public name on 2026-12-17 and 2026-12-18, and each is applied in code (see the [names page](../07-implementation/phase-3/f49-postman-names-to-confirm-v1.md)). Controller rulings made during the build are dated amendments in [design 2](../07-implementation/phase-3/f49-postman-design-2-v1.md) (§4.3 environment IDs, §6 folder `event` and `description`, risks R-9 and R-10).


*Note 2026-12-18, built:* all tasks 1400–1419 are done. The real-workspace proof ([proof page](../07-implementation/phase-3/f49-postman-proof-v1.md)) passed on the maintainer's Postman account after two fixes (`5e31057e9`, false changes on an unchanged push; `15a929bf3`, `request.description` not compared). The gate: build, typecheck, lint, `format:check`, `pnpm harness`, `verify-wiki`, the F49 end-to-end spec (3/3) and `pack:cli` pass. The remaining local failures are only the unseeded Deno, Go, Python and reference caches and `registry-fakes`, which fails identically on `develop`.
---

**Depends on:** [F1](f01-openapi-ingestion.md), [F4](f04-diagnostics.md), [F5](f05-openapi-transforms.md),
[F6](f06-resources-and-methods.md), [F10](f10-client-and-environments.md), [F11](f11-authentication.md),
[F42](f42-stainlex-cli.md)
**Applies:** [P1, P3, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
