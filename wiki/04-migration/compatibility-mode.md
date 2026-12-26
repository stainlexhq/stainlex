---
title: Compatibility mode — reading stainless.yml as-is
sources:
  - https://www.stainless.com/docs/reference/config/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/reference/editions/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/reference/workspace/ (retrieved 2026-10-28)
  - ../99-method/raw/01-config-schema.md
  - ../99-method/raw/03-platform-and-workflow.md
  - ../99-method/raw/08-migration-research.md
---

# Compatibility mode — reading `stainless.yml` as-is

> **Note, 2026-12-25 (M19, D166, D180).** From 0.4.0 stainlex discovers only `stainlex.yml`, and `stainlex init`
> renames a `stainless.yml` to it once. The format did not change, so §2 to §6 still hold for the keys. The discovery
> rules in §1 and the advice in §7 are history: their notes say what replaced them.

Stainlex is an open-source SDK generator with the full functionality of Stainless, and it reads the keys of a
`stainless.yml` as Stainless defined them. **Compatibility mode** is the name for that behaviour. Every
documented key is either honoured or explicitly diagnosed, and nothing is silently dropped
([P1](../01-principles/principles.md), decision D5 in the [decision log](../06-decisions/decision-log.md)).
This page covers how stainlex:

- finds the config;
- treats the schema comment;
- resolves editions;
- handles keys it does not know;
- handles the deprecated `targets.node`;
- reports what it found, through `stainlex migrate`.

It also says whether a customer should rename the file. Compatibility mode is not a switch: it is simply
how stainlex reads config. The owning features are [F2](../02-spec/f02-config-file.md) (config file and
schema), [F3](../02-spec/f03-editions.md) (editions) and [F46](../02-spec/f46-stainless-migration.md)
(the migration command).

---

## 1. File discovery

**Superseded, 2026-12-25 (M19 tasks 1501, 1533).** Discovery is `--config`, then the `stainless_config` of
`.stainlex/workspace.json`, then `stainlex.yml` in the current directory ([F2](../02-spec/f02-config-file.md)).
Stainless files alone stop the run with `Migration/NotMigrated`; beside a `stainlex.yml` they are
`Migration/LeftoverStainlessFile`. Ruling R18 (two configs are ambiguous) is retired for a working tree. The rules
below are those of 0.3 and earlier. They still decide how the base revision of a `diff` is read.

Stainless tooling found its config in two ways. With a workspace file, it walked up the directory tree to
`.stainless/workspace.json`, or to the legacy `stainless-workspace.json`. Without one, it looked in the
current directory for `openapi.yml`/`openapi.json` and a `*.stainless.yml` file. Source:
https://www.stainless.com/docs/reference/workspace/, retrieved 2026-10-28
([raw 08 §5](../99-method/raw/08-migration-research.md)).

Stainlex resolves the spec and config in this order. The first rule that matches wins.

| # | Rule | Notes |
|---|---|---|
| 1 | `--config` / `--spec` flags | Always win. |
| 2 | Stainlex workspace file, found by walking up | Same keys as the Stainless one. Its file name is owned by [F2](../02-spec/f02-config-file.md). |
| 3 | `.stainless/workspace.json`, found by walking up | Read unchanged: `openapi_spec`, `stainless_config` and `targets.<name>.output_path`, all relative to the file. `project` names the hosted Stainless project; stainlex records it in the migration report and ignores it otherwise. |
| 4 | Legacy `stainless-workspace.json`, found by walking up | Same as rule 3. |
| 5 | Current directory: `stainlex.yml`, then `stainless.yml`, then exactly one `*.stainless.yml` | For the spec: `openapi.yml`, then `openapi.json`. |

**Ambiguity is fatal, never guessed** ([P6](../01-principles/principles.md)). If `stainlex.yml` and
`stainless.yml` sit side by side, or if there is more than one `*.stainless.yml` and no workspace file,
stainlex raises `Migration/AmbiguousConfigFile` (Fatal). The message lists every candidate and suggests
`--config` or a workspace file.

The **transformed spec is never an input**. Stainlex always reads the original spec and applies
`openapi.transforms` itself ([F5](../02-spec/f05-openapi-transforms.md)). The transformed spec exported
from Stainless is used only as a check during migration ([overview](overview.md)).

**Note (2026-12-06, M7 task 646): the discovery steps as coded** (`WorkspaceDiscoveryService`, task 611). The config
file is found in five steps, each a `ConfigDiscoveryStep` (the workspace-file walk order is as coded in `workspaceFileNames`, not separately tested) reported as a `Config/DiscoveryStep` Note under `--verbose`:
1. `--config`.
2. The workspace file's `stainless_config`, resolved against the workspace file's directory. The workspace file is
   found by walking up, in the order `.stainlex/workspace.json`, `.stainless/workspace.json`, then the legacy
   `stainless-workspace.json`. Its `project` is recorded in the migration report.
3. `stainlex.yml` in the current directory.
4. `stainless.yml` in the current directory.
5. The one `*.stainless.yml` in the current directory.

Steps 3 to 5 are one rule (the table's rule 5). Any two candidates among `stainlex.yml`, `stainless.yml` and
`*.stainless.yml` raise `Migration/AmbiguousConfigFile` (Fatal) naming all of them, so rules 3 and 4 never both
match; there is no precedence of `stainlex.yml` over `stainless.yml` (ruling R18, 2026-11-12). With no candidate the run
stops with a config-file-not-found error. The spec falls back to `openapi.yml`, then `openapi.json`, in the current
directory, with no Note.

---

## 2. The `$schema` comment

The Stainless reference example begins with a YAML language-server comment pointing at
`https://app.stainless.com/config.schema.json`. An older config was seen pointing at
`app.stainlessapi.com/config-internal.schema.json` ([raw 01 §1](../99-method/raw/01-config-schema.md)).
The first URL returned HTTP 522 on every attempt on 2026-10-28.

- **The comment is left in place.** Stainlex never edits comments in a migrated config. The generator
  ignores comments entirely, so the comment has no effect on output.
- **The language server substitutes stainlex's schema.** When the stainlex language server
  ([F44](../02-spec/f44-language-server.md)) sees either Stainless schema URL, it serves stainlex's
  bundled schema instead. Completion and validation keep working offline, without the dead URL.
- **Rewriting the comment is opt-in.** `stainlex migrate --write` offers to point the comment at
  stainlex's schema. It never makes that change on its own.
  *Note, 2026-12-25 (M19, D182):* the import now rewrites the comment to `https://stainlex.dev/schema/stainlex.json`.
  *Note, 2026-11-13 (M7 task 614):* this rewrite is deferred until stainlex's schema location is decided;
  `migrate --write` leaves the comment untouched and applies only the `targets.node` rename
  ([F46](../02-spec/f46-stainless-migration.md)).

Stainlex's schema is written from the documented keys and reconciled against the 2026-05-17 capture of
the Stainless machine schema, the newest available ([D16](../06-decisions/decision-log.md)).

---

## 3. Editions

Source: https://www.stainless.com/docs/reference/editions/, retrieved 2026-10-28
([raw 01 §3](../99-method/raw/01-config-schema.md)).

| Rule | Stainless behaviour | Stainlex behaviour |
|---|---|---|
| Top-level `edition` missing | The oldest edition, `2025-10-08`, applies | Same |
| Target `edition` missing | The oldest edition for that target applies | Same |
| Cascade | The top-level edition does not carry into targets | Same. There is no cascade. |
| Unknown value | Raises `Config/UnknownEdition` | Same code, raised as **Fatal**. Guessing an edition would change output. |
| Per-setting opt-outs | `settings.per_endpoint_security: false`, `settings.normalizer: v1`, `prefer_title_over_refnames: false` | Honoured. `prefer_title_over_refnames` is also honoured under `settings`, with `Migration/AmbiguousPlacement`. See the [config key map](key-mapping-config.md). |

Known top-level editions are `2025-10-08`, `2025-10-10`, `2026-01-30`, `2026-02-23` and `2026-05-06`.
Target editions seen in the sources include `typescript.2025-10-08`, `typescript.2025-10-10`,
`python.2025-11-20` and `go.2026-04-15` ([raw 02](../99-method/raw/02-sdk-runtime-and-targets.md)).
**UNCONFIRMED:** the full list of target editions. A target edition that stainlex does not know is
handled exactly like an unknown top-level edition.

**The trap this avoids.** New Stainless projects had `edition: 2025-10-10` written into their config,
while older projects often had no edition at all. A tool that silently applies the *newest* behaviour
to an edition-less config would, for example, switch on per-endpoint security or the V2 normalizer. Both
change the public surface. Stainlex applies the oldest behaviour, and the migration report prints the
**effective** edition of the config and of each target, so nothing about this is implicit
([P9](../01-principles/principles.md)).

---

## 4. Unknown and undocumented keys

Stainlex can only honour what is documented. The live Stainless machine schema is unreachable and the
only recovered copy is a capture dated 2026-05-17, so a real customer config may contain keys that neither
the documentation nor that capture mentions
([D16](../06-decisions/decision-log.md)).

| Situation | Diagnostic | Severity | What to do |
|---|---|---|---|
| A key that appears in no documented source | `Config/UndocumentedKey` | Warning | First, compare the stainlex output with the last Stainless build ([output parity](output-parity.md)). If the output matches, the key had no effect: suppress the diagnostic with a `reason`. If it differs, report the key so the right feature can take ownership of it. |
| An unknown `x-stainless-*` extension in the spec | `Config/UndocumentedKey` | Warning | Same. |
| A documented key whose owning feature has not shipped yet | `Config/NotYetHonoured` | Warning if it enables a target not yet shipped (target skipped, others build); Error if it changes a generated target's output; Note otherwise | Keep that target on its existing Stainless output until its phase ships. |
| A documented key with an ambiguous placement | `Migration/AmbiguousPlacement` | Note | Nothing. The note says which reading stainlex used. |

An undocumented key is a **Warning rather than an Error**. The documentation and the 2026-05-17 schema
capture are both incomplete, so a real customer file may hold a key that is valid but undocumented;
failing the build on it would block a migration for no proven reason. P1 is still met, because a Warning
is not silent: the report names every such key, and the parity comparison
([output parity](output-parity.md)) is what shows whether the key changed the public surface. Suppressing
the Warning in `diagnostics.ignored` requires a `reason`, which leaves a written record of the accepted
risk ([P6](../01-principles/principles.md)).

---

## 5. The deprecated `targets.node`

Stainless deprecated `targets.node` in favour of `targets.typescript`
([raw 01 §2](../99-method/raw/01-config-schema.md)). Stainlex handles it like this:

- **Read as `targets.typescript`.** It raises `Migration/DeprecatedTarget` (Warning). The output is
  identical to what the same keys produce under `typescript`.
- **Both present is rejected.** If `targets.node` and `targets.typescript` both appear, stainlex
  raises `Migration/DeprecatedTarget` at Fatal severity, because it cannot tell which one is meant.
- **`node` as a language name** in `skip`/`only` lists is read as `typescript`, without a diagnostic.
- **`stainlex migrate --write`** offers the rename. Skipping it is harmless.

**UNCONFIRMED:** whether Stainless's `node` target emitted anything different from `typescript` at the
same edition. Output parity against the last build settles this for each customer.

---

## 6. The migration report

`stainlex migrate` ([F46](../02-spec/f46-stainless-migration.md), CLI in
[F42](../02-spec/f42-stainlex-cli.md)) reads the config and the spec, applies the transforms, and writes a
report. By default it changes nothing. It exits non-zero if any Error or Fatal is present.

The report is Markdown for people, or JSON with `--format json` for CI. Its sections:

1. **Inputs**: the resolved file paths, how they were found (discovery rule number), the hosted
   `project` name the workspace file records (recorded, never used), how many `openapi.transforms` entries
   the config lists (a failing one is a finding), and the spec and config hashes. If the spec does not
   load, its hash is unknown and the rest is still reported.
2. **Editions**: the effective top-level edition and the effective edition of each target.
3. **Summary counts**: keys found, split into honoured, honoured (local), renamed, unsupported and
   undocumented; extensions found.
4. **Findings**: one row per diagnostic, with code, severity, location (file:line), key, owner and fix.
5. **Hosted services to replace**: derived from the config, and pointing to
   [publishing handover](publishing-handover.md).
6. **Next steps**: what to run next, normally `stainlex adopt` ([repo adoption](repo-adoption.md)).

### Example (abridged, for an illustrative config)

```text
stainlex migrate — report
Inputs
  config   ./stainless.yml            (rule 3: .stainless/workspace.json)
  spec     ./openapi.yml              transforms: 4 applied, 0 failed
  stainless project "acme" (recorded; not used)
Editions
  top-level        2026-01-30         (explicit)
  typescript       typescript.2025-10-08  (missing → oldest)
  python           python.2025-11-20  (explicit)
Summary
  config keys      214   honoured 209 · honoured (local) 3 · renamed 1 · undocumented 1
  extensions       57    honoured 57  (x-stainless-naming ×31, x-stainless-model ×18, …)
Findings
  Warning  Migration/DeprecatedTarget   stainless.yml:9    targets.node → targets.typescript (F21)
  Note     Migration/HostedServiceKey   stainless.yml:4    organization.upload_spec: spec copied into repo for local mock server (F35)
  Note     Migration/HostedServiceKey   stainless.yml:212  codeflow.publish_packages: release workflow publishes on merge (F39)
  Warning  Config/UndocumentedKey       stainless.yml:57   client_settings.legacy_flag — compare output, then suppress with a reason
Hosted services to replace (see publishing handover)
  stainless-app[bot] · staging repos · npm OIDC publisher · PyPI OIDC publisher · *.stldocs.app
Next
  settle 1 undocumented key (parity check), then run: stainlex adopt --target typescript --repo acme/acme-node
Result: PASSED with warnings (0 errors, 2 warnings)
```

`client_settings.legacy_flag` is a made-up key, included only to show how an undocumented key is
reported. It is not a real Stainless key.

---

## 7. Should the file be renamed to `stainlex.yml`?

**Superseded, 2026-12-25 (M19, D166).** Yes: `stainlex init` renames it, once, with `git mv`, so the file keeps its
history. Do it in a commit of its own, before the first stainlex build. A rollback to the exported Stainless state is
the undo `init` prints, or a `git revert`. The text below was the advice before 0.4.0.

**Not during migration.** Stainlex reads `stainless.yml` permanently; the name is never deprecated.
Keeping the name until the first stainlex release has passed [output parity](output-parity.md) has three
advantages:

- the config's git history stays continuous;
- every diff during migration shows the code changing, never the config;
- a rollback to the exported Stainless state stays trivial.

**Afterwards it is optional.** The rename is a plain `git mv` with no content change, followed by
updating the workspace file if it names the config. Discovery rule 5 checks `stainlex.yml` first, so
both names never need to coexist. In fact they must not: two config files are Fatal (§1). A team might
rename for clarity once Stainless is gone. Leaving the name as it is costs nothing.
