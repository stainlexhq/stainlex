---
id: F2
title: Config file and JSON schema
status: built
area: core
phase: 1
depends_on: []
stainless_keys: [".stainless/workspace.json", stainless-workspace.json, organization, settings]
---

# F2 — Config file and JSON schema

**Area: core · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. Its config, `stainlex.yml`, has the format
of a `stainless.yml`. This feature finds, loads and validates the config file and the workspace file. It also
publishes a JSON schema, so that editors validate and autocomplete the config with no stainlex-specific
plugin. Every other feature reads its keys through the validated config object this feature produces.

The config's top-level keys are each owned by the feature that honours them. For example, `pagination`
belongs to [F13](f13-pagination.md). The full key → feature table is the
[key mapping](../04-migration/key-mapping.md). F2 owns only the file, its discovery and its validation.

**Must do**
- **One config file: `stainlex.yml`** (D166, D180; it replaces "accept both filenames", D5).
  - Its format is `stainless.yml`'s, plus stainlex's own keys. A valid `stainless.yml` is a valid `stainlex.yml`.
  - Stainless files with no `stainlex.yml` stop the run: Fatal `Migration/NotMigrated`, whose message and fix name `stainlex init`.
  - A Stainless file beside `stainlex.yml` is the Error `Migration/LeftoverStainlessFile`. It is never read.
  - A path the user names (`--config`, `stainless_config`) is read whatever its name. A Stainless name raises
    `Migration/NotMigrated` at Warning. With `--config`, the project's Stainless workspace file is then read too, so
    a project that has not moved yet keeps building.
  - The finding gives the command that moves the file: `stainlex init`, or `stainlex init --config <file>` for a config
    `init` would not find from the current directory.
  - A Stainless name whose file has moved is the error `configFileMoved` (exit `2`), which gives the new path.
  - YAML and JSON are both accepted.
- **Discovery order** (first match wins). Each step is reported at Note level in verbose output:
  1. An explicit `--config` path.
  2. The workspace file's `stainless_config` entry.
  3. `stainlex.yml` in the current directory.
- **Workspace file.**
  - Read `.stainlex/workspace.json`. Search upward from the current directory. `stainlex init` moves
    `.stainless/workspace.json` and the legacy `stainless-workspace.json` there.
  - Honour its keys `project`, `openapi_spec`, `stainless_config` and `targets.<name>.output_path`.
  - Resolve every path relative to the workspace file, not to the current directory.
  - `project` names a Stainless cloud project. Stainlex has no projects (P8), so it parses the key and
    ignores it with a Note.
  - **Stainlex addition** (not Stainless behaviour): the file may carry `generator_version`
    ([F3](f03-editions.md)).
  - Without any workspace file, fall back to `openapi.yml` or `openapi.json`, and to `stainlex.yml`, in the
    current directory.
- **A past revision may still be Stainless's.** The base side of `diff` and `preview` is read with the
  Stainless names as a fallback and no finding, because a revision from before the move holds nothing else. A
  `--config` that names `stainlex.yml` finds the `stainless.yml` of that base, else the one config the importer's
  catalogue finds there. A revision with no config is `revisionConfigNotFound` (exit `2`).
- **Validate the config against a published JSON schema**, and do it before any generation work starts.
  - The schema covers every documented `stainless.yml` key, plus stainlex additions marked as such.
  - Every violation is a `Config/*` diagnostic with the YAML line and column and the key path.
  - The schema is versioned with the generator. Its URL is local-first: it ships inside the package, and
    `stainlex schema` prints it.
- **Honour the `$schema` modeline.**
  - A first-line comment `# yaml-language-server: $schema=<url>` is preserved untouched.
  - When the URL points at Stainless (`app.stainless.com/config.schema.json`, or the older
    `app.stainlessapi.com/config-internal.schema.json`), the language server
    ([F44](f44-language-server.md)) maps it to the bundled stainlex schema. The Stainless URL no longer
    resolves.
- **Never drop a key silently (P1).**
  - A documented Stainless key that stainlex does not yet honour raises the stainlex code
    `Config/NotYetHonoured`, naming the key, the owning feature and its phase. Severity has three tiers:
    - **Warning** when the key's effect was never documented by Stainless, e.g.
      `client_settings.response_headers` ([D22](../06-decisions/decision-log-phase-1.md)). The build continues; output parity catches any
      real difference.
    - **Warning** when the key enables a whole target whose writer has not shipped. The target is
      skipped and every other target still builds, so an unchanged `stainless.yml` keeps producing
      the targets stainlex supports (P1).
    - **Note** when the key changes the published OpenAPI spec, not the SDK: `openapi.code_samples` and
      `openapi.code_sample_languages` (M18 task 1375, [F36](f36-code-samples.md)). The build continues.
    - **Error** when the key would change the output of a target stainlex *is* generating, so the build
      fails rather than silently diverging from Stainless output (P2).
    - **Note** otherwise.
  - An unknown key raises `Config/UndocumentedKey` as a **Warning**, not an Error, naming the nearest
    documented key. It is probably a typo, but the live machine schema is gone and the only recovered
    copy is a 2026-05-17 capture ([D16](../06-decisions/decision-log.md)), so a real customer file may
    legitimately contain keys that are valid but undocumented. Under the default `fail_on: error`
    ([F4](f04-diagnostics.md)) such a file still builds, and the Warning keeps it from being silent.
  - A renamed key raises Stainless's `Config/Deprecated` (Note).
- **Required keys** ([D21](../06-decisions/decision-log-phase-1.md)).
  - Only `organization.name` is required, plus `package_name` for each enabled target.
  - The 2026-05-17 schema capture also required `environments`, `resources` and `readme`. Stainlex fills
    in documented defaults when they are missing and raises a Note, so it never rejects a config
    Stainless accepted ([config reference](../03-stainless-reference/config-reference.md),
    [D16](../06-decisions/decision-log.md)).
- **Hash the config** for `.stats.yml` `config_hash` ([F34](f34-readme-and-repo-scaffolding.md)).
  - The hash is computed over the file bytes as read.
  - It is MD5 over those raw bytes, in 32 hex characters ([D24](../06-decisions/decision-log-phase-1.md)).
- **Load deterministically (P3).**
  - Map order is source order.
  - Environment variables are never interpolated into the config.
  - The parsed config object is immutable once validated.

**Stainless behaviour honoured**
- The Stainless reference example begins with the `yaml-language-server` `$schema` modeline. The machine
  schema at `app.stainless.com/config.schema.json` returned HTTP 522 on every attempt
  ([raw 01](../99-method/raw/01-config-schema.md)); a Wayback capture dated 2026-05-17 was recovered and
  is cited as [S] in the [config reference](../03-stainless-reference/config-reference.md).
- The workspace file: `.stainless/workspace.json` (or legacy `stainless-workspace.json`) with
  `project`, `openapi_spec`, `stainless_config` and `targets.*.output_path`, searched upward. Paths are
  relative to the file. The fallback is `openapi.yml`/`openapi.json` and `*.stainless.yml` in the current
  directory (S14).
- `Config/Deprecated` (Note) and `Config/OpenAPIReferenceInvalid` (Error) are documented codes (S9).
- Reference pages: [config reference](../03-stainless-reference/config-reference.md),
  [platform workflow](../03-stainless-reference/platform-workflow.md).

**Beyond Stainless**
- The schema is bundled and works offline. Stainless's hosted schema is gone.
- Unknown-key warnings with a suggested correction. Stainless's behaviour on unknown keys is
  UNCONFIRMED.

**Out of scope**
- Semantics of individual keys. Each owning feature defines those.
- Upgrading old keys automatically. That is [F46](f46-stainless-migration.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S14: https://www.stainless.com/docs/reference/workspace/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- Config reference and modeline: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28
  ([raw 01 §1](../99-method/raw/01-config-schema.md)).

**Acceptance**
1. A real customer `stainless.yml`, unchanged and with its Stainless `$schema` modeline, passes schema
   validation with zero Errors. Every documented key it contains is either honoured or reported by
   `Config/NotYetHonoured` naming its feature.
2. `stainlex build` run from a subdirectory finds `.stainlex/workspace.json` two levels up and resolves
   `openapi_spec: ../api/openapi.yml` relative to the workspace file.
3. A misspelled `client_setings:` produces one `Config/UndocumentedKey` Warning at its line, suggesting
   `client_settings`.
4. VS Code with only the YAML extension shows schema completion for `client_settings.opts.*.read_env`.

**M1a status** (2026-11-02, `built`). Every acceptance criterion has a passing test named
`f2-acceptance-N`: 1 on 17 real public configs and the every-key synthetic config (config plan
task 4), 2 at workspace discovery, 3 at the unhonoured-key report, and 4 on the bundled schema, since
the completion itself is the editor's ([M1 design §12](../07-implementation/phase-1/m1-design-v1.md)).
The config plan built the rest of the page: the typed schema (R3), located diagnostics (R13) and the
discovery Warnings and Notes (R14). Two items on this page belong to other features: mapping the
Stainless `$schema` URL to the bundled schema is the language server's ([F44](f44-language-server.md),
phase 3), and the `targets.node` alias lands with [F21](f21-typescript.md) in M2 (R17). The M0 note
below is kept as history.

**M0 status** (2026-10-29, `in-progress`). Rulings R*n* are in
`.superpowers/sdd/m0-foundations-plan-v1/progress.md`, G*n* in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`.
- **Built:** discovery, the workspace file's `openapi_spec`, `stainless_config` and
  `targets.<name>.output_path`, schema validation of the keys M0 honours, `Config/UndocumentedKey`, the
  key-ownership registry and `Config/NotYetHonoured`. The schema checks only the keys M0 models; whether
  any other key is documented is decided by the registry, never by the schema (R3).
- **Located diagnostics, one exception.** An unparsable config, and an unparsable, invalid or
  unreadable workspace file, are a `UserGeneratedFatalError` at the parser's line and column (the start
  of the file when the parser names none), and the run exits `1` (R13, built in M1a). A workspace file
  is read as strict JSON, so a trailing comma is a Fatal even though YAML would accept it. A missing or
  unreadable config, such as a directory, stays the `configFileNotFound` exception (exit `2`).
- **Discovery refuses an overlapping output path.** A `targets.<name>.output_path` that is or contains
  the workspace file's directory, the config, a spec, the current or home directory, or a filesystem
  root is `outputPathOverlap` (exit `2`), so `lint` raises it too (G48). See the M0 contract on
  [F42](f42-stainlex-cli.md).
- **Built in M1a** (R14): `Migration/HostedServiceKey` for `project`, `Config/UndocumentedKey` for a
  `generator_version` outside `.stainlex/workspace.json`, and the `Config/DiscoveryStep` Notes under
  `--verbose`. The `targets.node` alias to `typescript` lands with [F21](f21-typescript.md) in M2,
  and the hash is settled by D24.
- **The Error tier** applies when the key would change a target that is both enabled and shipped,
  following "a target stainlex *is* generating" above, not merely any enabled target (R16).
- **`targets.node`** is treated as an unshipped target in M0: a Warning, and the target is skipped.
  Its alias to `typescript`, with `Migration/DeprecatedTarget`, lands with
  [F21](f21-typescript.md) in M2 (R17).

---

**Depends on:** none · **Used by:** every feature that reads config
**Applies:** [P1, P3, P6, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Status note, 2026-11-07 (M2c task 103).** The M0 treatment of `targets.node` above has been replaced:
`targets.node` is no longer an unshipped target that is skipped with a Warning. It is now read as
`targets.typescript` with `Migration/DeprecatedTarget`, as the [F21](f21-typescript.md) status note of
the same date describes.

**Status note, 2026-12-24 (M18 task 1376, rulings R41 and R44).** A key under `targets.<t>` belongs to
target `<t>` at any depth, so only `<t>`'s output can make it an Error. Under `build --target`, a target
that is enabled and shipped but not selected is not generated in that run: its config keys, its edition
switches and the spec extensions its feature owns (F23's Go, F29's Terraform) are Notes, as for a target
that is not generated. Without `--target` every verdict is unchanged. The selection narrows only the
verdicts: the targets that drive output (media types, README example fit, naming overrides) stay every
enabled and shipped target, so a selected target's output is byte for byte a full build's (D110).
Tested: `unhonoured-key-report.service.spec.ts`, `core.module.spec.ts`.

**Note, 2026-12-25 (M19 tasks 1501, 1533; D166, D180): only `stainlex.yml` is discovered.** The Must do above is
rewritten; before 0.4.0, `stainless.yml`, `*.stainless.yml` and the Stainless workspace files were read as they
were, and two configs side by side were Fatal `Migration/AmbiguousConfigFile`. That code is now raised only where
stainlex must choose between Stainless files: `init`, `workspace init` and a past revision.
`Config/WorkspaceFileShadowed` is retired, because `Migration/LeftoverStainlessFile` covers it. A leftover above the
folder that holds `.stainlex/` is not reported: it belongs to another project. The user's side is
[Upgrade to stainlex 0.4](../../docs/cli/upgrade-to-0.4.md).
