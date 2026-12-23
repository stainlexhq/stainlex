import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { SpecPointerService } from '@stainlex/openapi';
import {
  type ITargetWarning,
  type ITargetWriter,
  type IUnwritableShape,
  type TargetConfigurationException,
} from '@stainlex/writer-kit';

import type { IBuildSources } from '../interfaces/i-build-sources.js';

/**
 * Maps what a target writer finds when it inspects the SDK model to the diagnostics core raises:
 * an unwritable shape, a Warning, an unemitted constant, and a target's contradictory config
 * (`TargetConfigurationException`), each located in the spec or the config.
 */
export class TargetFindingMapperService {
  /**
   * @param specPointerService - locates a spec node from its JSON pointer.
   */
  constructor(private readonly specPointerService: SpecPointerService) {}

  /**
   * Describes one finding a writer raises, at the severity it carries, else at Warning, located at
   * its spec node, else at `targets.<target>`.
   */
  toTargetWarningDiagnostic(
    writer: ITargetWriter,
    warning: ITargetWarning,
    sources: IBuildSources,
  ): IDiagnostic {
    const { spec, configDocument } = sources.modelSource;
    const { target } = writer;
    return {
      code: warning.code,
      severity: warning.severity ?? DiagnosticSeverity.warning,
      message: `The ${target} target: ${warning.description}.`,
      location:
        warning.specPointer === null
          ? {
              spec: null,
              config:
                (warning.configKeyPath === undefined || warning.configKeyPath === null
                  ? null
                  : configDocument.positions.positionOf(warning.configKeyPath)) ??
                configDocument.positions.positionOf(`targets.${target}`),
              surface: null,
            }
          : this.specPointerService.locateNode(spec.positions, warning.specPointer),
      target,
      fix: null,
      ...(warning.detail === undefined ? {} : { detail: warning.detail }),
    };
  }

  /**
   * Describes one `constants.package` value a writer does not emit as its
   * `Unsupported/ConstantNotEmitted` Note, located at the value's config key, else at
   * `targets.<target>`.
   */
  toConstantNotEmittedDiagnostic(
    writer: ITargetWriter,
    name: string,
    sources: IBuildSources,
  ): IDiagnostic {
    const { positions } = sources.modelSource.configDocument;
    const { target } = writer;
    return {
      code: 'Unsupported/ConstantNotEmitted',
      severity: DiagnosticSeverity.note,
      message: `The ${target} target does not emit the constants.package value '${name}'.`,
      location: {
        spec: null,
        config:
          positions.positionOf(`constants.package.${name}`) ??
          positions.positionOf(`targets.${target}`),
        surface: null,
      },
      target,
      fix: null,
    };
  }

  /**
   * Describes one unwritable shape as its `Unsupported/NotYetWritten` finding (design v1 §5.2, H-9).
   *
   * @remarks
   * The message holds only what the user can act on: with the shape's `subject` and `userPhrase`
   * (a refusal registry row, task 1312) it is "The python SDK cannot include `pets.retrieve` yet:
   * integer path parameters are not supported."; with a user phrase alone, a shape of the client
   * or the package as a whole, "The python SDK cannot be built yet: <phrase>."; without either it
   * names the shape's description and that the target is not built. The owner and the internal
   * reason, evidence refs included, go to `detail`, which the CLI prints only under `--debug` and
   * always writes in `--format json`.
   */
  toUnwritableShapeDiagnostic(
    writer: ITargetWriter,
    shape: IUnwritableShape,
    sources: IBuildSources,
  ): IDiagnostic {
    const { spec, configDocument } = sources.modelSource;
    const { target } = writer;
    const { positions } = configDocument;
    const configLocation =
      (shape.configKeyPath === null ? null : positions.positionOf(shape.configKeyPath)) ??
      positions.positionOf(`targets.${target}`);
    return {
      code: 'Unsupported/NotYetWritten',
      severity: DiagnosticSeverity.error,
      message: this.toUnwritableShapeMessage(target, shape),
      location:
        shape.specPointer === null
          ? { spec: null, config: configLocation, surface: null }
          : this.specPointerService.locateNode(spec.positions, shape.specPointer),
      target,
      fix: null,
      detail: `Owner: ${shape.owner}. Reason: ${shape.description}.`,
    };
  }

  /**
   * The user's message for an unwritable shape: in the user's words when the shape carries its
   * user phrase (from its refusal registry row), naming its subject when it belongs to one member,
   * else the target as a whole; else its description; never its owner.
   *
   * @param target - the target that cannot write it.
   * @param shape - the shape.
   * @returns one sentence.
   */
  private toUnwritableShapeMessage(target: string, shape: IUnwritableShape): string {
    const { subject, userPhrase } = shape;
    if (userPhrase === undefined) {
      return `The ${target} target cannot write ${shape.description} yet, so ${target} is not built.`;
    }
    return subject === undefined
      ? `The ${target} SDK cannot be built yet: ${userPhrase}.`
      : `The ${target} SDK cannot include \`${subject}\` yet: ${userPhrase}.`;
  }

  /**
   * Describes a target's contradictory config as the Error its exception names, located at the
   * config key it names, else at `targets.<target>`.
   */
  toConfigurationDiagnostic(
    error: TargetConfigurationException,
    sources: IBuildSources,
  ): IDiagnostic {
    const { positions } = sources.modelSource.configDocument;
    return {
      code: error.diagnosticCode,
      severity: DiagnosticSeverity.error,
      message: `${error.message} The ${error.target} target is not built.`,
      location: {
        spec: null,
        config:
          positions.positionOf(error.configKeyPath) ??
          positions.positionOf(`targets.${error.target}`),
        surface: null,
      },
      target: error.target,
      fix: null,
    };
  }
}
