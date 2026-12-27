import { targetDependencies } from '@stainlex/config';
import {
  DiagnosticSeverity,
  FixOperationKind,
  type IDiagnostic,
  type IDiagnosticLocation,
  type IFixOperation,
} from '@stainlex/diagnostics';
import type { SpecPointerService } from '@stainlex/openapi';
import {
  type ITargetWarning,
  type ITargetWriter,
  type IUnwritableShape,
  type TargetConfigurationException,
} from '@stainlex/writer-kit';

import { mcpDockerRefusalKinds } from '../constants/mcp-docker-refusal-kinds.constant.js';
import { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { IBuildSources } from '../interfaces/i-build-sources.js';
import type { IReadmeExampleFallback } from '../interfaces/i-readme-example-fallback.js';
import type { IRefusedMember } from '../interfaces/i-refused-member.js';
import type { ISkippedMember } from '../interfaces/i-skipped-member.js';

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
   * - The message holds only what the user can act on: with the shape's `userPhrase` (a refusal
   *   registry row, task 1312) it is "The python SDK cannot include `pets.retrieve` yet: integer path
   *   parameters are not supported.", naming the shape's `subject`, else its member's name; with
   *   neither, a shape of the client or the package as a whole, "The python SDK cannot be built yet:
   *   <phrase>."; without a user phrase it names the shape's description and that the target is not
   *   built. The owner and the internal reason, evidence refs included, go to `detail`, which the CLI
   *   prints only under `--debug` and always writes in `--format json`.
   * - A shape of one method or model adds the two ways forward (design v1 §5.2, task 1313): "Skip it
   *   with `skip: [python]` on the method, or build with `--skip-unsupported`."; a pagination
   *   scheme's offers only the flag, since no Stainless key skips a scheme. When the config declares
   *   the method or model, the finding also carries the patch `lint --fix` applies (design v1 §4.2):
   *   the member's short form turned into its object form, then the target added to its `skip`
   *   list, and it is located at that config key as well as its spec node.
   *
   * @param writer - the target that cannot write it.
   * @param shape - the shape.
   * @param sources - the spec and config that locate it.
   * @param member - the member it belongs to (`ShapeMemberService`), or `null` for the client, the
   *   package or a resource as a whole.
   */
  toUnwritableShapeDiagnostic(
    writer: ITargetWriter,
    shape: IUnwritableShape,
    sources: IBuildSources,
    member: IRefusedMember | null,
  ): IDiagnostic {
    const { spec, configDocument } = sources.modelSource;
    const { target } = writer;
    const { positions } = configDocument;
    const configLocation =
      (shape.configKeyPath === null ? null : positions.positionOf(shape.configKeyPath)) ??
      positions.positionOf(`targets.${target}`);
    const location: IDiagnosticLocation =
      shape.specPointer === null
        ? { spec: null, config: configLocation, surface: null }
        : this.specPointerService.locateNode(spec.positions, shape.specPointer);
    const diagnostic: IDiagnostic = {
      code: 'Unsupported/NotYetWritten',
      severity: DiagnosticSeverity.error,
      message: this.toUnwritableShapeMessage(target, shape, member),
      location,
      target,
      fix: null,
      detail: this.toShapeDetail(shape),
    };
    return member === null
      ? diagnostic
      : this.addSkipPatch(diagnostic, member, sources, {
          kind: FixOperationKind.append,
          keyPath: `${member.configKeyPath ?? ''}.skip`,
          value: target,
        });
  }

  /**
   * Describes every README example fallback of a target, in order.
   *
   * @param fallbacks - the target's fallbacks.
   * @param sources - the config that locates them.
   */
  toReadmeFallbackDiagnostics(
    fallbacks: readonly IReadmeExampleFallback[],
    sources: IBuildSources,
  ): IDiagnostic[] {
    return fallbacks.map((fallback) => this.toReadmeFallbackDiagnostic(fallback, sources));
  }

  /**
   * Describes README examples that `build --skip-unsupported` moved off a skipped method as one
   * `ReadmeExample/MethodSkipped` Warning (task 1367, ruling RD-1): it names the skipped method, the
   * method the examples call instead, or that the README writes no call, and the slots. Located at
   * the first slot's `endpoint`, else at `readme.example_requests`.
   *
   * @param fallback - the skipped method and what replaced it.
   * @param sources - the config that locates it.
   */
  private toReadmeFallbackDiagnostic(
    fallback: IReadmeExampleFallback,
    sources: IBuildSources,
  ): IDiagnostic {
    const { positions } = sources.modelSource.configDocument;
    const { target, skippedMethod, fallbackMethod, slots } = fallback;
    const slotList = slots.map((slot) => `\`${slot}\``).join(', ');
    const outcome =
      fallbackMethod === null
        ? 'and no written method takes no argument, so the README has no call for them'
        : `so they call \`${fallbackMethod}\` instead`;
    return {
      code: 'ReadmeExample/MethodSkipped',
      severity: DiagnosticSeverity.warning,
      message: `The README examples ${slotList} call \`${skippedMethod}\`, which --skip-unsupported left out of the ${target} SDK, ${outcome}.`,
      location: {
        spec: null,
        config:
          positions.positionOf(`readme.example_requests.${slots[0] ?? 'default'}.endpoint`) ??
          positions.positionOf('readme.example_requests'),
        surface: null,
      },
      target,
      fix: `Point readme.example_requests at a method the ${target} SDK writes, or stop skipping \`${skippedMethod}\`.`,
    };
  }

  /**
   * Describes one member `build --skip-unsupported` left out as its `Unsupported/Skipped` Warning
   * (design v1 §4.4, H-7 (a)): "Skipped `pets.retrieve` in the python SDK: integer path parameters
   * are not supported yet. To keep this out of the SDK on purpose, add `skip: [python]` to the
   * method (`stainlex lint --fix` does it)." The parenthesis is left out when `lint --fix` has no
   * patch for it. Located at its spec node, else its config key, else `targets.<target>`.
   *
   * @param skippedMember - the member and why it was left out.
   * @param sources - the spec and config that locate it.
   */
  toSkippedMemberDiagnostic(skippedMember: ISkippedMember, sources: IBuildSources): IDiagnostic {
    const { spec, configDocument } = sources.modelSource;
    const { positions } = configDocument;
    const { target, kind, name, reason, configKeyPath, specPointer, refusal } = skippedMember;
    const configLocation =
      (configKeyPath === null ? null : positions.positionOf(configKeyPath)) ??
      positions.positionOf(`targets.${target}`);
    const lintFixHint = skippedMember.isPatchable ? ' (`stainlex lint --fix` does it)' : '';
    const dependents = sources.enabledTargets.filter(
      (dependent) => targetDependencies.get(dependent)?.includes(target) ?? false,
    );
    const dependentsHint =
      dependents.length === 0
        ? ''
        : ` The ${dependents.join(', ')} target, which is built on it, leaves it out too.`;
    return {
      code: 'Unsupported/Skipped',
      severity: DiagnosticSeverity.warning,
      message: `Skipped \`${name}\` in the ${target} SDK: ${reason}. To keep this out of the SDK on purpose, add \`skip: [${target}]\` to the ${kind}${lintFixHint}.${dependentsHint}`,
      location:
        specPointer === null
          ? { spec: null, config: configLocation, surface: null }
          : {
              ...this.specPointerService.locateNode(spec.positions, specPointer),
              config: configKeyPath === null ? null : configLocation,
            },
      target,
      fix: null,
      ...(refusal === undefined ? {} : { detail: this.toShapeDetail(refusal) }),
    };
  }

  /**
   * Describes one method left out of the generated MCP server, which the SDK keeps, as an `Unsupported/Skipped` Warning
   * (F31, M9 task 760, R93), located as its refusal is, with the patch `lint --fix` applies.
   *
   * @param hiddenMember - the method and why it was left out.
   * @param sources - the config that locates it.
   */
  toMcpHiddenMemberDiagnostic(hiddenMember: ISkippedMember, sources: IBuildSources): IDiagnostic {
    const { target, name, refusal } = hiddenMember;
    const lintFixHint = hiddenMember.isPatchable ? ' (`stainlex lint --fix` does it)' : '';
    const advice = refusal?.mcpServerAdvice === undefined ? '' : ` ${refusal.mcpServerAdvice}.`;
    const diagnostic = {
      ...this.toSkippedMemberDiagnostic(hiddenMember, sources),
      message: `Left \`${name}\` out of the MCP server of the ${target} SDK: ${hiddenMember.reason}.${advice} The SDK still has it. To leave it out on purpose, set \`mcp: false\` on the method${lintFixHint}.`,
    };
    const member = { ...hiddenMember, isSkippableInConfig: hiddenMember.isPatchable };
    return this.addSkipPatch(diagnostic, member, sources, {
      kind: FixOperationKind.set,
      keyPath: `${hiddenMember.configKeyPath ?? ''}.mcp`,
      value: false,
    });
  }

  /**
   * Describes a refusal that left the generated MCP server, or only its Docker image, out of an SDK that is written, as
   * an `Unsupported/Skipped` Warning at the config key to correct (F31, R93).
   *
   * @param target - the target whose SDK has the server.
   * @param refusal - what the server cannot have, and how to change the config.
   * @param sources - the config that locates it.
   */
  toMcpOmissionDiagnostic(
    target: string,
    refusal: IUnwritableShape,
    sources: IBuildSources,
  ): IDiagnostic {
    const { positions } = sources.modelSource.configDocument;
    const { configKeyPath, description, kind, mcpServerAdvice = '', userPhrase } = refusal;
    const leftOut = mcpDockerRefusalKinds.has(kind)
      ? `Left the Docker image out of the MCP server of the ${target} SDK`
      : `Left the MCP server out of the ${target} SDK`;
    return {
      code: 'Unsupported/Skipped',
      severity: DiagnosticSeverity.warning,
      message: `${leftOut}, which is written: ${userPhrase ?? description}. ${mcpServerAdvice}. \`build --integrate\` removes the files of an earlier one from the SDK's branches.`,
      location: {
        spec: null,
        config:
          (configKeyPath === null ? null : positions.positionOf(configKeyPath)) ??
          positions.positionOf(`targets.${target}`),
        surface: null,
      },
      target,
      fix: null,
      detail: this.toShapeDetail(refusal),
    };
  }

  /**
   * The user's message for an unwritable shape: in the user's words when the shape carries its
   * user phrase (from its refusal registry row), naming its subject, else its member, when it
   * belongs to one, else the target as a whole, with the ways forward for a member; else its
   * description; never its owner.
   *
   * @param target - the target that cannot write it.
   * @param shape - the shape.
   * @param member - the member it belongs to, or `null`.
   * @returns one sentence, or two with the ways forward.
   */
  private toUnwritableShapeMessage(
    target: string,
    shape: IUnwritableShape,
    member: IRefusedMember | null,
  ): string {
    const { userPhrase } = shape;
    if (userPhrase === undefined) {
      return `The ${target} target cannot write ${shape.description} yet, so ${target} is not built.`;
    }
    const subject = shape.subject ?? member?.name;
    if (subject === undefined) {
      return `The ${target} SDK cannot be built yet: ${userPhrase}.`;
    }
    const sentence = `The ${target} SDK cannot include \`${subject}\` yet: ${userPhrase}.`;
    if (member === null) {
      return sentence;
    }
    if (member.isSkippableInConfig) {
      return `${sentence} Skip it with \`skip: [${target}]\` on the ${member.kind}, or build with \`--skip-unsupported\`.`;
    }
    return member.kind === ShapeMemberKind.paginationScheme
      ? `${sentence} Build with \`--skip-unsupported\` to leave out the methods that use it.`
      : `${sentence} Build with \`--skip-unsupported\` to leave it out with the methods and models that use it.`;
  }

  /**
   * Adds to a method's or model's finding the patch that adds the target to its `skip` list: its
   * short form (`retrieve: get /pets/{id}`, `pet: Pet`) turned into its object form under
   * `endpoint` or `openapi_uri`, then `skipOperation`, the target appended to `skip`. Both operations are
   * idempotent, so two targets' patches on one member compose (ruling Q1 (a)). The finding is
   * located at the member's config key too, the file the patch edits.
   *
   * @returns the finding with its patch, or as it is for a pagination scheme, which no Stainless
   *   key skips, and for a member the config does not declare.
   */
  private addSkipPatch(
    diagnostic: IDiagnostic,
    member: IRefusedMember,
    sources: IBuildSources,
    skipOperation: IFixOperation,
  ): IDiagnostic {
    const { kind, configKeyPath } = member;
    const config =
      configKeyPath === null
        ? null
        : sources.modelSource.configDocument.positions.positionOf(configKeyPath);
    if (!member.isSkippableInConfig || configKeyPath === null || config === null) {
      return diagnostic;
    }
    // The message already names the `skip` remedy, so no separate `fix` line repeats it (review M1).
    return {
      ...diagnostic,
      location: { ...diagnostic.location, config },
      patch: {
        operations: [
          {
            kind: FixOperationKind.expand,
            keyPath: configKeyPath,
            value: kind === ShapeMemberKind.method ? 'endpoint' : 'openapi_uri',
          },
          skipOperation,
        ],
      },
    };
  }

  /** A refusal's owner and internal reason, for a finding's `detail`. */
  private toShapeDetail(shape: IUnwritableShape): string {
    return `Owner: ${shape.owner}. Reason: ${shape.description}.`;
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
