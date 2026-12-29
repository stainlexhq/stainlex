---
id: F45
title: Docs site and API reference
status: built
area: platform
phase: 3
depends_on: [F8, F20, F21, F22, F23, F24, F25, F26, F27, F28, F29, F30, F34, F36]
stainless_keys: [x-stainless-examples, x-stainless-examples.title, x-stainless-examples.request, x-stainless-examples.response]
stainlex_keys: [targets.docs]
---

# F45 — Docs site and API reference

**Area: platform · Phase 3 · Stainless parity: partial (reference, guides, search, Markdown pages; no hosted AI chat)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates a **documentation site** for the API: an API reference with every
endpoint shown in every SDK language plus raw HTTP, alongside hand-written guides. It also emits
**SDKJSON**, a machine-readable description of every SDK's public surface, which drives the reference and
is reusable by other tools (such as the [MCP server's](f31-mcp-server.md) docs search). The site is a
static build the user deploys anywhere ([P8](../01-principles/principles.md)).

**Must do**
- **SDKJSON.** For every enabled language and for HTTP, describe each resource, method and model:
  signature, parameter and return types, a usage snippet, example responses, and per-language package
  metadata (repo URL, install command, version). Stainlex produces SDKJSON **itself**, from the SDK model.
  - Stainless's offline SDKJSON loader depends on the `@stainless/sdk-json` npm package, which declares
    no licence and bundles a compiled, closed Stainless codegen worker
    ([npm](https://www.npmjs.com/package/@stainless/sdk-json)). Stainlex cannot use or redistribute it.
  - Stainlex's SDKJSON keeps the same top-level shape as that package's published type declarations
    (a spec containing resources, methods and models, with per-language declarations, snippets, README
    sections and metadata), so a site built for Stainless can read it. Exact field compatibility is
    **UNCONFIRMED** until tested against a real Stainless docs project.
- **The site.**
  - An API reference generated from SDKJSON, with a language switcher; HTTP/curl is always available.
  - Guides as Markdown or MDX from a `docs/` folder the user owns.
  - Every page also served as Markdown at its URL plus `.md`, and an `llms.txt` index generated at build
    time ([docs platform](https://www.stainless.com/docs/docs-platform/)). Whether Stainless generated
    `llms.txt` automatically is **UNCONFIRMED**; stainlex always does.
  - Static full-text search (Pagefind or equivalent) across guides and reference.
  - Output is a static directory, deployable to any static host.
- **Stack.** Stainless's docs platform was an Astro and Starlight project using the MIT-licensed
  `@stainless-api/docs` integration ([npm](https://www.npmjs.com/package/@stainless-api/docs)). Stainlex
  generates an Astro/Starlight site by default, because a migrated customer's forked docs repo already
  uses it; the choice of site generator is otherwise an implementation detail
  ([architecture v2](../07-implementation/architecture-v2.md)).
- **Custom examples.** `x-stainless-examples` (an object or an array, each with `title`, per-language
  `request` code and a `response`) adds hand-written examples to an endpoint's reference page
  ([extensions](https://www.stainless.com/docs/openapi/extensions/)).
- **Live development.** `stainlex preview --watch` ([F42](f42-stainlex-cli.md)) regenerates SDKJSON on
  each change; the site's own dev server picks it up.
- **Versions.** The reference can be built for several SDK versions (from tags) side by side.

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| Builds and hosting on `*.stldocs.app` | The user's static host, deployed from their CI |
| Docs repo in the `stainless-sdks` org | The user's own repo |
| Reference data fetched from the Stainless API with an API key | SDKJSON generated locally |
| Optional Algolia reference search configured by Stainless | Static search; Algolia remains possible by the user's own configuration |
| RAG AI chat widget | Not provided; any LLM feature is [D13](../06-decisions/decision-log.md) |

**Stainless behaviour honoured**
- Reference from SDKJSON with per-language signatures and curl, MDX guides, Pagefind search, `.md` per
  page, static self-hosting, and `x-stainless-examples`, from the sources above.
- Adopting an existing forked Stainless docs repo is covered as a migration step
  ([publishing handover](../04-migration/publishing-handover.md)); compatibility with every
  `stainlessDocs()` option is **UNCONFIRMED** and not promised.
- References: [docs platform](../03-stainless-reference/docs-platform.md),
  [OpenAPI extensions](../03-stainless-reference/openapi-extensions.md),
  [key mapping — extensions](../04-migration/key-mapping-extensions.md).

**SDKJSON beyond Stainless's shape** (M20 tasks 1572 and 1573; all additive, UNCONFIRMED against Stainless's own output)
- `decls.http` declares every method and model with the names on the wire. Parameters are grouped by place, and the
  response is the one the server sends, before an SDK unwraps or pages it.
- A declaration's `constraints` carry its `default`; a list or an object is written as JSON.
- A method's `errorResponses` lists each declared error with its status, description and the path of its body in
  `decls.http`. `metadata.<language>.errorClassNames` names the class the SDK raises, by status.
- A schema only an error or an unwrapped response reaches is typed when SDKJSON is built, never for an SDK build, and
  declared once at `(schema) <name>`; its uses name it in `schemaPath` (R76).
- In `decls.http`, a body and a response carry `mediaType`, a response its `status`, a field `readOnly` or `writeOnly`,
  and a parameter `parameterStyle` when its `style` and `explode` are not the default. `defaultJson` is a string default
  in quotes, in every language. Every `2xx` and `3xx` response has a row of its own, in spec order after the one the SDKs
  return, and a body that can be sent in several ways names the others in `otherMediaTypes`; an error names one. A body the SDK
  model cannot describe has a row that says so, after its own description, and no snippet.
- A method or model a target cannot write yet is missing from that language alone. One `Unsupported/Skipped` Warning per
  language names them and why (R80).

**Limits** (for the hosting guide, M20 task 1560)
- A resource's page holds all its models, about 6.5 KB of HTML each: 300 models in `$shared` make a page of about 2 MB.
- A link in a description that starts with `/` is put below the site's `base` on the HTML page. The Markdown twin keeps
  the description as the spec has it, so such a link needs a full URL to work there.
- Inside a request or a plain response, a schema that holds itself and is not a configured model shows `any` where it
  comes round again. Configure it as a model to see its fields.
- An XML body is shown as `file` with its media type, without its fields.

**Out of scope**
- An AI chat assistant on the site.
- Code samples inside third-party docs tools; that is [F36](f36-code-samples.md).

**Evidence**
- https://www.stainless.com/docs/docs-platform/ (and /quickstart/, /configuration/, /hosting-and-deploys/,
  /advanced/custom-sdk-json/), retrieved 2026-10-28.
- https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28.
- https://www.npmjs.com/package/@stainless-api/docs, retrieved 2026-10-28.
- https://www.npmjs.com/package/@stainless/sdk-json, retrieved 2026-10-28.
- Notes: [raw 06 §18–§19](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §6](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. With networking disabled, the docs build produces a static site whose reference covers every
   configured endpoint in every enabled language and HTTP.
2. Every page has a `.md` twin, and `llms.txt` lists the HTTP pages and each language's overview.
3. An endpoint with `x-stainless-examples` shows the hand-written request and response.
4. SDKJSON regenerated from the same inputs is byte-identical ([P3](../01-principles/principles.md)).
5. No file in the build depends on `@stainless/sdk-json` or contacts a Stainless endpoint.

**2026-12-25 (M8 task 726, D179): acceptance 5 is checked by one list.** The same `--sdk-output` list as [F31](f31-mcp-server.md) bans `@stainless/sdk-json`, `@stainless-api/docs` (which covers `docs-ui` and `docs-search`), `stldocs.app` and `api.stainless.com` in docs output. A user's own `@stainless-api/` package scope stays allowed.

**2026-12-26 (M20 task 1561): what M20 built, and what moved.** The text above is the target; this is the state.
- **Versions move to M21 (D228).** The site documents one SDK version, the one being built. Several versions side by side,
  under "Must do", is M21's. Stainless read only the first entry of its own `versions` option.
- **Every page is twinned (D225).** Guides and reference pages have a Markdown twin at `<address>.md` and
  `<address>/index.md`, where Stainless twinned the reference only. Guide twins are written by the site's build, so
  `stainlex docs` does not serve them. From 2,000 entries on, `llms.txt` lists resources without their methods, so
  acceptance 2 holds below that number.
- **Live development is `stainlex docs`** (D226), not `stainlex preview --watch`. The guides are in the site's own
  `src/content/docs/`, which the user owns.
- **Shipped by task 1568.** `stainlex build` writes and checks the site.
- **What a language can miss (R80).** A method a target cannot write yet is left out of that language alone. The whole
  language is missing only when the target cannot write its client or its package. Each has its `Unsupported/Skipped` Warning.
- **The command-line tool is not a language of the site yet.** A project with `targets.cli` gets no page or sample of its
  commands, so "every enabled language" in acceptance 1 means the SDK languages. SDKJSON needs the CLI's snippet source and a
  declaration writer first (the plan's note on task 1570). Open.
- User guides: [docs site](../../docs/guides/docs-site/index.md), [hosting](../../docs/guides/docs-site/hosting.md),
  [from Stainless docs](../../docs/guides/docs-site/from-stainless-docs.md).

---

**Depends on:** [F8](f08-openapi-extensions.md), [F20](f20-target-contract.md), [F21](f21-typescript.md),
[F22](f22-python.md), [F23](f23-go.md), [F24](f24-java.md), [F25](f25-kotlin.md), [F26](f26-ruby.md),
[F27](f27-php.md), [F28](f28-csharp.md), [F29](f29-terraform.md), [F30](f30-cli-target.md),
[F34](f34-readme-and-repo-scaffolding.md), [F36](f36-code-samples.md)
**Applies:** [P1, P3, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
