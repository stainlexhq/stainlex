import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { topLevelEditionScope } from '../constants/edition-registry.constant.js';
import type { EditionSwitch } from '../enums/edition-switch.enum.js';
import type { IEditionDefinition } from '../interfaces/i-edition-definition.js';
import type { IEditionSwitchCaveat } from '../interfaces/i-edition-switch-caveat.js';
import type { IEditionSwitchDefinition } from '../interfaces/i-edition-switch-definition.js';
import type { IEditionSwitchFindingContext } from '../interfaces/i-edition-switch-finding-context.js';

/**
 * Decides what an edition switch that is on is reported as (F3): `Config/NotYetHonoured` while no
 * feature honours it (rulings G11, G43, G49, G51), its caveat's Warning when it is honoured but
 * cannot be fully verified (D34), or nothing.
 *
 * @remarks
 * Driven by `editionSwitchDefinitions`, so how a switch is reported changes with its row, never
 * with code that names the switch.
 */
export class EditionSwitchDiagnosticService {
  /**
   * @param editionSwitchDefinitions - what each switch changes, which features honour it, and its
   *   caveat.
   */
  constructor(
    private readonly editionSwitchDefinitions: Readonly<
      Record<EditionSwitch, IEditionSwitchDefinition>
    >,
  ) {}

  /**
   * Builds the finding for one switch that is on.
   *
   * @param editionSwitch - the switch.
   * @param context - its registry row, the edition in force, the finding's key and whether
   *   generated output changes.
   * @returns `Config/NotYetHonoured` for an unhonoured switch, at its definition's severity when
   *   generated output changes and a Note otherwise; the caveat's Warning for an honoured switch
   *   with a caveat while generated output changes; `null` otherwise, since output that does not
   *   change has nothing to doubt.
   */
  buildSwitchDiagnostic(
    editionSwitch: EditionSwitch,
    context: IEditionSwitchFindingContext,
  ): IDiagnostic | null {
    const switchDefinition = this.editionSwitchDefinitions[editionSwitch];
    const { caveat, isHonoured } = switchDefinition;
    if (!isHonoured) {
      const diagnostic = this.toUnhonouredDiagnostic(switchDefinition, context);
      return context.isOutputChanged
        ? diagnostic
        : { ...diagnostic, severity: DiagnosticSeverity.note };
    }
    return caveat !== null && context.isOutputChanged
      ? this.toCaveatDiagnostic(switchDefinition, caveat, context)
      : null;
  }

  /** Builds `Config/NotYetHonoured` for a switch no feature honours, with its opt-out as the fix. */
  private toUnhonouredDiagnostic(
    switchDefinition: IEditionSwitchDefinition,
    context: IEditionSwitchFindingContext,
  ): IDiagnostic {
    const { behaviour, features, severity } = switchDefinition;
    const optOut = this.describeOptOut(context.definition);
    return {
      code: 'Config/NotYetHonoured',
      severity,
      message: `${behaviour}, which edition ${context.activeEdition} switches on, is not honoured yet.`,
      detail: `Owner: ${features}, phase 1.`,
      location: { spec: null, config: context.location, surface: null },
      target: this.toTarget(context.definition),
      fix: optOut === null ? null : `Set ${optOut} to opt out until it is honoured.`,
    };
  }

  /** Builds an honoured switch's caveat Warning, with reviewing the diff or opting out as the fix. */
  private toCaveatDiagnostic(
    switchDefinition: IEditionSwitchDefinition,
    caveat: IEditionSwitchCaveat,
    context: IEditionSwitchFindingContext,
  ): IDiagnostic {
    const optOut = this.describeOptOut(context.definition);
    const optOutClause = optOut === null ? '' : `, or set ${optOut} to opt out`;
    return {
      code: caveat.code,
      severity: DiagnosticSeverity.warning,
      message: `${switchDefinition.behaviour}, which edition ${context.activeEdition} switches on, ${caveat.consequence}.`,
      detail: `Owner: ${switchDefinition.features}.`,
      location: { spec: null, config: context.location, surface: null },
      target: this.toTarget(context.definition),
      fix: `Review the generated diff before releasing${optOutClause}.`,
    };
  }

  /** Writes a row's first opt-out as `<key>: <value>`; `null` when the row has none. */
  private describeOptOut(definition: IEditionDefinition): string | null {
    const { optOutKeyPath, optOutValues } = definition;
    const [optOutValue] = optOutValues;
    return optOutKeyPath === null || optOutValue === undefined
      ? null
      : `${optOutKeyPath}: ${String(optOutValue)}`;
  }

  /** The target a row's finding is about: `null` for a top-level edition. */
  private toTarget(definition: IEditionDefinition): string | null {
    return definition.scope === topLevelEditionScope ? null : definition.scope;
  }
}
