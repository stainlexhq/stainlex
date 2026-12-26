---
id: F32
title: OpenAPI target (decorated spec)
status: specified
area: target
phase: 5
depends_on: [F1, F5, F36, F37, F40]
stainless_keys: [targets.openapi, "targets.openapi.options.files.*", "targets.openapi.options.files.*.with"]
---

# F32 — OpenAPI target (decorated spec)

**Area: target · Phase 4 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless and reads an unchanged `stainless.yml`
natively. This feature writes **decorated copies of the OpenAPI spec** into their own repository: the
spec after `openapi.transforms` have run, and the spec with per-language code samples added. Docs tools
such as ReadMe, Mintlify or Redocly then read that file, so their pages show the same SDK snippets as the
SDKs' own docs.

**Must do**
- **Outputs.** By default, write up to three files on every build
  ([generate-repo docs](https://www.stainless.com/docs/openapi/generate-repo/)):
  - the input spec, unchanged (`openapi.json` or `openapi.yml`);
  - `openapi.with-transforms.yml`, when `openapi.transforms` is non-empty ([F5](f05-openapi-transforms.md));
  - `openapi.with-code-samples.yml`, when `openapi.code_samples` is set ([F36](f36-code-samples.md)).
- **Custom files.** `options.files.<filename>.with` is a list containing `code-samples`, `transforms` or
  both. Each entry writes one file with those decorations applied, replacing the defaults
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- **Repository.** Output goes to the target's own repo and branch model ([F37](f37-custom-code-preservation.md)).
  It has nothing to publish to a registry and needs no secrets.
- **Determinism.** Key order, formatting and sample order are stable, so an unchanged input produces no
  commit ([P3](../01-principles/principles.md)).
- **Delivery to docs tools.** The decorated spec is also written as a build artefact (the CLI's output
  directory, and the CI action's `documented_spec_path` output in [F40](f40-preview-builds-and-ci.md)),
  so a docs pipeline can read it without a repo.

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| A hosted, auto-updating "documented spec" URL on `app.stainless.com` ([docs integrations](https://www.stainless.com/docs/docs-integrations/)) | The file in the openapi target repo (a raw-file URL from the user's own Git host) or a CI artefact |
| Staging repo `stainless-sdks/<project>-openapi` | None; the user's own repo |

**Stainless behaviour honoured**
- `targets.openapi` and `options.files.*.with` as above. Like every target it also takes the shared keys
  (`production_repo`, `skip`, `keep_files`, `edition` `openapi.2025-10-08`), owned by
  [F37](f37-custom-code-preservation.md), [F20](f20-target-contract.md) and [F3](f03-editions.md).
- References: [OpenAPI target](../03-stainless-reference/targets/openapi.md),
  [docs platform](../03-stainless-reference/docs-platform.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).

**Out of scope**
- Choosing which samples and which docs tool format to write; that is [F36](f36-code-samples.md).
- Serving the spec over HTTP.

**Evidence**
- https://www.stainless.com/docs/openapi/generate-repo/, retrieved 2026-10-28.
- https://www.stainless.com/docs/docs-integrations/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- Notes: [raw 06 §12](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §6](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. With transforms and `code_samples: mintlify` configured, a build writes the input spec,
   `openapi.with-transforms.yml` and `openapi.with-code-samples.yml`, and the last contains `x-codeSamples`
   for every configured language.
2. `options.files: {docs.yml: {with: [code-samples, transforms]}}` writes only `docs.yml`, with both
   applied.
3. Two builds from the same inputs produce byte-identical files.

---

**2026-12-26 (M20 tasks 1556, 1557 and 1561): built in M20, as a preview.** `packages/targets/openapi` writes the three default
files, or exactly the entries of `options.files`. The input copy is byte for byte for UTF-8 input; the other files keep
the comments, order and digits of everything the transforms do not touch. A spec of several files is published as one
bundled file (`Docs/SpecBundled`). `openapi.with-code-samples.yml` has no transforms in it; ask for both with
`options.files`. Until task 1568 `build` skips the target with `Config/NotYetHonoured`, and no command writes the files. The
phase in the front matter stays until the target ships.

**Depends on:** [F1](f01-openapi-ingestion.md), [F5](f05-openapi-transforms.md), [F36](f36-code-samples.md),
[F37](f37-custom-code-preservation.md), [F40](f40-preview-builds-and-ci.md)
**Applies:** [P1, P3, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
