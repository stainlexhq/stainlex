import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import { speakeasyTargetNames } from '../constants/speakeasy-gen-keys.constant.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { ISpeakeasyFileSource } from '../interfaces/i-speakeasy-file-source.js';
import type { ISpeakeasyProject } from '../interfaces/i-speakeasy-project.js';
import type { ISpeakeasyTargetChoice } from '../interfaces/i-speakeasy-target-choice.js';
import type { SpeakeasyFindingService } from './speakeasy-finding.service.js';

/**
 * Lists the APIs of a Speakeasy project and picks the one an import is for (M19 plan task 1519).
 *
 * @remarks
 * One Speakeasy target is one API: `stainlex.yml` holds one spec (design §6.3), so several targets
 * are `Import/MultipleApis` until `--api` names one, and Mistral's three Python targets are three
 * runs. A project with only `gen.yaml` has one API per language block it holds.
 */
export class SpeakeasyTargetSelectionService {
  /**
   * @param speakeasyFindingService - raises the findings.
   */
  public constructor(private readonly speakeasyFindingService: SpeakeasyFindingService) {}

  /**
   * The names `--api` can take: the workflow's targets, else the `gen.yaml` language blocks stainlex
   * has a target for.
   *
   * @param project - the files read.
   * @returns the names, in file order.
   */
  public listApiNames(project: ISpeakeasyProject): readonly string[] {
    if (project.workflow !== null) {
      return project.workflow.targets.map(({ name }) => name);
    }
    return Object.keys(project.gen?.root ?? {}).filter((name) =>
      speakeasyTargetNames.includes(name),
    );
  }

  /**
   * Picks the target.
   *
   * @param project - the files read.
   * @param context - the user's `--api` choice.
   * @param collector - receives `Import/MultipleApis` (several targets, none picked),
   *   `Import/MissingValue` (the pick or the project names no target) and `Import/NoEquivalent` (the
   *   target is one stainlex has no writer for).
   * @returns the target, or `null` when none could be chosen (an Error or Warning is raised).
   */
  public select(
    project: ISpeakeasyProject,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): ISpeakeasyTargetChoice | null {
    const names = this.listApiNames(project);
    const name = this.pickName(names, context.apiName);
    if (name === null) {
      this.reportUnpicked(names, context.apiName, this.findFile(project), collector);
      return null;
    }
    const workflowTarget = project.workflow?.targets.find((target) => target.name === name) ?? null;
    return this.checkSupported(
      { workflowTarget, name, kind: workflowTarget?.kind ?? name },
      project,
      collector,
    );
  }

  /** The file findings about the project point at: the workflow, else `gen.yaml`. */
  private findFile(project: ISpeakeasyProject): ISpeakeasyFileSource | null {
    return project.workflow?.file ?? project.gen?.file ?? null;
  }

  /** The choice when stainlex has a target of its kind; else `null`, with the Warning raised. */
  private checkSupported(
    choice: ISpeakeasyTargetChoice,
    project: ISpeakeasyProject,
    collector: DiagnosticCollector,
  ): ISpeakeasyTargetChoice | null {
    const file = this.findFile(project);
    if (speakeasyTargetNames.includes(choice.kind) || file === null) {
      return choice;
    }
    this.speakeasyFindingService.noEquivalent(
      file,
      choice.workflowTarget === null ? [choice.name] : ['targets', choice.name, 'target'],
      `stainlex has no ${choice.kind} target, so nothing is imported for it`,
      collector,
    );
    return null;
  }

  /** The requested name, or the only one; `null` when it is unknown or there is a choice to make. */
  private pickName(names: readonly string[], requested: string | null): string | null {
    const [only] = names;
    const name = requested ?? (names.length === 1 ? only : undefined);
    return name !== undefined && names.includes(name) ? name : null;
  }

  /** The Error for an unpicked or unknown API. */
  private reportUnpicked(
    names: readonly string[],
    requested: string | null,
    file: ISpeakeasyFileSource | null,
    collector: DiagnosticCollector,
  ): void {
    const list = names.join(', ');
    const isMissing = names.length === 0 || requested !== null;
    const message =
      names.length === 0
        ? 'The Speakeasy project names no target stainlex can import.'
        : requested === null
          ? `The Speakeasy project has ${String(names.length)} targets (${list}), and stainlex.yml holds one API.`
          : `--api ${requested} names no Speakeasy target; the targets are ${list}.`;
    this.speakeasyFindingService.report(
      {
        code: isMissing ? importDiagnosticCodes.missingValue : importDiagnosticCodes.multipleApis,
        severity: DiagnosticSeverity.error,
        file,
        segments: [],
        message,
        fix: isMissing
          ? 'Add a target to .speakeasy/workflow.yaml, or pass --api with one of the target names.'
          : 'Pick one with `--api <name>`, and run once per API in the directory that will hold its config.',
        reason: 'from-speakeasy-v1.md �2 "Cannot map" (several targets) and design �6.3.',
      },
      collector,
    );
  }
}
