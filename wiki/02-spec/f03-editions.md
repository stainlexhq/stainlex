---
id: F3
title: Editions and generator pinning
status: built
area: core
phase: 1
depends_on: [F2, F4]
stainless_keys: [edition, "targets.*.edition"]
---

# F3 — Editions and generator pinning

**Area: core · Phase 1 · Stainless parity: full · Generator pinning free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. An **edition** is a dated opt-in to a breaking change in generator defaults. This feature
resolves the top-level edition and each target's edition, then exposes the resulting behaviour switches
to every other stage. It also lets a project pin the exact generator version, so that a build is
reproducible (P3).

**Must do**
- **Resolve two independent editions** (glossary: *edition*):
  - The top-level `edition` governs how the config is interpreted.
  - Each `targets.<lang>.edition` (form `<lang>.<YYYY-MM-DD>`, e.g. `typescript.2025-10-10`) governs one
    target writer.
  - They never cascade. A target with no edition gets that target's **oldest** edition, never the
    top-level one.
- **A missing edition means the oldest**, `2025-10-08`, never the newest (P9).
  - `stainlex init` ([F9](f09-config-bootstrap.md)) writes the newest editions explicitly, so new
    projects start current.
- **An unknown edition is `Config/UnknownEdition` (Error).**
  - The message lists the valid editions for that scope.
  - A target edition with the wrong language prefix is the same Error.
- **Hold the edition registry as data.** There is one table: edition → list of behaviour switches → the
  key that opts out of each switch. Every feature reads a switch through that registry and never
  compares dates itself, so each switch is declared once.
- **Every switch has a per-setting opt-out**, owned by the feature whose behaviour it changes, and the
  opt-out always wins over the edition. The documented opt-outs are:

| Edition | Behaviour switched on | Opt-out | Owner |
|---|---|---|---|
| `2025-10-08` | Original behaviour (the default when `edition` is absent) | — | — |
| `2025-10-10` | No functional change. This was Stainless's default for new projects | — | — |
| `2026-01-30` | Per-endpoint security | `settings.per_endpoint_security: false` | [F11](f11-authentication.md) |
| `2026-02-23` | Union variant names prefer the schema `title` | top-level `prefer_title_over_refnames: false` | [F7](f07-models-and-naming.md) |
| `2026-05-06` | V2 normalizer | `settings.normalizer: v1` | [F7](f07-models-and-naming.md) |
| `typescript.2025-10-08` | Initial TypeScript edition | — | [F21](f21-typescript.md) |
| `typescript.2025-10-10` | Default package manager changes from yarn to pnpm | `targets.typescript.options.package_manager: yarn` | [F21](f21-typescript.md) |
| `python.2025-10-08` | Initial Python edition | — | [F22](f22-python.md) |
| `python.2025-11-20` | Default package manager changes from Rye to uv. This is a prerequisite for PyPI OIDC | `targets.python.options.use_uv: false` | [F22](f22-python.md) |
| `go.2027-01-01` (defined by stainlex) | Requests of the Go client time out after `client_settings.default_timeout`, else 60 s | `targets.go.options.default_request_timeout: false` | [F23](f23-go.md) |

- **Other target editions:**
  - Editions for Go (e.g. `go.2026-04-15`), Java, Kotlin, Ruby, PHP, C#, Terraform, CLI, OpenAPI and MCP
    exist, but their changes are UNCONFIRMED.
  - They must be recorded on [editions](../03-stainless-reference/editions.md) before the owning target
    ships.
  - Until then, stainlex accepts the edition string and emits a Warning naming the unverified edition.
    It does not reject the edition.
- **Report the resolved editions.**
  - Every build prints the resolved edition per scope and the active switches.
  - The preview diff ([F40](f40-preview-builds-and-ci.md)) shows an edition bump as its own change.
- **Generator pinning.**
  - A project can pin the exact stainlex version. A build under a different version stops with an Error
    before any output is written.
  - The pin lives outside `stainless.yml`, in the workspace file ([F2](f02-config-file.md)), as a
    **stainlex addition**: Stainless had no such key, because its generator version was pinned in the
    hosted Studio. The key is `generator_version` in `.stainlex/workspace.json`, a stainlex addition ([D18](../06-decisions/decision-log.md)).
  - The generator version used is also recorded in the generated commit's trailer, so any SDK commit can
    be traced to the generator that produced it.
- **Stainlex's own future editions** continue the dated scheme and never reuse a date Stainless
  published. Every new edition gets a row in the registry table, on its documentation page, with its
  opt-out.

**Stainless behaviour honoured**
- Five top-level editions, their changes and opt-outs, the oldest-by-default rule and the no-cascade rule
  (S10).
- The placement of `prefer_title_over_refnames` is **top-level**, per S10. This resolves raw 01's
  UNCONFIRMED placement.
- TypeScript editions come from S17. Python editions come from S16.
- `Config/UnknownEdition` is an Error (S9).
- Generator version pinning lived in the Studio Settings tab and was Enterprise-only. It was not a
  `stainless.yml` key ([raw 03 §1](../99-method/raw/03-platform-and-workflow.md)).
- Reference: [editions](../03-stainless-reference/editions.md),
  [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md).

**Beyond Stainless**
- Pinning is free and local (P10, [D6](../06-decisions/decision-log.md)). It also works without a hosted
  Settings page (P8).

**Out of scope**
- What each switch does. That is specified on the owning feature's page.
- Upgrading a project's editions automatically. `stainlex migrate` may suggest it ([F46](f46-stainless-migration.md)).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S10: https://www.stainless.com/docs/reference/editions/, retrieved 2026-10-28.
- S16: https://www.stainless.com/docs/sdks/python/, retrieved 2026-10-28.
- S17: https://www.stainless.com/docs/sdks/typescript/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- Pinning: https://www.stainless.com/docs/enterprise/pin-sdk-versions/, retrieved 2026-10-28.

**Acceptance**
1. A config with `edition: 2026-01-30` and no `targets.typescript.edition` resolves to per-endpoint
   security on, and to TypeScript edition `typescript.2025-10-08`, so yarn is the package manager.
2. `edition: 2026-05-06` plus `settings.normalizer: v1` produces output identical to `edition:
   2026-02-23` for a spec whose names v1 and v2 disagree on.
3. `edition: 2026-13-01` fails with `Config/UnknownEdition` listing the five valid dates.
4. A workspace pinned to version X, built with version Y, stops before writing any file.

**M1a status** (2026-11-02, `in-progress`). Acceptance 2, 3 and 4 pass as tests named
`f3-acceptance-N`, and so does the SDK-model half of acceptance 1 (per-endpoint security on,
`typescript.2025-10-08`). Its output half, yarn written as the package manager, is TypeScript output
that lands with [F21](f21-typescript.md) (config plan ruling F2), so F3 stays `in-progress` until then.

**2026-11-10 (M3 task 234): acceptance 1, output half.** `f3-acceptance-1-output`
(`packages/artefacts/src/services/sdk-edition-package-manager.acceptance.spec.ts`) builds `edition:
2026-01-30` with no `targets.typescript.edition` and checks the written SDK: `scripts/bootstrap` runs
`yarn install`, `scripts/lint` names no `pnpm`, and there is no `pnpm-workspace.yaml`. Yarn is the
`typescript.2025-10-08` default ([F21](f21-typescript.md), Package manager). The `status` is unchanged.

**M0 status** (2026-10-29, `in-progress`). Rulings G*n* are in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`, R*n* in
`.superpowers/sdd/m0-foundations-plan-v1/progress.md`.
- **Built:** the edition registry with every edition in the table above (R22), resolution by the oldest
  and no-cascade rules, the opt-outs, and `Config/UnknownEdition`. **M1a (built):** generator pinning
  (`Config/GeneratorVersionMismatch` stops `build` before the SDK model, writing nothing, as a null
  config does, G45) and the `--verbose` resolved-editions Note (`Config/EditionsResolved`). Acceptance 2
  is proven in the model plan, task 17.
- **`package_manager: npm`** also opts out of the pnpm switch: an explicit package manager overrides
  the edition default, though only `yarn` is documented (R21).
- **The Warning for an unverified edition** (`Config/UnverifiedEdition`) is built: the three later Go
  editions are known but their changes are UNCONFIRMED (D38), so using one warns at its key (R22).
- **`settings.normalizer`** accepts only the documented `v1`. Any other value is a
  `Config/SchemaViolation` until a real customer config shows otherwise (R23).
- **A switch no feature honours yet** raises `Config/NotYetHonoured` while it is on, naming its owner:
  pnpm [F21](f21-typescript.md) (G11, G43, G49). F11 honours per-endpoint security (M2a protocol tasks
  42 and 43, 2026-11-07). F7 honours union variant names (M1a task 15) and the V2 normalizer (M1a task 17). While V2 is on, one
  `Config/NormalizerV2Unverified` Warning at the edition key says undocumented differences may remain;
  it replaces G49's Error for that switch (D34). Acceptance 2 passes: `edition: 2026-05-06` with
  `settings.normalizer: v1` writes the same files as `2026-02-23`, apart from `.stats.yml`'s
  `config_hash`, which is the MD5 of a different config file.
  - It is an **Error** when the switch's target is being generated, following F2's tiers (G49), and a
    **Note** when it is not, because no generated output changes (G51).
  - The finding sits on the opt-out key when the config writes it, and otherwise on the edition key.
  - So a config on `edition: 2026-01-30` or later, or on `typescript.2025-10-10`, makes `build` exit
    `1` until each switch is opted out, rather than building output that silently ignores the
    edition.

---

**Depends on:** [F2](f02-config-file.md), [F4](f04-diagnostics.md)
**Applies:** [P3, P9, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 4 pass: `f3-acceptance-1` and `-3` (`edition.service.spec.ts`), `-2` (`normalizer.acceptance.spec.ts`), `-4` (`core.module.spec.ts`) and the output half `f3-acceptance-1-output` (task 234). Nothing the page owns is open.

**2026-11-13 (M6b task 580): the `pythonUv` switch.** The registry table's `python.2025-11-20` row (Rye to uv) is now the edition switch `pythonUv`, owned by [F22](f22-python.md): `EditionService.isSwitchOn(pythonUv, ...)` is true on `python.2025-11-20` or later unless `targets.python.options.use_uv: false` opts out. The SDK model resolves `IPythonTargetModel.useUv` from the config value, else from the switch, and [F39](f39-publishing.md) reads that: PyPI trusted publishing (`auth_method: oidc`) on an SDK that does not use uv raises `Publish/OidcRequiresUv`. The switch is honoured, so it raises no `Config/NotYetHonoured`.

**2027-01-01 (F20 acceptance 4, [D114](../06-decisions/decision-log-phase-2-close.md)): the first edition stainlex defines, `go.2027-01-01`.** The controller confirmed both names on 2027-01-01.
- **Naming.** The rule above is enough: `<target>.<date>`, dated after Stainless's last edition of that target, never a date
  Stainless published. It needs no marker of its own. The registry row and the table say who defined it.
- **Told apart from Stainless's.** By the table above, which marks each edition stainlex defines. No date is shared today:
  Stainless's last Go edition is `go.2026-04-15`. If Stainless ever published a date stainlex already uses, the file decides. In
  `stainlex.yml` the name keeps stainlex's meaning, because projects already rely on it. In an imported `stainless.yml` it means
  Stainless's: that edition gets a row of its own, named with the suffix `-stainless`, and the import writes that name.
  Nothing of this is built until such a date exists.
- **What it switches on.** One thing, `goDefaultRequestTimeout`. Like every edition it includes the older ones of its target, so
  `nullable_map_items` is on too; that changes no written output today ([F23](f23-go.md)).
- **Opt-out.** `targets.go.options.default_request_timeout: false`, a stainlex-only key (`stainlex_keys` of F23). `true` turns
  the timeout on under an older edition.
- **Who gets it.** A config that names no Go edition, or one of Stainless's four, builds the same bytes as before. Only a config
  that names `go.2027-01-01` changes. `stainlex init` writes the newest verified edition for a **new** project, as this page
  asks, so a new Go project names it from the start, in a line its owner sees and can change.
- **Tests.** `edition.service.spec.ts` (`f20-acceptance-4`, the opt-out, the config with no edition) and `auth-guess.service.spec.ts`.
