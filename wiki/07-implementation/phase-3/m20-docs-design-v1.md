---
title: M20 docs site design (v1) — the generated Astro/Starlight docs site, code samples and the OpenAPI target
version: 1
status: draft 2026-12-24; D220–D229 ruled overnight under the maintainer's delegation, for morning review
milestone: M20
---

# M20 docs site design

This page describes what milestone M20 of **stainlex** delivers. Stainlex is the open-source SDK generator with the
full functionality of Stainless and native `stainless.yml` migration. M20 generates a **docs site**
([F45](../../02-spec/f45-docs-site.md)). The site is an Astro/Starlight project with an API reference: every endpoint,
in every enabled SDK language and in HTTP (curl). It sits beside the user's own guides. M20 also writes **code samples**
into a decorated OpenAPI spec for third-party docs tools ([F36](../../02-spec/f36-code-samples.md)), through the
**OpenAPI target** ([F32](../../02-spec/f32-openapi-target.md)).

The maintainer's rulings are fixed and are not reopened here. The output is an Astro/Starlight project. Stainless docs
come first. The Fern/Speakeasy-style extras are M21 ([outline](m21-docs-extras-outline-v1.md)).

The appendix holds the interfaces, the file tree, the runtime, the diagnostics and the U-rows:
[appendix](m20-docs-design-appendix-v1.md). Plan: [M20 plan](m20-docs-plan-v1.md). Decisions:
[decision log — phase 3, M20](../../06-decisions/decision-log-phase-3-m20-v1.md).

**Inputs read.**
- The research pages: [docs-stainless](../../03-competitor-reference/docs-stainless.md),
  [docs-comparison](../../03-competitor-reference/docs-comparison.md),
  [docs-others](../../03-competitor-reference/docs-others.md), and the Fern, Mintlify and Speakeasy pages.
- The reference page [docs platform](../../03-stainless-reference/docs-platform.md).
- The migration maps [from Mintlify and ReadMe](../../04-migration/from-mintlify-readme-v1.md) and
  [from Fern](../../04-migration/from-fern-v1.md).
- Three pins, fetched with `pnpm reference:fetch <name>`: `docs-platform-5ae2b1f9` (MIT), `tiger-data-docs-693632de`
  (CC-BY-4.0, with a code licence), and `chamelaion-api-docs-070334e2`. Chamelaion has no licence, so it is cited and
  never quoted.

---

## §0 Decisions

Each decision is ruled. The full entries, with the reasons, are on the decision log. Here: the options, the Ruling,
and the cost if wrong.

| # | Question | Options | Ruling | Cost if wrong |
|---|---|---|---|---|
| D220 | What renders the site | (a) depend on `@stainless-api/docs`; (b) depend on the MIT `@stainless-api/docs-ui` from a stainlex integration; (c) a stainlex npm package `@stainlex/docs`; (d) stainlex's own Astro runtime, vendored into `src/stainlex/` as generated files | **(d)**, after the challenge round. (a) installs the unlicensed `@stainless/sdk-json`, which bundles Stainless's closed generator as an 8 MB worker (`stl-starlight/package.json:73`). (b) is not blocked by the licence (docs-ui has sdk-json only as a type-only devDependency). It is blocked by React 19, a beta frozen for 7 months, and props typed from an unlicensed `.d.ts`. (e) `starlight-openapi` over the decorated spec loses per-language pages and Stainless URLs; it goes in the guide as the no-SDK-pages alternative. (c) is the additive exit later: an MIT `@stainlex/starlight` package, which needs a licence ruling and a `sdk.json` format version. A scaffold `.gitattributes` marks `src/stainlex/** linguist-generated` | Low to medium: a different look; (c) later reuses the same code |
| D221 | Where the reference and samples come from | (a) the docs target renders from the SDK model; (b) one SDKJSON from M8 v2, snippets from M8 v2's renderer | **(b)**: one SDKJSON in Stainless's `Spec` shape (M8 718, with `docs.languages`), every enabled target + CLI + `http.curl` + `http.powershell`, passed in `ITargetWriterContext.sdkJson`. M20 writes the TS/Python/Go declaration writers (1570) and PowerShell (1571) | Medium: the shape changes in one reader |
| D222 | How user content survives (P5) | (a) generate the whole site; edits survive via `--integrate`; (b) guides in an outside folder, pulled into a disposable site; (c) the site is the user's project; stainlex owns `src/stainlex/` and writes a scaffold once | **(c)**, with two seams: owned paths + scaffold files (writer-kit, M20), and the non-language target contract (M8 734). The owned prefix is committed as a **staged per-file sync**, with staging and backups kept outside the site, so no directory rename happens under a running watcher. The scaffold drops `sharp` (`passthroughImageService()`). The runtime pins Starlight; `docsSiteDependencies` is bumped on every stainlex minor release | Medium: no all-or-nothing inside `src/stainlex/`; `verify.mjs` catches a torn tree |
| D223 | URLs and page set | (a) one page per method, languages as tabs; (b) Stainless's routes, a page per language | **(b)**: `generateRoute`'s scheme, HTTP unprefixed, `basePath` `/api` as an integration option. A guide under `src/content/docs/<basePath>/` is an Error (`Docs/RouteCollision`). With Starlight `locales`, the reference is root-locale only | Low |
| D224 | Search | (a) Pagefind; (b) Algolia by default; (c) a stainlex index | **(a)**, with `language`/`kind` filters; Algolia via `@astrojs/starlight-docsearch`, added by the user. The language pre-filter moves forward from M21 into task 1551, because Stainless's reference search had a current-language facet (`docs-search/src/form.tsx:26-32`) | Low |
| D225 | `.md` twins and `llms.txt` | (a) reference twins only (Stainless); (b) every page twinned; `llms.txt` two-mode | **(b)**. Reference twins are routes. Guide twins are converted from the rendered HTML in `astro:build:done`, never from `entry.body`; an existing twin file from another plugin wins. Twins sit at both `<slug>.md` and `<slug>/index.md` (llmstxt.org). With `llmsTxt: false`, `${basePath}/llms.txt` is still served for `starlight-llms-txt`'s `optionalLinks`. Links are absolute when `site` is set, otherwise relative with a `Base URL:` line. `llms-full.txt` is in M21 | Low |
| D226 | Commands and keys | (a) a `docs:` block of site keys in `stainlex.yml`; (b) `targets.docs` only, look in `astro.config.mjs`; plus `stainlex docs` dev loop | **(b)**. The `build` check is: a frozen-lockfile install (a plain install only when there is no lockfile, on the first build), then `astro build` (step `test`, so `--skip-tests` skips it), then `verify.mjs` (step `lint`). It runs with `ASTRO_TELEMETRY_DISABLED=1`. `--offline` with no `node_modules` gives `Toolchain/NotFound`. `stainlex docs` = build + dev server + rebuild on change | Low |
| D227 | Hosting | (a) scaffold a host workflow; (b) static `dist/`, a guide per host | **(b)**: five guides; every link respects `base` | Low |
| D228 | Versions | (a) side-by-side versions now; (b) one version, the rest in M21 | **(b)**, with a dated note on F45 | Medium for multi-major APIs |
| D229 | F36/F32 scope and docs-content migration | (a) only the site; (b) site + `targets.openapi` + F36; Mintlify/Fern content conversion in M20 or M21 | **(b)**; content conversion is **M21**; Stainless docs sites move over once, by guide | Medium for Mintlify/Fern docs users |

The questions in the brief, answered:
- **Generated from M8 v2's SDKJSON, with snippets for every target, curl included?** Yes (D221). PowerShell is there
  too, as in Stainless (`docs-ui/src/components/sdk.tsx:91-92`).
- **User content beside the generated reference?** The site is the user's project, and stainlex owns one folder
  (D222).
- **Search and `llms.txt`?** In scope, both at parity, with twins for guides too (D224, D225).
- **Deploy?** A static `dist/` and a guide for each of five hosts (D227).
- **Versioning?** One version; side-by-side versions move to M21 (D228).
- **`stainlex docs` / `build --target docs`?** `build` builds the site and checks it. `docs` is the dev loop (D226).
- **Mintlify `docs.json` / Fern `docs.yml`?** M21. F36 serves those users now (D229).

---

## 1. What the user gets

```text
stainlex.yml:  targets: { typescript: {...}, python: {...}, docs: { output_path: docs } }

stainlex build            -> docs/ is a working Astro site; `astro build` has run; dist/ is ready to deploy
stainlex docs             -> the same, then the site's dev server, rebuilt on every spec or config change
```

The first build writes the scaffold. After that, the user edits `astro.config.mjs` (title, logo, sidebar, plugins,
theme), adds guides under `src/content/docs/`, and commits the site. Every later build replaces only `src/stainlex/`.
Appendix A gives the file tree.

**Data flow.**

```text
spec + stainlex.yml -> SDK model -> M8 v2 SdkJsonService (every enabled target's ILanguageProfile + HTTP)
   -> ISdkJson -> ITargetWriterContext.sdkJson
        -> DocsWriter:    src/stainlex/sdk.json + the runtime tree + the scaffold files
        -> OpenApiWriter: openapi.json|yml, openapi.with-transforms.yml, openapi.with-code-samples.yml
   -> docs check: <pm> install, astro build, node src/stainlex/verify.mjs dist
```

**Page anatomy, at Stainless parity** (`docs-platform@5ae2b1f9:packages/docs-ui/src/components/`):
- the root overview, plus one overview per resource, with its method summaries and models (`overview.tsx:20-153`);
- one method page per language (`method.tsx:18-110`, `sdk.tsx:440-530`), with:
  - the title, the HTTP verb and path, and the description;
  - the signature in that language;
  - a parameter tree and a response tree, in the shared field order;
  - snippets: the default one, plus any `custom:<name>` ones from `x-stainless-examples` / `x-stainless-snippets`
    (`snippets.tsx:115-133`);
  - the example responses (`snippets.tsx:185`, `contexts/docs.tsx:81`);
- a language switcher that keeps the reader on the same `stainlessPath` (`routing.ts:124-145`);
- copy buttons on snippets (`snippets.tsx:155`);
- a "not available in this language" page, linking to the languages that have the method (`sdk.tsx:531-545`);
- the HTTP page, which shows curl and PowerShell.

Out of parity scope, in M21: the request builder, the context-menu links to third-party AI, AI chat (F45 excludes it),
and Open Graph images.

## 2. The writer seams: one M20 owns, one it consumes

**Owned paths and scaffold files (writer-kit, task 1542).** Today `OutputFileWriterService` swaps the whole output
path and refuses one that holds anything it would not write (ruling G41). M20 adds:
- `ITargetWriter.ownedPaths`: `null`, which keeps today's behaviour for every SDK target, or a list of POSIX prefixes;
- `IOutputFile.scaffold`: an `IScaffoldRule`, written only when no file in `presentWhenAnyOf` exists, and never
  overwritten or deleted.

With `ownedPaths` set:
- the ownership refusal applies only under those prefixes;
- the prefix is committed as a staged per-file sync, not a directory rename:
  - every file is first staged outside the site, in the OS temp directory;
  - then the changed files are written and the removed ones deleted;
  - each replaced file is backed up outside the site, and the backups are restored on failure;
  - no `*.stainlex-tmp-*` or `*.stainlex-old-*` directory ever appears under the site, where Astro's tsconfig and a
    running dev-server watcher would see it (Windows EPERM/EBUSY on renames under a watched tree);
- the files outside them are left alone;
- the target's check runs in place, after the swap.

Under `--integrate`, the generated commit protects a scaffold path after its first commit. This extends the existing
`examples/` rule in `generated-commit.service.ts:64-181` (task 1543). Appendix B gives the interfaces.

**The non-language target contract (M8 v2 task 734).** `ITargetWriter` today carries `languageProfile`,
`reservedTypeNames`, `readmeCheckCommand` and `buildCheckConfigFiles`. The docs and OpenAPI targets have none of
them. After the seam reconciliation, M8 v2 task 734 lands the split:
- `ITargetWriter` keeps `target`, `releaseState`, `checkCommands`, `ownedPaths`, `isSdkJsonNeeded(model)`, `inspect`
  and `write`;
- `ISdkTargetWriter extends ITargetWriter` adds `languageProfile`, `reservedTypeNames`, `readmeCheckCommand`,
  `buildCheckConfigFiles`, `snippetCheckCommand` and `buildSnippetCheckFiles`;
- the guard `isSdkTargetWriter` narrows core's README, `api.md`, reserved-name and README-check paths.

M20 consumes the split. M20 owns only how `ownedPaths` and `IScaffoldRule` behave (1542, 1543).

## 3. Seams from M8 v2 (reconciled 2026-12-25)

The table follows the seam reconciliation in `m8-challenge.md` (rows 11–20 and 31). M8 v2 owns the ports. M20 owns
the two implementations in rows S3 and S4.

| # | Seam | Owner, interface and path | Fields M20 reads | Why |
|---|---|---|---|---|
| S0 | Target contract split | **M8 734**: `ITargetWriter` / `ISdkTargetWriter`, `ownedPaths`, `isSdkTargetWriter` in `packages/writer-kit/src/ports/` | as §2 | One owner of the port. M8 717 and 720 edit it too |
| S1 | SDKJSON document | **M8 718**: flat `packages/writer-kit/src/interfaces/i-sdk-json*.ts`, including `i-sdk-json-docs.ts` (`ISdkJsonDocs { languages }`, `ISdkJson.docs`); builder `SdkJsonService` in `packages/sdk-json` | `name`, `resources` (`methods`, `models`, `subresources`, `stainlessPath`, `title`), `security_schemes`, `metadata[lang]`, `readme[lang]`, `decls[lang]`, `snippets[lang]`, `snippetResponses.http`, `docs.languages` | The one input of the site and of F36 (D221). `docs.languages` drives routes, as in docs-ui (`routing.ts:197`). The types are described from MIT consumers only, never from `@stainless/sdk-json`'s `.d.ts` |
| S2 | Delivery to targets | **M8 720**: `ITargetWriterContext.sdkJson: ISdkJson \| null`, set by core when `writer.isSdkJsonNeeded(model)` returns true | the whole document | Docs and OpenAPI targets read every language's snippets without importing other targets. The docs and OpenAPI writers always return true |
| S3 | Snippet renderer | **M8** `CodeSnippetService` and `HttpSnippetService` (curl); **M20 1571** adds `HttpSnippetService.renderPowerShell`, which writes `http.powershell` | `snippets` | One sample everywhere. PowerShell is Stainless parity (`sdk.tsx:91-92`) and settles M8 U-4 as written |
| S4 | Declarations for pages | **Port M8 718** (`ISdkJsonDeclarationWriter`, via `ILanguageProfile.declarationWriter`); **implementations M20 1570** for TypeScript, Python and Go | `decls` | The per-language signature and tables, in `schema-property-order.constant.ts` order (the Stainless parity moat) |
| S5 | Overrides | **M8 721**: `x-stainless-snippets` replaces `default`; each `x-stainless-examples` entry becomes `custom:<title>` | `snippets`, `snippetResponses` | F45 acceptance 3, F36 acceptance 4 |
| S6 | Snippet type-check | **M8 717**: `snippetCheckCommand` + `buildSnippetCheckFiles` on `ISdkTargetWriter` | n/a | F36 acceptance 5. The proof drives it (1565) |
| S7 | Hosted-name guard | **M8 726**: one list for every output. It adds `api.stainless.com`, `stlmcp.com`, `vscode.stainless.com`, `stldocs.app`, `@stainless/sdk-json` and `@stainless-api/docs` (a substring that also covers `docs-ui` and `docs-search`). M20 1558 keeps only its runtime-tree and golden scan spec | n/a | D220, F45 acceptance 5. The whole `@stainless-api/` scope is not banned, because a real config fixture uses it as a user value |

## 4. Keys registered with M19

| Key | Type | Default | Why (P11) |
|---|---|---|---|
| `targets.docs` | object | absent (no docs) | Turns the docs site on. It takes only the generic target keys (`output_path`, `skip`, `production_repo`, `keep_files`), so it adds nothing to learn |
| `targets.openapi` | object | absent | F32's own Stainless key (already in the key mapping). Honoured from M20 |

Cut, with the reason:
- a `docs:` site block (title, logo, theme, sidebar), because Starlight's own options in `astro.config.mjs` already do
  this, and a second dialect is brain work;
- `exclude_languages`, because Tiger Data, its only user found, needs no SDK target at all once HTTP-only docs are
  possible;
- `default_language`, because HTTP is Stainless's default;
- `base_path` and `llms_txt`, because they are integration options in the site's own config, where Stainless had them;
- `versions`, which is M21.

Requests to M19:
1. When `openapi.code_samples` is set, setup adds `targets.openapi: { output_path: sdks/openapi }`.
2. When the source repo holds a forked Stainless docs site (`package.json` depends on `@stainless-api/docs`), the
   import report names the [migration guide](#6-migration) path.

## 5. Competitor comparison: what stainlex does better or simpler

| Against | Stainlex |
|---|---|
| Stainless | No closed `@stainless/sdk-json` and no API key. The `.md` twins cover guides too. Every link respects `base`, so Tiger Data's href post-processor is unnecessary. Real `metadata.version` and `install` come from the release state, where chamelaion needed an `override` because the file loader defaults to `0.0.1` (`chamelaion astro.config.ts:142`, cited, not quoted) |
| Fern, Mintlify | Per-language SDK pages: signatures and types, not only snippets. Neither has them (comparison matrix). Self-hosted, with no account. The site is a plain Astro project, so the exit cost is zero |
| Speakeasy | Writes the same `x-codeSamples`, and also hosts the site. One snippet source for the site and for third-party tools |
| Docusaurus plugin | The same "files you own" stance, but the reference is regenerated data, not committed MDX, so pull requests are not drowned in generated diffs |
| Scalar, Redocly, ReadMe, GitBook | No SaaS. F36 feeds each of them if the user stays on them |

## 6. Migration

All importers are M19's and write `stainlex.yml` (D166). M20 adds what the docs side needs.

- **Stainless SDK user, no docs site.** Add `targets.docs: { output_path: docs }`, then run `stainlex build`. If
  `openapi.code_samples` was set, setup adds `targets.openapi` (request 1), so the documented spec keeps flowing to
  their docs tool.
- **Stainless docs-platform site (Tiger Data, chamelaion).** Convert once, following
  `docs/guides/docs-site/from-stainless-docs.md` (task 1560):
  1. Set `targets.docs.output_path` to the site root. The build writes `src/stainlex/` and skips the scaffold files
     that already exist (`Docs/ScaffoldKept` Note, listing them).
  2. In `astro.config.ts`, replace `stainlessDocs({...})` with Starlight plus `stainlexDocs({ basePath })`.
     `apiReference.basePath`, `llmsTxt.disabled` and the Starlight pass-through keys map one to one. The guide's
     table covers every option in `loadStlDocsConfig.ts` / `loadPluginConfig.ts` (docs-stainless research page).
  3. Remove `@stainless-api/*` and `@stainless/sdk-json` from `package.json`.

  Guides under `src/content/docs/` are already Starlight content and stay as they are. MDX that uses Stainless's
  `mintlify-compat` components needs the M21 shims. The verify step after `astro build` fails if the site does not
  call `stainlexDocs()`, with the exact edit as its `detail`. Swapping only `generateSDKJSON` inside a kept
  `@stainless-api/docs` site is described in the guide as UNCONFIRMED and unsupported (U-4). It would keep installing
  the unlicensed package.
- **Mintlify, ReadMe, Redocly, bump.sh, GitBook user.** Keep the platform. Set `openapi.code_samples: <provider>` and
  `targets.openapi`. Their pages show stainlex snippets (F36). The decorated file replaces Stainless's hosted
  documented-spec URL, so the user commits or hosts it. Moving the content is M21.
- **A team that wants no SDK pages.** The guide names `starlight-openapi` over the decorated spec as the alternative
  (D220 option e).
- **Fern user.** `docs.yml` stays listed, not imported (from-fern §2). Content conversion is M21. Snippets flow through
  `x-codeSamples` to any docs tool now.
- **Speakeasy user.** `codeSamples` in `workflow.yaml` maps to `openapi.code_samples: x-codeSamples` (M19). The
  overlay output is M21.

## 7. Least-brain-work check (P11)

- **Zero-config default.** `targets.docs: { output_path: docs }` is the whole config:
  - the title comes from `organization.name`;
  - the languages are every enabled target plus HTTP;
  - search, twins and `llms.txt` are on;
  - `basePath` is `/api`.
- **One command per job.** `stainlex build` produces a deployable `dist/`, `stainlex docs` runs the dev loop, and the
  deploy is the host's own. There is no `docs init`, `docs build` or `docs deploy`.
- **Errors say what to do next.** Every diagnostic in appendix D has a `detail` naming the edit or command. For
  example, `Docs/IntegrationMissing` gives the two lines to add to `astro.config.mjs`.
  `Docs/DependencyOutdated` gives the exact `npm install astro@… @astrojs/starlight@…`.
- **Every key justified or cut.** One new key, `targets.docs`; the cuts are in §4. One new command (`docs`), justified
  as a different job: a long-running dev loop. One integration option set, `{ basePath, llmsTxt }`, each mirroring a
  Stainless option a pinned customer sets.

## 8. M18 obligations

- **Refusal registry and support matrix.** `packages/targets/docs` exports `docsRefusalRegistry`, and
  `packages/targets/openapi` exports `openApiRefusalRegistry`. `tools/generate-support-matrix.mjs` gains their rows
  (appendix E): webhook-event pages (U-2), non-JSON example responses, and a second version.
- **Diagnostics with `detail`.** Appendix D: ten codes in the `Docs/*` family plus reuse of `Toolchain/NotFound` and
  `Unsupported/Skipped`.
- **`--skip-unsupported`.** A method that an SDK target skips has no snippet or decl for that language. The docs page
  for that language becomes the "not available" page, with one `Docs/LanguagePageNotAvailable` Note per language,
  carrying the count. Without the flag, the SDK target fails as today, and docs is unaffected.
- **Shared field order.** Parameter and response trees come in `schema-property-order.constant.ts` order, from S4. The
  runtime never re-sorts them.
- **R56.** The docs and OpenAPI targets import only `@stainlex/sdk-model` and `@stainlex/writer-kit`. They read the
  SDK model and `context.sdkJson`, and never `@stainlex/config`. `tools/check-file-placement.mjs` already enforces this.
- **Deterministic and offline.** The generator's files are byte-identical across runs:
  - `sdk.json` has sorted keys, two-space indents and a trailing LF;
  - the runtime is copied byte for byte;
  - the scaffold is a constant plus the project name.
  
  The check sets `ASTRO_TELEMETRY_DISABLED=1`, so Astro never phones home (P8). The `dist/` that `astro build` writes is
  outside the P3 claim. The check is online only to install packages on first
  use. Specs fake the process runner; e2e uses the CI-seeded cache (task 1541).
- **Hosted-name guard.** S7, M8 726's one list in `tools/check-no-hosted-stainless.mjs`. A spec scans the generated
  tree and `dist/` with that list. Bare `stainless.com` stays allowed, as M8 rules.

## 9. Evidence

Every Stainless shape above cites a pin as `repo@commit:path:line`. Tiger Data is quoted only as file:line facts, and
chamelaion only as citations. Facts the pins do not hold:
- The docs-platform pin includes only `packages/stl-starlight/src/`. The integration's `plugin/` and `stl-docs/`
  folders (`llms.ts`, `markdown.ts`, `loadPluginConfig.ts`) are therefore cited from the
  [docs-stainless](../../03-competitor-reference/docs-stainless.md) research page until task 1540 widens the pin.
  These are U-1 to U-3.
- Starlight and Astro API facts (`StarlightPage`, plugin `config:setup`, `injectRoute`, Pagefind filters, `entry.body`)
  are not Stainless shapes. Spike task 1541 confirms them against the pinned versions, Astro `^7.4.13` and Starlight
  `^0.43.1` (`Tiger-Data-Docs@693632de:package.json:31,37`).

Appendix F has the U-rows. Castiron output is not used.

## 10. Acceptance criteria and proof

The fixtures are petstore-v3, Spotify and Honcho (`test/fixtures/openapi/<name>/`). Each gets a docs config at
`test/fixtures/docs/<name>/stainlex.yml` with TypeScript, Python, Go, `docs` and `openapi`, plus the CLI when M10 has
landed.

1. **`astro build` passes** on the generated site for all three fixtures, with no network (F45 acceptance 1):
   - the package cache is seeded in CI with `actions/cache`, keyed by OS and the `docsSiteDependencies` hash; it is
     never committed;
   - `ASTRO_TELEMETRY_DISABLED=1` is set;
   - "no network" is asserted with a deny-all proxy environment, not assumed;
   - there is no `sharp` in the scaffold, so the cache holds no native per-OS binary.
2. **Every endpoint has a page.** For every method in the SDK model and every language in `docs.languages`, the route
   from `generateRoute` exists in `dist/`, either as the method page or as the "not available" page under
   `--skip-unsupported`. Each resource has its overview. The count is asserted from the model, not from SDKJSON.
3. **Every page has a `.md` twin**, and `llms.txt` lists every guide and every reference route, or only resources above
   the threshold (F45 acceptance 2). A unit test covers the threshold.
4. **Every code sample compiles or parses.**
   - TypeScript `tsc`, Python `pyright` and Go `go build` + `go vet` run against the generated SDKs, through S6.
   - CLI samples are checked by M10's renderer check.
   - curl samples run through `bash -n`.
   - PowerShell samples go through the PowerShell parser when `pwsh` is present, with a `Toolchain/NotFound` Warning
     when it is not.
5. **`x-stainless-examples`** shows the hand-written request and response (F45 acceptance 3; a petstore operation in
   the fixture).
6. **Determinism.** Two builds give byte-identical generated files. `sdk.json` is byte-identical for the same inputs
   (F45 acceptance 4).
7. **No Stainless dependency.** No generated file, `package.json` entry or `dist/` file names `@stainless/sdk-json`,
   `@stainless-api/docs` or a hosted Stainless host (F45 acceptance 5).
8. **P5.**
   - A user guide and an edited `astro.config.mjs` survive a rebuild and a `stainlex docs` regeneration.
   - Under `--integrate`, the scaffold paths are protected after the first commit.
9. **`base`.** With `base: '/docs'`, a link checker finds no broken internal link in `dist/`.
10. **F36 acceptance 1–5 and F32 acceptance 1–3**, as unit and process specs on the OpenAPI target.

**Done and verified** means:
- tasks 1564–1567 are green on a lane tip, on all three fixtures;
- the determinism compare and the existing goldens are unchanged;
- the proof page `m20-docs-proof-v1.md` records each criterion with its spec and commit, as M18's proof does.

## 11. Risks

- **M8 v2 timing.** The seams are reconciled (S0–S7 map to M8 717, 718, 720, 721, 726 and 734). M20's critical path
  waits on 734, 718 and 720.
- **Astro/Starlight churn.** The versions are pinned in the scaffold. `Docs/DependencyOutdated` names the upgrade.
  The spike (1541) catches API drift before any runtime work starts.
- **Check time.** `astro build` for Spotify runs over every page in every language. The heavy proof lanes are capped
  (plan §Lanes).
- **No rollback of the docs check.** A failing `astro build` leaves the new `src/stainlex/` in place (D226). The site
  is under git, so the user reverts there.
