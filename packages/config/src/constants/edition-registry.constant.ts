import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { EditionSwitch } from '../enums/edition-switch.enum.js';
import type { IEditionDefinition } from '../interfaces/i-edition-definition.js';
import type { IEditionSwitchDefinition } from '../interfaces/i-edition-switch-definition.js';

/** The `scope` of an edition written at the top of `stainless.yml`, as opposed to a target name. */
export const topLevelEditionScope = 'topLevel';

/**
 * What each edition switch changes and which features honour it, keyed by the switch so no switch
 * can be left out (F3's registry table, "Owner" column; rulings G11, G43, G49 and G51).
 *
 * @remarks
 * - A switch no feature honours yet raises `Config/NotYetHonoured` naming its features while it is on
 *   (`EditionService.reportUnhonouredSwitches`), rather than building output that silently ignores
 *   the edition. `unionVariantNameFromTitle` is honoured by F7's union variant naming (M1a task 15),
 *   `normalizerV2` by F7's normalizers (M1a task 17), and `perEndpointSecurity` by F11's
 *   per-endpoint credential selection (M2a protocol tasks 42 and 43), `typescriptPnpm` by F21's
 *   default package manager (M2c task 107), and `goNullableMapItems` by F23 (M5b task 444): the
 *   Go model carries the resolved `nullable_map_items`, and the Go writer refuses the map and nullable
 *   shapes it would change (`GoTypeService`), so no written output differs yet. `goDefaultRequestTimeout`
 *   is honoured by F23 too: the Go writer sets the client's timeout in `DefaultClientOptions`.
 * - `normalizerV2` has a caveat: Stainless documents only some of what V2 changes, so while it is on
 *   one `Config/NormalizerV2Unverified` Warning says undocumented differences may remain (D34). It
 *   replaces G49's Error for that switch.
 * - Every switch is an Error, by F2's tier rule (G49): each would change the output of a target
 *   stainlex is generating, so building without it is output that silently diverges (P2). A config
 *   on a recent edition fails `build` until each switch is opted out or honoured.
 * - A switch whose target is not generated (skipped, or not shipped), or a top-level switch when no
 *   target is generated, changes no output and is reported as a Note instead (G51).
 */
export const editionSwitchDefinitions: Readonly<Record<EditionSwitch, IEditionSwitchDefinition>> = {
  [EditionSwitch.perEndpointSecurity]: {
    behaviour: 'Per-endpoint security',
    features: 'F11',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: null,
  },
  [EditionSwitch.unionVariantNameFromTitle]: {
    behaviour: 'Union variant names that prefer the schema title',
    features: 'F7',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: null,
  },
  [EditionSwitch.normalizerV2]: {
    behaviour: 'The V2 normalizer',
    features: 'F7',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: {
      code: 'Config/NormalizerV2Unverified',
      consequence:
        'implements every documented difference from V1, but undocumented differences may remain',
    },
  },
  [EditionSwitch.typescriptPnpm]: {
    behaviour: 'pnpm as the default package manager',
    features: 'F21',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: null,
  },
  [EditionSwitch.goNullableMapItems]: {
    behaviour: 'Pointers for nullable map and array items',
    features: 'F23',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: null,
  },
  [EditionSwitch.goDefaultRequestTimeout]: {
    behaviour: 'A default request timeout',
    features: 'F23',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: null,
  },
  [EditionSwitch.pythonUv]: {
    behaviour: 'uv as the default package manager',
    features: 'F22',
    severity: DiagnosticSeverity.error,
    isHonoured: true,
    caveat: null,
  },
};

/**
 * Every edition stainlex knows, as one table: the edition, the behaviours it switches on, and the
 * key that opts out of them (F3).
 *
 * @remarks
 * - A new edition is one new row, here and nowhere else (P9). Features read a switch through
 *   `EditionService.isSwitchOn` and never compare dates, so no other file changes.
 * - Rows of one scope are listed **oldest first**. `EditionService` takes an edition's age from its
 *   position, so an edition includes every switch of the rows above it in the same scope. The
 *   first row of a scope is what a missing edition resolves to: the oldest, never the newest, so a
 *   project that never wrote an edition keeps the behaviour it was generated with.
 * - Source: F3's registry table, which cites Stainless's editions reference (S10), TypeScript (S17)
 *   and Python (S16) pages.
 * - `typescript.2025-10-10` lists `yarn` and `npm` as opt-out values: the switch is "pnpm is the
 *   default package manager", and naming any other manager means the default is not in use.
 * - `python.2025-11-20` switches on the Rye to uv change (`pythonUv`), owned by F22. The SDK model
 *   resolves `useUv` from it, and F39 reads that: PyPI trusted publishing needs uv
 *   (`Publish/OidcRequiresUv`, M6 task 580).
 * - `isVerified` is false only for the three later Go editions: the editions reference lists them
 *   but no source says all they change (D38), so using one raises `Config/UnverifiedEdition`. An
 *   initial edition changes nothing, so it is verified. `go.2026-2-3` and `go.2026-03-10` list no
 *   switch and no opt-out, so they behave as `go.2025-10-08`. `go.2026-04-15` switches on
 *   `goNullableMapItems`, the one change the editions reference documents for it. No Stainless Go
 *   edition changes a default timeout: Go has no default request timeout (F23).
 * - `go.2027-01-01` is the first edition stainlex defines: dated after Stainless's last and never a date
 *   it published (F3). It switches on `goDefaultRequestTimeout` (F20 acceptance 4). A project gets it only by
 *   naming it; `init` names it for a new project, as it names every scope's newest verified edition.
 */
export const editionRegistry: readonly IEditionDefinition[] = [
  {
    edition: '2025-10-08',
    scope: topLevelEditionScope,
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: '2025-10-10',
    scope: topLevelEditionScope,
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: '2026-01-30',
    scope: topLevelEditionScope,
    switchesOn: [EditionSwitch.perEndpointSecurity],
    optOutKeyPath: 'settings.per_endpoint_security',
    optOutValues: [false],
    isVerified: true,
  },
  {
    edition: '2026-02-23',
    scope: topLevelEditionScope,
    switchesOn: [EditionSwitch.unionVariantNameFromTitle],
    optOutKeyPath: 'prefer_title_over_refnames',
    optOutValues: [false],
    isVerified: true,
  },
  {
    edition: '2026-05-06',
    scope: topLevelEditionScope,
    switchesOn: [EditionSwitch.normalizerV2],
    optOutKeyPath: 'settings.normalizer',
    optOutValues: ['v1'],
    isVerified: true,
  },
  {
    edition: 'typescript.2025-10-08',
    scope: 'typescript',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'typescript.2025-10-10',
    scope: 'typescript',
    switchesOn: [EditionSwitch.typescriptPnpm],
    optOutKeyPath: 'targets.typescript.options.package_manager',
    optOutValues: ['yarn', 'npm'],
    isVerified: true,
  },
  {
    edition: 'python.2025-10-08',
    scope: 'python',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'python.2025-11-20',
    scope: 'python',
    switchesOn: [EditionSwitch.pythonUv],
    optOutKeyPath: 'targets.python.options.use_uv',
    optOutValues: [false],
    isVerified: true,
  },
  {
    edition: 'node.2025-10-08',
    scope: 'node',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'go.2025-10-08',
    scope: 'go',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'go.2026-2-3',
    scope: 'go',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: false,
  },
  {
    edition: 'go.2026-03-10',
    scope: 'go',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: false,
  },
  {
    edition: 'go.2026-04-15',
    scope: 'go',
    switchesOn: [EditionSwitch.goNullableMapItems],
    optOutKeyPath: 'targets.go.options.nullable_map_items',
    optOutValues: [false],
    isVerified: false,
  },
  {
    edition: 'go.2027-01-01',
    scope: 'go',
    switchesOn: [EditionSwitch.goDefaultRequestTimeout],
    optOutKeyPath: 'targets.go.options.default_request_timeout',
    optOutValues: [false],
    isVerified: true,
  },
  {
    edition: 'java.2025-10-08',
    scope: 'java',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'kotlin.2025-10-08',
    scope: 'kotlin',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'ruby.2025-10-08',
    scope: 'ruby',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'php.2025-10-08',
    scope: 'php',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'csharp.2025-10-08',
    scope: 'csharp',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'terraform.2025-10-08',
    scope: 'terraform',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'cli.2025-10-08',
    scope: 'cli',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'openapi.2025-10-08',
    scope: 'openapi',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
  {
    edition: 'sql.2025-12-08',
    scope: 'sql',
    switchesOn: [],
    optOutKeyPath: null,
    optOutValues: [],
    isVerified: true,
  },
];
