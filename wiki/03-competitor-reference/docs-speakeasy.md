---
title: Docs sites and code samples, Speakeasy
sources:
  - https://www.speakeasy.com/docs/sdk-docs/code-samples/generate-code-samples
  - https://www.speakeasy.com/docs/sdks/sdk-docs/integrations/scalar
  - https://www.speakeasy.com/openapi/guides/x-codesamples
  - https://www.speakeasy.com/blog/release-sdk-docs
  - https://www.speakeasy.com/blog/choosing-a-docs-vendor
  - https://www.mintlify.com/docs/integrations/sdks/speakeasy
  - https://github.com/speakeasy-api/openapi-generation
  - https://github.com/mistralai/client-python/tree/b53a00c8156b802392f86d12474ba4d1b4a78f38
  - https://buildwithfern.com/post/speakeasy-reviews-pricing-alternatives
  - https://adtmag.com/articles/2026/09/18/google-and-speakeasy-open-source-sdk-generator-after-vendor-shutdown.aspx
retrieved: 2026-12-24
---

# Docs sites and code samples, Speakeasy

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records how **Speakeasy** handles API docs, as competitor
research for phase 3 ([P11, P12](../01-principles/principles.md)). Stainlex's docs output is
[F45](../02-spec/f45-docs-site.md) and its code samples are [F36](../02-spec/f36-code-samples.md).
Matrix: [docs-comparison](docs-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted.

## Context

- **No hosted docs site.** Speakeasy has no docs-site product. It generates SDK code samples and hands
  them to partner docs vendors. Speakeasy's own vendor-comparison post says it partners with Mintlify
  and Scalar (https://www.speakeasy.com/blog/choosing-a-docs-vendor). A September 2026 Fern post says the
  same (competitor source, https://buildwithfern.com/post/speakeasy-reviews-pricing-alternatives).
- **Generator open-sourced.** On 2026-09-17 Speakeasy and Google published the generator under AGPL-3.0
  as `speakeasy-api/openapi-generation`, with commercial licences on request (GitHub API;
  https://adtmag.com/articles/2026/09/18/google-and-speakeasy-open-source-sdk-generator-after-vendor-shutdown.aspx).
  Whether that repo includes the code-samples generator is UNCONFIRMED.
- **Own docs repo archived.** `speakeasy-api/developer-docs` was archived on 2026-10-19, per a search
  summary (UNCONFIRMED).

## What it generates

1. **A code-samples overlay.** An OpenAPI Overlay that adds `x-codeSamples` (`lang`, `label`, `source`)
   to every operation, one entry per SDK language
   (https://www.speakeasy.com/docs/sdk-docs/code-samples/generate-code-samples).
2. **A combined spec URL.** When SDKs are generated in GitHub Actions and merged, Speakeasy publishes a
   spec with the samples applied, in its registry under a `*-with-code-samples` entry. Docs vendors import
   that URL (https://www.mintlify.com/docs/integrations/sdks/speakeasy).
3. **Markdown docs inside each SDK repo.** The SDK repo gets `docs/sdks/<resource>/README.md`, one page
   per method with a usage block, and `docs/models/*.md` and `docs/errors/*.md` per type. The SDK README
   links to them. Example: `mistralai/client-python@b53a00c8` has 1,795 files under `docs/`, such as
   `docs/errors/httpvalidationerror.md` (GitHub tree API). These are plain Markdown and render on GitHub,
   with no site.

## Setup and config

The samples are configured in `.speakeasy/workflow.yaml` under a target's `codeSamples`:

| Key | Meaning |
|---|---|
| `output` | Optional local file for the overlay, e.g. `codeSamples.yaml` |
| `registry.location` | Registry path the overlay is pushed to, `registry.speakeasy.com/<org>/<workspace>/<name>` |
| `blocking` | Whether a failure fails the run (default true) |
| `langOverride` | Forces the `lang` value on every sample |
| `labelOverride` | `omit: true` or `fixedValue` for the label |
| `style` | `standard` (default) or `readme`, the ReadMe shape |

- **Manual route.** `speakeasy generate codeSamples -s <spec> --langs <a>,<b> --out <overlay>`, then
  `speakeasy overlay apply` (https://www.speakeasy.com/openapi/guides/x-codesamples; flags summarised from
  a search result, exact names UNCONFIRMED).
- **Combined spec by hand.** List the spec under `sources.<name>.inputs` and each samples registry
  location under `sources.<name>.overlays`.

### Least-brain-work teardown (first live docs)

1. Generate an SDK with Speakeasy, from the dashboard or the CLI, in GitHub Actions.
2. Add `codeSamples` with a `registry.location` to the target.
3. Merge. Copy the `*-with-code-samples` combined spec URL from the dashboard's API Registry.
4. Paste it into a docs vendor: Mintlify's `openapi` in `docs.json`, Scalar's "Import URL", and so on.
5. That vendor's teardown then applies.

Concepts: workflow file, registry, overlay, combined spec. **Two vendors and two pipelines** before the
first live page; Fern's critique of Speakeasy makes this point.

## API reference features

These depend on the partner vendor. Speakeasy contributes only the `x-codeSamples` entries, which show
in the vendor's language switcher. The supported vendors named across Speakeasy pages are Scalar,
Mintlify, Bump.sh, Redocly and ReadMe. An older matrix omitted ReadMe; a later announcement added it
(https://www.speakeasy.com/blog/release-sdk-docs). Try-it, auth, search, guides, versioning and theming
all come from the vendor.

## llms.txt, `.md`, versioning, changelog

- The generated SDK `docs/` Markdown is effectively an `.md` reference per method, in the SDK repo.
- There is no docs-site `llms.txt`; that comes from the vendor.
- Changelogs are SDK release notes, not docs features.

## Hosting, licence and lock-in

- **No hosting.** The registry and the combined spec URL are hosted by Speakeasy.
- **Licence.** The generator is now AGPL-3.0; the registry and dashboard remain a service.
- **Lock-in.** Low on the docs side: the output is standard `x-codeSamples` in an OpenAPI document,
  readable by any vendor. The dependency is the hosted combined-spec URL, which can be replaced with a
  CI artefact.

## Migrating away

Replace the hosted combined spec with one produced in CI. Stainlex's F36 writes the same `x-codeSamples`
shape, and stainlex has an [OpenAPI target](../02-spec/f32-openapi-target.md) for the decorated spec.
The SDK-repo `docs/sdks/**` Markdown is Speakeasy-specific and is regenerated with the SDK.

## Relevance to stainlex

- `x-codeSamples` plus an Overlay is the industry-standard hand-off to docs vendors. Stainlex's F36
  could also emit an **Overlay** file (as Speakeasy does) beside the decorated spec, so users with their
  own spec pipeline can apply it. That would be an extra, not parity.
- Per-method Markdown in the SDK repo matches Stainless's `api.md` idea at a finer grain; no change is
  needed for parity.
