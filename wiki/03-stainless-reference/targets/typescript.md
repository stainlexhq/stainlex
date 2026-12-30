---
title: TypeScript target (and deprecated node target)
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/typescript/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/sdks/configure/websockets/
  - https://www.stainless.com/docs/design/runtime-request-validation/
  - https://www.stainless.com/changelog/products/typescript
  - https://www.stainless.com/changelog/typescript-sdk-generator-v2/
retrieved: 2026-10-28
---

# TypeScript target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `typescript` target (and the
deprecated `node` target it replaced) did, so stainlex's [F21](../../02-spec/f21-typescript.md) can match it.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [TS] | https://www.stainless.com/docs/sdks/typescript/ |
| [R] | https://www.stainless.com/docs/reference/config/ (TypeScript, MCP and Node sections) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [WS] | https://www.stainless.com/docs/sdks/configure/websockets/ |
| [V] | https://www.stainless.com/docs/design/runtime-request-validation/ |
| [CL] | https://www.stainless.com/changelog/products/typescript |
| [V2] | https://www.stainless.com/changelog/typescript-sdk-generator-v2/ |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) (README survey of openai-node, lithic-node) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- Stainless labelled TypeScript **fully supported** [TS].
- The current generator is "v2", released **2025-05-06**. It replaced `node-fetch` with the built-in
  `fetch`, removed every runtime dependency, dropped end-of-life Node versions (Node 16 is no longer
  supported) and made several breaking API changes [CL], [V2].
- The older `node` target is **deprecated** in favour of `typescript` [R]. See
  [the node target](#deprecated-node-target) below.
- Showcase repos named by Stainless: openai-node, anthropic-sdk-typescript, lithic-node,
  modern-treasury-node, turbopuffer-typescript [TS].

## Supported runtime versions

| Runtime | Support per [TS] |
|---|---|
| Node.js | 18+ LTS (Node 20+ recommended for TypeScript projects) |
| Deno | 1.28+ |
| Bun | 1.0+ |
| Cloudflare Workers, Vercel Edge Runtime | supported |
| Nitro | 2.6+ (older versions had export-map problems) |
| Browsers (Chrome, Firefox, Safari, Edge) | only when `options.browser.state` allows it |
| React Native | with polyfills for `URL`, `fetch` (streaming-capable) and `crypto.getRandomValues` |
| Jest | 28+, Node environment only (`jsdom` unsupported) |

- Compiler floor: `target` ES2015 or later, `lib` ES2018 or later, `moduleResolution` `bundler` or
  `NodeNext` [TS].
- Runtime type packages: `@types/node` ≥ 18.18.7, `@types/bun` ≥ 1.2.0, `@cloudflare/workers-types` [TS].
- TypeScript compiler version floor ≥ 4.9 was observed in generated READMEs, not stated by the docs
  [raw 02]. **UNCONFIRMED** as a generator guarantee.

## Language-specific API shape

- **Dependencies.** Zero runtime dependencies; HTTP goes through the platform `fetch` [TS], [V2].
- **Client.** A class constructed with an options object; options declared in `client_settings.opts`
  appear as camelCase constructor fields (e.g. `petStoreVersion`) [C].
- **Models.** Request and response types are type-level constructs (interfaces and discriminated
  unions), never runtime classes. Stainless chose this for bundle size, speed, forward compatibility and
  exhaustive `switch` checking, and because `instanceof` breaks with duplicate package copies [TS].
- **Property names.** JSON property names are kept exactly as the API sends them; there is no
  snake_case-to-camelCase mapping and no plan to add one [TS].
- **No runtime request validation.** Shape is checked by the type system only; value constraints are
  left to the API [V].
- **Streaming.** A method whose `streaming.param_discriminator` is set gets a `stream: true` overload; the
  result is async-iterable (`for await`) and also emits events such as `chunk` [S], [raw 02].
- **WebSockets** (early access, TypeScript and Python only). Generates a per-resource WebSocket class
  with an event-emitter API and typed `send`; separate Node (needs the `ws` package) and browser entry
  points. A browser client is generated only when the auth scheme works without custom headers [WS].
- **Raw responses.** `.asResponse()` and `.withResponse()` [raw 02].
- **Undocumented requests.** Generic `client.get` / `client.post` verbs [raw 02].
- **Custom HTTP client.** `fetch` and `fetchOptions` client options (proxies via undici, Bun or Deno)
  [raw 02].
- **Logging.** A `logLevel` option, a `<PREFIX>_LOG` environment variable and a pluggable logger (e.g.
  pino); auth headers are redacted at debug level [raw 02].
- **File uploads.** `toFile`, `File`, fetch `Response` and Node `ReadStream` are accepted [C], [raw 02].
- **Browser guard.** With `browser.state: dangerous_allow`, users must pass `dangerouslyAllowBrowser:
  true` [TS].
- **Tree shaking** (`options.enable_treeshaking: true`): the package ships both ESM (`.mjs`) and CJS
  output, a lightweight base class per resource, and a `tree-shakable` entry point exporting
  `createClient(...).withResources({...})` so bundlers can drop unused resources [TS].
  **Correction, 2026-11-12 (M5c task 507):** the pinned believe-typescript SDK has no `withResources`; the call is
  `createClient({ resources: [Characters, BaseLogo] })` (believe-typescript `src/tree-shakable.ts:29-31@e335bef`,
  [F21 status note](../../02-spec/f21-typescript-status.md)).
- **MCP server.** `options.mcp_server` adds a `packages/mcp-server` subpackage; see [MCP server](mcp.md) [R].
- Shared behaviour (retries, timeouts, errors, pagination, headers) is documented once in
  [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change | Opt-out |
|---|---|---|
| `typescript.2025-10-08` | Initial edition; used when the target has no `edition` [TS] | — |
| `typescript.2025-10-10` | Default package manager changes from yarn to pnpm [TS] | `options.package_manager: yarn` |

The top-level `edition` does not cascade into this target [E]. See [editions](../editions.md).

## `targets.typescript` keys

Source for every row: [R], unless stated. "—" means no default is documented.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.typescript.package_name` | string (required) | — | Import name and `package.json` name |
| `targets.typescript.edition` | `typescript.2025-10-10` \| `typescript.2025-10-08` \| string | oldest (`typescript.2025-10-08`) [E] | Target edition |
| `targets.typescript.readme_title` | string | — | README heading, rendered as `<Title> API Library` |
| `targets.typescript.production_repo` | string \| null | — | Linked production repo `org/repo`, optional `#branch` (default branch `main`) |
| `targets.typescript.screencast` | string | — | URL of an .mp4/.webm/.mov under 10 MB shown in the README |
| `targets.typescript.skip` | boolean | false | Skip generating this target |
| `targets.typescript.keep_files` | string[] | — | Repo-relative paths codegen must not delete |
| `targets.typescript.publish.npm` | boolean \| object (required) | — | Publish to npm |
| `targets.typescript.publish.npm.auth_method` | `access-token` \| `oidc` | `access-token` | npm auth: `NPM_TOKEN` secret or OIDC trusted publishing |
| `targets.typescript.publish.npm.release_environment` | string | — | GitHub environment for the npm publish workflow |
| `targets.typescript.publish.jsr` | boolean \| object | — | Publish to JSR |
| `targets.typescript.publish.jsr.package_name` | string (required in object form) | — | JSR package name, e.g. `@scope/name` |
| `targets.typescript.publish.jsr.use_access_token` | boolean | false (OIDC) | Use a `JSR_TOKEN` access token instead of GitHub OIDC |
| `targets.typescript.publish.jsr.release_environment` | string | — | GitHub environment for the JSR publish workflow |
| `targets.typescript.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra files uploaded to the GitHub Release after publishing |
| `targets.typescript.publish.release.branch` | string | — | Branch release-please targets for release PRs and the changelog |
| `targets.typescript.publish.release.prerelease` | boolean | — | Mark GitHub Releases as pre-releases |
| `targets.typescript.options.mcp_server` | boolean \| object | — | Generate the MCP server subpackage; subkeys on [MCP server](mcp.md) |
| `targets.typescript.options.browser.state` | `allow` \| `disallow` \| `dangerous_allow` | `disallow` for most SDKs per [TS]; the schema default is `allow` [SCH] (conflict, UNCONFIRMED which applied) | Whether the SDK runs in a browser |
| `targets.typescript.options.browser.message` | string | — | Error message thrown when browser use is blocked |
| `targets.typescript.options.browser.headers` | map string→string | — | Headers sent on requests made from a browser |
| `targets.typescript.options.node_migration.previous_version` | string | — | Version quoted in the generated node→typescript `MIGRATION.md` |
| `targets.typescript.options.node_migration.migrated_version` | string | — | New version quoted in that guide |
| `targets.typescript.options.enable_treeshaking` | boolean | — (off) | Emit tree-shakable output |
| `targets.typescript.options.package_manager` | `pnpm` \| `yarn` | per edition: yarn, then pnpm from `typescript.2025-10-10` [TS] | Package manager for install and build |

Notes:
- The TypeScript docs page also lists `npm` as a `package_manager` value in a comment, while the config
  reference enum allows only `pnpm` and `yarn` [TS], [R]. **UNCONFIRMED** whether `npm` was accepted.
- `TypeScript/NpmPackageNameNotValid` (error) rejects invalid npm names, and
  `TypeScript/PublishingWithoutOIDC` (warning) flags token-based publishing; see the
  [diagnostics catalogue](../diagnostics-catalogue.md).

## Deprecated `node` target

`targets.node` used the pre-v2 generator (`node-fetch`) [R], [TS]. Its keys were the shared ones
(`readme_title`, `production_repo`, `screencast`, `skip`, `keep_files`, `publish.github.release_assets`,
`publish.release.*`), plus [R]:

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.node.edition` | `node.2025-10-08` \| string | oldest | Target edition |
| `targets.node.package_name` | string (required) | — | Import and `package.json` name |
| `targets.node.publish.npm` | boolean (required) | — | Publish to npm (no object form, no OIDC) |
| `targets.node.publish.jsr` | boolean \| object | — | Same shape as the TypeScript JSR object |
| `targets.node.options.mcp_server` | boolean \| object | — | MCP subpackage |
| `targets.node.options.browser.state` / `.message` / `.headers` | as TypeScript | — | Browser guard |

**Migration path** documented by Stainless [TS]: resolve any open conflict PR; add a `typescript` target
with the same `package_name`, `production_repo: null`, `publish.npm: false` and `node_migration`
versions; build and review the generated `MIGRATION.md` in the new staging repo; then point the
`typescript` target at the production repo, enable npm publishing and remove `node` (never build with both
targets on the same `production_repo`). The release PR then carries a major bump if the SDK is past 1.0.

## Registry and secrets

- **npm, OIDC (recommended).** npm only allows trusted publishing on an existing package, so the first
  release is published by hand from `dist/`. Then a GitHub Actions trusted publisher is added on npm with
  workflow file `publish-npm.yml`, optionally restricted to the environment named in
  `codeflow.release_environment`, and `publish.npm.auth_method: oidc` is set [TS]. OIDC support shipped
  2026-01-05 [CL].
- **npm, token.** Secret `NPM_TOKEN` (classic Automation token, or a granular token with read/write; granular
  tokens expire after 90 days). Scoped packages need a granular token for the right org, and 2FA-on-publish
  must be off [TS].
- **JSR.** Default is GitHub OIDC: link the repo to the JSR package and allow unrestricted publishing so
  the Stainless app can publish. Alternative: secret `JSR_TOKEN` with `use_access_token: true` [TS].
- **Preview packages.** Any TypeScript build was installable from a `pkg.stainless.com` URL keyed by repo
  and git SHA (from 2025-04-24) [CL]. This was hosted and has no stainlex equivalent beyond local tarballs
  ([P8](../../01-principles/principles.md)).

Publishing mechanics shared by all targets: [repo and release](../repo-and-release.md).

## Stainlex owner

- Target: [F21 TypeScript target](../../02-spec/f21-typescript.md); MCP option: [F31](../../02-spec/f31-mcp-server.md).
- Shared runtime: [SDK runtime features](../sdk-runtime-features.md); keys:
  [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  publishing: [repo and release](../repo-and-release.md), [F39](../../02-spec/f39-publishing.md).

## Open items

- **UNCONFIRMED:** whether `package_manager: npm` was valid; the TypeScript compiler floor (4.9 observed
  only); exact `defaultHeaders` / `defaultQuery` client options (raw 02 gap).
- **Observed output.** The TypeScript shapes seen in public Stainless SDKs are on their own page,
  [TypeScript output observed](../typescript-output-observed.md). It covers enum widening, nested names,
  index signatures, empty objects, `allOf`, mixed-location requests, schemaless responses, page classes and
  auth headers, as researched on 2026-11-02.

**Status note, 2026-11-06 (M2a step 0).** The open item "exact `defaultHeaders` / `defaultQuery` client options"
is **resolved**: Anthropic's TypeScript SDK 0.85.0 has both as public client options
([evidence row 10](../typescript-output-observed.md#m2a-runtime-evidence-2026-11-06)). The other items above
stay open.
