---
id: F44
title: Language server
status: specified
area: platform
phase: 4
depends_on: [F2, F4, F5, F42]
stainless_keys: []
---

# F44 — Language server

**Area: platform · Phase 3 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is a **Language Server Protocol server** that brings stainlex's diagnostics and
config-to-spec navigation into any LSP editor — VS Code, Cursor, Neovim and others — while the user edits
the config and the OpenAPI spec. It runs the same pipeline as the CLI and adds no behaviour of its own
([P8](../01-principles/principles.md)); the Studio's editor uses it too ([F43](f43-studio.md)).

**Must do**
- **Start and activation.** `stainlex lsp --stdio`. It activates in a folder containing
  `.stainless/workspace.json`, whose directory is the workspace root, and serves the YAML and JSON files
  named there ([language server docs](https://www.stainless.com/docs/tools/stainless-language-server/)).
  Reading the Stainless workspace file unchanged keeps a migrated repo working in the editor
  ([P1](../01-principles/principles.md), [F2](f02-config-file.md)).
- **Features**, each as Stainless's language server provided:
  - **Diagnostics** on the config and the spec as the user types, with the same codes, severities and
    locations as `stainlex lint` ([F4](f04-diagnostics.md)).
  - **Go to definition and find references** from a config entry (an endpoint, a model's
    `openapi_uri`) to the spec, and back.
  - **Completion** of config keys, endpoints (`get /accounts/{id}`) and schema names.
  - **Code actions:** apply a diagnostic's suggested fix; and **ignore**, which adds an entry to
    `diagnostics.ignored` with a reason, as P6 requires ([P6](../01-principles/principles.md)).
  - **Code lenses** in the spec on operations and schemas the config uses.
  - **Live transformed spec**: a virtual document showing the spec after `openapi.transforms`
    ([F5](f05-openapi-transforms.md)).
- **Schema.** The JSON schema for `stainless.yml` / `stainlex.yml` ships inside stainlex, so YAML editors
  validate offline instead of fetching `app.stainless.com/config.schema.json` ([F2](f02-config-file.md)).
- **Editors.** A VS Code extension published to the VS Code Marketplace and Open VSX, and setup notes
  for Neovim and other LSP clients.
- **Performance.** Diagnostics update incrementally; a large spec does not block typing. The target is
  diagnostics within one second of a keystroke on a 2,000-operation spec (a stainlex goal, not a
  Stainless figure).

**Stainless behaviour honoured**
- Activation, diagnostics, go-to-definition, references, completion, autofix and ignore actions, code
  lenses and the live transformed spec, from the
  [language server docs](https://www.stainless.com/docs/tools/stainless-language-server/).
- Hover and rename are not mentioned there (**UNCONFIRMED** whether Stainless offered them). Stainlex
  does not add them in v1.
- References: [platform workflow](../03-stainless-reference/platform-workflow.md).

**Out of scope**
- Editing generated SDK code; ordinary language tooling covers that.

**Evidence**
- https://www.stainless.com/docs/tools/stainless-language-server/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/workspace/, retrieved 2026-10-28.
- Notes: [raw 06 §17](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §1](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. Opening a migrated repo with `.stainless/workspace.json` in VS Code shows the same diagnostics as
   `stainlex lint`, with no network access.
2. Go-to-definition on `endpoint: get /accounts/{id}` opens that operation in the spec.
3. The ignore action on a Warning adds a `diagnostics.ignored` entry with a reason placeholder, and the
   Warning disappears.
4. Completion inside `methods:` offers every unconfigured endpoint in the spec.

---

**Depends on:** [F2](f02-config-file.md), [F4](f04-diagnostics.md), [F5](f05-openapi-transforms.md),
[F42](f42-stainlex-cli.md)
**Applies:** [P1, P6, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
