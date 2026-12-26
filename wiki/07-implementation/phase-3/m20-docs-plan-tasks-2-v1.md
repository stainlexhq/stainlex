---
title: M20 docs site plan (v1), tasks 2 — runtime, writer, check, command, OpenAPI target, user docs, proof, seam implementations (1548–1573)
version: 1
status: draft 2026-12-24
milestone: M20
---

# M20 docs site plan, tasks 2

These are the task briefs 1548–1573 of the [M20 plan](m20-docs-plan-v1.md) for **stainlex**, the open-source SDK
generator with the full functionality of Stainless and native `stainless.yml` migration. The global constraints,
review focus and lanes are on the plan page. Sections are cited from the [design](m20-docs-design-v1.md) and its
[appendix](m20-docs-design-appendix-v1.md).

## Runtime (`packages/targets/docs/runtime/`)

### Task 1548: `stainlexDocs()`, routes and sidebar (L)
- **Files.** `runtime/index.ts`, the integration and Starlight plugin (appendix C.1). `runtime/lib/routes.ts`
  follows Stainless's route rules (`docs-ui/src/routing.ts:124-145, 187-208`): HTTP unprefixed, and
  `resources/…/subresources/…/methods/…`. `runtime/lib/languages.ts` holds the language labels
  (`routing.ts:35-48`, paraphrased). `runtime/lib/sidebar.ts` builds the group and the `stainlex:api` placeholder.
- **Tests.**
  - Unit specs on `routes.ts`, the Stainless route cases from `routing.ts`, written fresh:
    - `it('puts http pages at the base path')`;
    - `it('routes a subresource method')`;
  - `it('places the API group at the placeholder')`;
  - `it('prefixes every link with BASE_URL')`;
  - a runtime type-check with the pinned Astro, from the 1541 cache.
- **Commit:** `feat(docs): add the stainlexDocs integration and reference routes`. **Depends on:** 1541.
  **Waits on:** D223, U-6.
- **Note 2026-12-25 (from the M8 lane E review, M-6).** M8 writes client methods under a `$client` resource, so
  docs-ui's walk gives them the slug `resources/$client/...` (UNCONFIRMED: Stainless's client-method path); settle
  it here. docs-search's `generateIndex` reads `resource[language].{Name, QualifiedName}` (DP `indexer.ts:131-135`),
  which `ISdkJsonResource` lacks, so resources are not indexed until this milestone adds the per-language resource
  data. `snippetResponses.http[path].default` is `[]` (the SDK model holds no spec response example), so a generated
  default snippet shows no response. The CLI target needs a snippet source once `target-cli` writes snippets.

### Task 1549: the page components (L)
- **Note (2026-12-25, lane L5 review, binding):** descriptions come from the user's spec. Raw HTML in them is sanitised to a short
  list of safe tags, with no scripts, event handlers, styles or `javascript:` links; a test renders a hostile spec.
- **Files.** `runtime/routes/reference.astro` and `runtime/components/*.astro` (appendix C.2).
- **What they render.** Overviews, the method page (signature, parameter and response trees from `decls`, S4),
  snippets with tabs and copy, example responses, and the language switcher.
- **How.** Expressive Code's `<Code>` highlights the code. The page order follows Stainless's components
  (`overview.tsx:20-153`, `method.tsx:18-110`, `sdk.tsx:440-530`, `snippets.tsx:67-185`), written fresh. There is no
  client JavaScript beyond the copy button and the tabs.
- **Tests.**
  - Container-render specs (Astro's `experimental_AstroContainer`) on a petstore SDKJSON slice:
    - `it('renders the signature and trees in the shared field order')`;
    - `it('shows curl and PowerShell on the HTTP page')`;
    - `it('switches language on the same stainlessPath')`.
- **Commit:** `feat(docs): render resource and method reference pages`. **Depends on:** 1548, 1570. **Waits on:** D221.

### Task 1550: `.md` twins and `llms.txt` (M)
- **Files.** `runtime/routes/reference-markdown.ts`, `runtime/routes/llms-txt.ts`, `runtime/lib/markdown.ts`,
  `runtime/lib/llms.ts` and `runtime/lib/guide-twins.ts` (appendix C.3). Guide twins are built from the rendered HTML
  in `astro:build:done`. With `llmsTxt: false`, only `${basePath}/llms.txt` is served.
- **Tests.**
  - `it('prints a method page as Markdown with its snippets')`;
  - `it('converts an MDX guide from its HTML, with no import or JSX left')`;
  - `it('writes both slug.md and slug/index.md')`;
  - `it('keeps a twin another plugin already wrote')`;
  - `it('lists resources only above 2000 routes')` (U-1);
  - `it('serves only the reference llms.txt when llmsTxt is false')`;
  - `it('writes absolute links when site is set and a Base URL line otherwise')`.
- **Commit:** `feat(docs): serve a Markdown twin of every page and llms.txt`. **Depends on:** 1548. **Waits on:**
  D225.

### Task 1551: Pagefind filters and the language pre-filter, the "not available" page, custom examples (M)
- **Files.**
  - `components/MethodPage.astro` and `components/Overview.astro`: `data-pagefind-filter` and meta (appendix C.2);
  - `components/NotAvailable.astro`, which follows `sdk.tsx:531-545`;
  - `components/Snippets.astro` shows `custom:<name>` tabs and their `snippetResponses` (S5);
  - `components/Search.astro`, a Starlight `Search` override that pre-applies the current page's `language` filter,
    as Stainless's reference search did (`docs-search/src/form.tsx:26-32`). This item moved forward from M21 in the
    challenge round;
  - the `Docs/RouteCollision` check in `astro:config:done`.
- **Tests.**
  - `it('tags every reference page with language and kind')`;
  - `it('links a skipped method to the languages that have it')`;
  - `it('shows an x-stainless-examples request and response')` (F45 acceptance 3);
  - `it('pre-filters search to the current language')`;
  - `it('fails with Docs/RouteCollision for a guide under basePath')`.
- **Commit:** `feat(docs): add search filters, unavailable-language pages and custom examples`.
  **Depends on:** 1549, M8 721. **Waits on:** D224.

## Writer and check

### Task 1552: `DocsWriter.write` (M)
- **Files.** `packages/targets/docs/src/services/`:
  - `docs-site-file.service.ts`: `sdk.json` from `context.sdkJson`, with sorted keys, two-space indents and LF;
  - `docs-runtime-file.service.ts`: copies `runtime/` byte for byte;
  - `docs-scaffold-file.service.ts`: the seven scaffold files, `.gitattributes` included, with their `IScaffoldRule`s (appendix A), from
    `docs-site-dependencies.constant.ts`; the title comes from the model's organisation name.

  Delete the 1541 spike site.
- **Tests.**
  - `it('writes sdk.json byte-identically for the same model')`;
  - `it('marks every file outside src/stainlex as scaffold')`;
  - `it('writes no @stainless package into package.json')`.
- **Commit:** `feat(docs): write the SDKJSON, the runtime and the site scaffold`. **Depends on:** 1542, 1546, M8 718, M8 720.
  **Waits on:** D222.

### Task 1553: `verify.mjs`, the check commands and the diagnostics reader (M)
- **Files.**
  - `runtime/verify.mjs` (appendix C.4);
  - `DocsWriter.checkCommands` (appendix C.5): package-manager detection, the frozen-lockfile install, the step
    mapping (install and build are `test`, `verify.mjs` is `lint`), `ASTRO_TELEMETRY_DISABLED=1`, `--offline`, and
    the node `engines` floor;
  - `packages/targets/docs/src/services/docs-check-finding.service.ts`, which reads the JSON lines into
    `Docs/RouteMissing`, `Docs/IntegrationMissing`, `Docs/SnippetParseFailed` and `Docs/SiteBuildFailed`;
  - the F4 rows.
- **Tests.**
  - With a faked process runner:
    - `it('skips the check with Toolchain/NotFound when node is absent')`;
    - `it('reports Docs/SiteBuildFailed with the tail of the output')`;
  - on a fixture `dist/`: `it('reports Docs/IntegrationMissing when no reference route exists')`;
  - `it('reports a curl snippet that bash -n rejects')`;
  - `it('installs with the frozen lockfile')`;
  - `it('skips the site build under --skip-tests and still parses snippets')`;
  - `it('sets ASTRO_TELEMETRY_DISABLED for every step')`;
  - `it('warns Toolchain/NotFound under --offline with no node_modules')`.
- **Commit:** `feat(docs): check the built site and its HTTP samples`. **Depends on:** 1550, 1552. **Waits on:** D226.

### Task 1554: `Docs/ScaffoldKept` and `Docs/DependencyOutdated` (S)
- **Files.**
  - `packages/core/src/services/target-build.service.ts` collects the scaffold files that the writer kept, from
    `prepare`'s result, into one `Docs/ScaffoldKept` Note;
  - `docs-check-finding.service.ts` compares the site's `package.json` ranges with the runtime minimums before
    install;
  - the F4 rows.
- **Tests.**
  - `it('lists the kept scaffold files in one Note')`;
  - `it('names the install command when starlight is too old')`.
- **Commit:** `feat(docs): report kept scaffold files and outdated site dependencies`. **Depends on:** 1552.
  **Waits on:** D222.

### Task 1555: `stainlex docs` (M)
- **Files.**
  - `apps/cli/src/services/docs-command.service.ts`:
    - builds the docs target only;
    - runs `<pm> run dev` in its output path through the process-runner port;
    - rebuilds the docs target on each change to the config or spec files, reusing `lint --watch`'s watcher;
    - stops the dev server on exit;
  - registration and the command group in `cli-command-groups.constant.ts`;
  - `docs/cli/commands/docs.md`.
- **Errors.** Without `targets.docs`, it exits 2. Its message gives the one line to add.
- **Tests.**
  - `it('exits 2 with the line to add when targets.docs is absent')`;
  - `it('rebuilds src/stainlex on a spec change and leaves guides alone')`, with faked runner and watcher;
  - `cli-reference.spec.ts` updated.
- **Commit:** `feat(cli): add stainlex docs, the docs dev loop`. **Depends on:** 1552. **Waits on:** D226.

## OpenAPI target and code samples

### Task 1556: `@stainlex/target-openapi` (F32) (M)
- **Files.** `packages/targets/openapi/`, with `createOpenApiModule`, `OpenApiWriter` (appendix B) and
  `openApiRefusalRegistry`. It writes:
  - the input spec unchanged;
  - `openapi.with-transforms.yml` when transforms are set;
  - `openapi.with-code-samples.yml` when `code_samples` is set;
  - or exactly the `options.files.*.with` entries.

  YAML is written with sorted-stable key order. Register the target, the placement rules and the ship-assets entry.
- **Tests.**
  - `it('writes the three default files')`;
  - `it('writes only the custom files when options.files is set')` (F32 acceptance 2);
  - `it('writes byte-identical files twice')` (F32 acceptance 3).
- **Commit:** `feat(openapi): add the OpenAPI target`. **Depends on:** 1544, 1547, M8 720. **Waits on:** D229.

### Task 1557: `CodeSampleService` (F36) (M)
- **Files.** `packages/targets/openapi/src/services/code-sample.service.ts`:
  - normalises the provider names (`mintlify`, `redocly`, `bump.sh`, `gitbook` and `x-codeSamples` become
    `x-codeSamples`);
  - writes `x-codeSamples` `{lang, label, source}`, or `x-readme.samples-languages`, or `x-stainless-snippets`, from
    `sdkJson.snippets`;
  - applies `code_sample_languages`, with curl and PowerShell off by default and `http` from the skip/only list;
  - orders by language, then operation;
  - reads an input `x-code-samples` as `x-codeSamples`;
  - keeps a hand-written `x-stainless-snippets` entry verbatim (S5).
- **Tests.** F36 acceptance 1–4 as unit specs:
  - `it('writes one x-codeSamples entry per language on every configured operation')`;
  - `it('writes x-readme.samples-languages for readme')`;
  - `it('adds curl only when code_sample_languages turns it on')`;
  - `it('keeps a hand-written python snippet verbatim')`.
- **Commit:** `feat(openapi): write SDK code samples into the decorated spec`. **Depends on:** 1556, 1571, M8 721.
  **Waits on:** D221.

### Task 1558: the docs runtime and goldens pass M8 726's guard (S)
- **Files.** M8 v2 task 726 owns the one `hostedIdentifiers` list in `tools/check-no-hosted-stainless.mjs`, including
  `stldocs.app`, `@stainless/sdk-json` and `@stainless-api/docs`. M20 adds no identifier. This task only points the
  scan at `packages/targets/docs/runtime/`, `packages/targets/openapi/` and the docs goldens.
- **Tests.** `it('names no @stainless package or hosted host')` over the runtime tree and the docs goldens.
- **Commit:** `test(guard): scan the docs runtime and goldens for Stainless hosts`. **Depends on:** M8 726.

## User docs and wiki

### Task 1559: the `docs` command page and the docs-site guide (M)
- **Files.**
  - `docs/cli/commands/docs.md` (from 1555), finished;
  - `docs/guides/docs-site/index.md`, covering:
    - the zero-config start;
    - what stainlex owns and what is yours;
    - adding guides and the sidebar placeholder;
    - search and Algolia through `@astrojs/starlight-docsearch`;
    - `llms.txt` and the twins, including `${basePath}/llms.txt` in `starlight-llms-txt`'s `optionalLinks`;
    - `starlight-openapi` over the decorated spec, for a team that wants no SDK pages;
    - `--skip-unsupported` pages;
    - code samples for third-party tools;
  - the README docs table rows.
- **Tests.** The docs link check and `cli-readme.spec.ts`.
- **Commit:** `docs: document the generated docs site`. **Depends on:** 1555. **Waits on:** D222–D226.

### Task 1560: from Stainless docs, and five hosting guides (S)
- **Note (2026-12-25, R50, binding):** each hosting guide shows the redirect rule from `/api/node/*` to `/api/typescript/*`, because
  Stainless's docs platform also accepts `node` in the address.
- **Files.**
  - `docs/guides/docs-site/from-stainless-docs.md` (design §6): the option-by-option table of `stainlessDocs` and
    `apiReference` keys, from the research page, paraphrased; U-4 stated plainly; the decorated spec replaces
  Stainless's hosted documented-spec URL, so the user commits or hosts it;
  - `docs/guides/docs-site/hosting.md`, one section each for GitHub Pages with `withastro/action`, Cloudflare Pages,
    Netlify, Vercel, and a static bucket. Each covers `site`/`base`, cache headers and the build command.
- **Tests.** The docs link check.
- **Commit:** `docs: guide moving from Stainless docs and hosting the site`. **Depends on:** 1559. **Waits on:** D227,
  D229.

### Task 1561: the wiki notes (S)
- **Files.** Dated notes on:
  - [F45](../../02-spec/f45-docs-site.md): versions move to M21 (D228), and every page is twinned;
  - [F36](../../02-spec/f36-code-samples.md): honoured through `targets.openapi`;
  - [F32](../../02-spec/f32-openapi-target.md): built in M20.

  Also: the key-mapping rows for `targets.docs` (a stainlex-only key) and `targets.openapi`; the F4 catalogue
  regenerated; `docs/targets/support-matrix.md` regenerated. The release runbook gains the `docsSiteDependencies`
  bump line (task 1541). The index rows go to the controller.
- **Tests.** `python tools/verify-wiki.py`, run once with `timeout 900`.
- **Commit:** `docs(wiki): record the M20 docs site on F45, F36 and F32`. **Depends on:** 1546, 1556.
  **Waits on:** D228.

## Proof

### Task 1562: docs fixtures (S)
- **Files.** `test/fixtures/docs/{petstore-v3,spotify,honcho}/stainlex.yml`: the fixture spec, TypeScript, Python, Go,
  `docs` and `openapi` with `code_samples: mintlify`, and the CLI when M10 has landed. Petstore gains one
  `x-stainless-examples` operation through a transform in the fixture config, so the spec file stays unchanged. Add
  `NOTICE` rows.
- **Tests.** `it('loads each docs fixture with no Error')`.
- **Commit:** `test(docs): add docs fixtures for petstore-v3, Spotify and Honcho`. **Depends on:** 1547.

### Task 1563: goldens and determinism (M, heavy)
- **Files.**
  - `test/fixtures/docs/<name>/golden/`: the scaffold and `src/stainlex/sdk.json` per fixture. The runtime is
    compared by hash against `runtime/`;
  - the determinism tool lists the docs and OpenAPI targets.
- **Tests.**
  - `it('matches the docs golden for <fixture>')`;
  - the determinism compare: two builds, with byte-identical generated files (F45 acceptance 4).
- **Commit:** `test(docs): pin the generated docs tree and its determinism`. **Depends on:** 1552, 1562.

### Task 1564: e2e, the built site (L, heavy)
- **Files.** `test/e2e/m20-docs-site.e2e.spec.ts`. For each fixture:
  1. `stainlex build` installs from the CI-seeded cache, with a deny-all proxy environment and
   `ASTRO_TELEMETRY_DISABLED=1`, and makes no request (F45 acceptance 1).
  2. Assert from the **SDK model**, not SDKJSON, that every method has a route in every `docs.languages` language, and
     that every resource has its overview.
  3. Assert that every page has a `.md` twin, and that `llms.txt` lists every route (F45 acceptance 2).
  4. Rebuild with `base: '/docs'` and run a link checker over `dist/`.
  5. Grep `dist/`, the generated tree and `package.json` for the guard list (F45 acceptance 5).
- **Tests.**
  - `it('has a route for every model method in every language')`;
  - `it('finds no broken internal link with base /docs')`;
  - `it('names no @stainless package or hosted host')`.
- **Commit:** `test(docs): build the generated site for petstore, Spotify and Honcho`. **Depends on:** 1553, 1562.

### Task 1565: e2e, every sample compiles or parses (L, heavy)
- **Files.** `test/e2e/m20-snippets-compile.e2e.spec.ts`. For each fixture and each enabled SDK target, run that
  target's snippet check (S6):
  - `tsc` for TypeScript;
  - `pyright` for Python;
  - `go build` and `go vet` for Go;
  - M10's check for the CLI.

  Then run `verify.mjs`'s HTTP parse: `bash -n` for curl, and the PowerShell parser when `pwsh` is present. When it
  is absent, the run raises `Toolchain/NotFound`, asserted as a Warning. It uses the M18 seeded toolchain caches.
- **Tests.** `m20-snippets-compile`, one case per fixture and language. A sample that fails names the method.
- **Commit:** `test(docs): type-check and parse every generated sample`. **Depends on:** 1553, 1562, M8 717.

### Task 1566: e2e, user content survives (M)
- **Files.** `test/e2e/m20-docs-user-content.e2e.spec.ts`. Build once. Then add `src/content/docs/guides/start.mdx`,
  edit `astro.config.mjs` (title and an extra plugin line), and edit `package.json`. Rebuild, and run one
  `stainlex docs` regeneration with a faked dev server. Every user file must be byte-identical. Then repeat under
  `--integrate` in a scratch clone.
- **Tests.**
  - `it('keeps a user guide across stainlex docs rebuilds')`;
  - `it('keeps an edited astro.config.mjs under --integrate')`.
- **Commit:** `test(docs): prove the user's site files survive regeneration`. **Depends on:** 1555, 1543.

### Task 1567: F36 and F32 acceptance (M)
- **Files.** `test/e2e/m20-openapi-target.e2e.spec.ts`: on Honcho with `code_samples: mintlify`, the three files are
  written, and `openapi.with-code-samples.yml` has an `x-codeSamples` entry for every configured language on every
  configured operation (F32 acceptance 1, F36 acceptance 1). Every `x-codeSamples` source equals the SDKJSON
  `default` snippet (one source).
- **Tests.**
  - `it('writes identical samples to the site and the decorated spec')`;
  - F36 acceptance 5 through 1565's result.
- **Commit:** `test(openapi): prove the decorated spec and its code samples`. **Depends on:** 1557, 1562.

## Close

### Task 1568: the proof page and the release state (S)
- **Files.**
  - `wiki/07-implementation/phase-3/m20-docs-proof-v1.md`: each design §10 criterion, with its spec and commit, as
    `m18-python-go-gaps-proof-v1.md` does;
  - `DocsWriter` and `OpenApiWriter` `releaseState` move from `preview` to shipped;
  - F45, F36 and F32 statuses go on the spec index, through the controller.
- **Tests.** The release-state specs.
- **Commit:** `docs(wiki): record the M20 proof`. **Depends on:** 1564–1567.

### Task 1569: final review (S)
- **Do.** Run an opus final review of the integration branch against this plan's review focus 1–8 and design §8. Run
  the full gate alone with `--maxWorkers=2`, then `python tools/verify-wiki.py` once.
- **Commit:** none (fix commits only). **Depends on:** 1568.

## Seam implementations (added by the seam reconciliation, 2026-12-25)

### Task 1570: SDKJSON declaration writers for TypeScript, Python and Go (L, seam)
- **Files.** M8 v2 task 718 owns the port `ISdkJsonDeclarationWriter`, reached as
  `ILanguageProfile.declarationWriter`. This task writes one implementation per target, in each target's
  `src/services/`:
  - `typescript-declaration.writer.ts`, `python-declaration.writer.ts` and `go-declaration.writer.ts`;
  - each writes `decls[lang][stainlessPath]` for every method and model in the SDK model;
  - each `decls` entry holds the signature text and the parameter and response trees: name, type text, optional,
    nullable, deprecated, description, constraints and children, in `schema-property-order.constant.ts` order;
  - names and type text come from the target's own profile and naming services, the same ones that write the SDK, so
    the page matches the code.

  The CLI joins when M10 lands, as its own task in M10. The node set follows Stainless's per-language declaration
  unions as docs-ui consumes them (`docs-ui/src/languages/{typescript,python,go}.tsx`, MIT, read for shape only, and
  never `@stainless/sdk-json`'s `.d.ts`).
- **Tests.** For each language:
  - `it('writes the signature the SDK declares for <petstore method>')`, compared with the generated SDK's own
    declaration line;
  - `it('orders parameters in the shared field order')`;
  - `it('writes a nested response tree with nullable and deprecated flags')`;
  - an SDKJSON golden on petstore-v3.
- **Commit:** `feat(sdk-json): write per-language declarations for TypeScript, Python and Go`. **Depends on:** M8 718.
  **Waits on:** D221. One reviewer per language.
- **Note 2026-12-25 (from the M8 lane E review, M-6).** Until this task lands, `decls` is `{}` for every language, so
  docs-ui's SDK method page renders "not implemented" (DP `sdk.tsx:581-583`), and the docs-search projection falls back
  to `client.<config names>.<method>` for `qualified`. Each declaration should set `qualified` (the base declares it
  optional), which the projection and docs-search read.

### Task 1571: PowerShell HTTP snippets (M)
- **Files.** `packages/writer-kit/src/services/http-snippet.service.ts` gains `renderPowerShell(method)`, written
  beside M8's curl renderer:
  - `Invoke-RestMethod` with `-Method`, `-Uri`, a `-Headers` hashtable, and a `-Body` from `ConvertTo-Json -Depth 10`;
  - the same example values and auth header placeholders as the curl snippet.

  `SdkJsonService` writes it as `snippets['http.powershell']`, which settles M8 U-4 as written. The order of HTTP
  snippets is `http.curl`, then `http.powershell`.
- **Tests.**
  - `it('renders a JSON body with ConvertTo-Json')`;
  - `it('escapes a single quote in a path value')`;
  - `it('uses the same example values as curl')`;
  - a process spec parsing the petstore snippets with the PowerShell parser when `pwsh` is present, skipped with a
    note otherwise.
- **Commit:** `feat(writer-kit): render HTTP examples as PowerShell`. **Depends on:** M8 715–718. **Waits on:** D221.

### Task 1572: the HTTP declarations (M)
- **Added 2026-12-25 (ruling R59).** The HTTP page is the default page of every method, and it had no parameter or response tree: task 1570
  wrote declarations for the SDK languages only.
- **Files.** An `HttpDeclarationWriter` in `packages/sdk-json/src/services/` that implements the port `ISdkJsonDeclarationWriter` and writes
  `decls.http` for every method and model, from the SDK model.
- **Behaviour.**
  - Names are those on the wire, never an SDK's renamed ones. Type text is neutral: `string`, `number`, `array of Pet`, the values of an enum.
  - Parameters are grouped by place: path, query, header, body. The response tree starts at the raw response, before any unwrapping or paging.
  - The order, flags, constraints and children are those of task 1570. The docs components show it with no code of their own for HTTP.
- **Tests.**
  - `it('writes the wire name of a renamed parameter')`;
  - `it('groups parameters by place')`;
  - `it('writes the raw response of a paged and of an unwrapped method')`;
  - a recursive model ends;
  - the SDKJSON golden on petstore-v3, and one site build whose HTTP page shows both trees.
- **Note (2026-12-26).** The Markdown twins show the same trees and example responses as the page.
- **Commit:** `feat(sdk-json): write HTTP declarations`. **Depends on:** 1549, 1570.

### Task 1573: defaults and error responses (S)
- **Added 2026-12-26 (ruling R68)**, from the review of 1549: neither reached `sdk.json`, so no page could show them.
- **Behaviour.** SDKJSON carries the `default` of a parameter or property among its constraints, and each method's declared error responses
  (status, description, schema), as additive fields. The page and its Markdown twin show both. For an SDK language, each
  status names the exception class that the SDK raises.
- **Tests.** The petstore-v3 golden; a page test for a default, a 404 with a model, and a method with no declared error.
- **Commit:** `feat(sdk-json): write defaults and error responses`. **Depends on:** 1572.
