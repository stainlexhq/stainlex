import { resolve } from 'node:path';

import { type IJsonObject } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import { nothingToDo } from '../constants/speakeasy-gen-keys.constant.js';
import {
  hostedLocation,
  speakeasyPublishRegistries,
  speakeasyTargetKeyNotes,
  speakeasyTransformationNotes,
} from '../constants/speakeasy-workflow-keys.constant.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { ISpeakeasyProject } from '../interfaces/i-speakeasy-project.js';
import type { ISpeakeasySpecRequest } from '../interfaces/i-speakeasy-spec-request.js';
import type { ISpeakeasyTargetChoice } from '../interfaces/i-speakeasy-target-choice.js';
import type { ISpeakeasyWorkflow } from '../interfaces/i-speakeasy-workflow.js';
import type { ISpeakeasyWorkflowSource } from '../interfaces/i-speakeasy-workflow-source.js';
import type { SpeakeasyFindingService } from './speakeasy-finding.service.js';

/** The reference every spec-location finding cites. */
const registryReason = 'from-speakeasy-v1.md §2 "Cannot map": registry sources.';

/**
 * Maps a Speakeasy `workflow.yaml` to the import's spec, publish settings and reports (M19 plan task
 * 1519; from Speakeasy §2).
 *
 * @remarks
 * - The spec is the chosen target's source input. A registry or URL location is Error
 *   `Import/SpecNotLocal`, merged inputs are Error `Import/MultipleApis`, and `--spec` replaces the
 *   location (UNCONFIRMED: locations are read relative to the directory holding `.speakeasy/`).
 * - `publish.<registry>.token` becomes `publish.<registry>: true` with a Note recommending OIDC.
 * - `speakeasyVersion`, a source's `registry`, a target's `codeSamples` and `testing`, and any other
 *   key are reported, never carried (P1).
 */
export class SpeakeasyWorkflowMappingService {
  /**
   * @param speakeasyFindingService - raises the findings.
   */
  public constructor(private readonly speakeasyFindingService: SpeakeasyFindingService) {}

  /**
   * Finds the chosen target's spec on disk.
   *
   * @param request - the project, the target, the user's choices and the project directory.
   * @param collector - receives `Import/SpecNotLocal`, `Import/MultipleApis` and `Import/MissingValue`.
   * @returns the spec's absolute path, or `null` when there is none (an Error is raised).
   */
  public resolveSpecPath(
    request: ISpeakeasySpecRequest,
    collector: DiagnosticCollector,
  ): string | null {
    const [override] = request.context.specOverrides;
    if (override !== undefined) {
      return override;
    }
    const { workflow } = request.project;
    const source = this.findSource(request, collector);
    if (workflow === null || source === null) {
      return null;
    }
    const [location, ...merged] = source.inputLocations;
    if (location === undefined || merged.length > 0) {
      this.reportInputs(workflow, source, collector);
      return null;
    }
    if (hostedLocation.test(location)) {
      this.reportHostedSpec(workflow, source, collector);
      return null;
    }
    return resolve(request.projectDirectory, location);
  }

  /**
   * Raises `Import/SpecNotLocal` for every source whose spec is hosted, for an import that could not
   * pick one target and so needs every spec exported.
   *
   * @param project - the files read.
   * @param collector - receives the findings.
   */
  public reportHostedSources(project: ISpeakeasyProject, collector: DiagnosticCollector): void {
    const { workflow } = project;
    for (const source of workflow?.sources ?? []) {
      if (workflow !== null && source.inputLocations.some((url) => hostedLocation.test(url))) {
        this.reportHostedSpec(workflow, source, collector);
      }
    }
  }

  /**
   * Maps the target's `publish` block and reports every other key of the workflow the import does
   * not carry.
   *
   * @param project - the files read.
   * @param choice - the target the import is for.
   * @param collector - receives the findings.
   * @returns the publish fragments.
   */
  public mapTarget(
    project: ISpeakeasyProject,
    choice: ISpeakeasyTargetChoice,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const { workflow } = project;
    const { workflowTarget } = choice;
    if (workflow === null || workflowTarget === null) {
      return [];
    }
    this.reportWorkflowKeys(workflow, choice, collector);
    return workflowTarget.publishRegistries.flatMap((registry) =>
      this.mapPublish(workflow, choice, registry, collector),
    );
  }

  /** The target's source, or `null` with the Error raised. */
  private findSource(
    request: ISpeakeasySpecRequest,
    collector: DiagnosticCollector,
  ): ISpeakeasyWorkflowSource | null {
    const { workflow } = request.project;
    const sourceName = request.choice.workflowTarget?.source ?? null;
    const source = workflow?.sources.find(({ name }) => name === sourceName) ?? null;
    if (source === null) {
      this.speakeasyFindingService.report(
        {
          code: importDiagnosticCodes.missingValue,
          severity: DiagnosticSeverity.error,
          file: workflow?.file ?? null,
          segments: [],
          message: `The Speakeasy target ${request.choice.name} names no spec, so the import cannot read one.`,
          fix: "Pass the spec with --spec, or add the target's `source` to .speakeasy/workflow.yaml.",
          reason: 'from-speakeasy-v1.md §1: gen.yaml alone does not name the spec.',
        },
        collector,
      );
    }
    return source;
  }

  /** The Error for a source with no input, or with merged inputs. */
  private reportInputs(
    workflow: ISpeakeasyWorkflow,
    source: ISpeakeasyWorkflowSource,
    collector: DiagnosticCollector,
  ): void {
    const isMerged = source.inputLocations.length > 1;
    this.speakeasyFindingService.report(
      {
        code: isMerged ? importDiagnosticCodes.multipleApis : importDiagnosticCodes.missingValue,
        severity: DiagnosticSeverity.error,
        file: workflow.file,
        segments: ['sources', source.name, 'inputs'],
        message: isMerged
          ? `The source ${source.name} merges ${String(source.inputLocations.length)} inputs, and stainlex.yml reads one spec.`
          : `The source ${source.name} has no input location.`,
        fix: isMerged
          ? 'Merge the specs first, or run once per spec with --spec.'
          : 'Pass the spec with --spec.',
        reason: 'from-speakeasy-v1.md §2 "Cannot map": merged inputs.',
      },
      collector,
    );
  }

  /** `Import/SpecNotLocal` for a source whose location is hosted. */
  private reportHostedSpec(
    workflow: ISpeakeasyWorkflow,
    source: ISpeakeasyWorkflowSource,
    collector: DiagnosticCollector,
  ): void {
    this.speakeasyFindingService.report(
      {
        code: importDiagnosticCodes.specNotLocal,
        severity: DiagnosticSeverity.error,
        file: workflow.file,
        segments: ['sources', source.name, 'inputs', '0', 'location'],
        message: `The spec of source ${source.name} is hosted (${source.inputLocations.join(', ')}), and stainlex needs a local copy.`,
        fix: 'Export the spec into the repository and re-run with `--spec`.',
        reason: registryReason,
      },
      collector,
    );
  }

  /** One `publish.<registry>` key. */
  private mapPublish(
    workflow: ISpeakeasyWorkflow,
    choice: ISpeakeasyTargetChoice,
    registry: string,
    collector: DiagnosticCollector,
  ): readonly IConfigFragment[] {
    const segments = ['targets', choice.name, 'publish', registry];
    if (speakeasyPublishRegistries.get(choice.kind) !== registry) {
      this.speakeasyFindingService.noEquivalent(
        workflow.file,
        segments,
        `stainlex publishes ${choice.kind} SDKs to ${speakeasyPublishRegistries.get(choice.kind) ?? 'no registry'}, not ${registry}`,
        collector,
      );
      return [];
    }
    this.speakeasyFindingService.notImported(
      workflow.file,
      segments,
      {
        why: `token publishing is mapped to \`publish.${registry}: true\``,
        fix: 'Register a trusted publisher and set `auth_method: oidc`, so no token is stored.',
      },
      collector,
    );
    return [{ keyPath: ['targets', choice.kind, 'publish', registry], value: true }];
  }

  /** The workflow keys the import does not carry. */
  private reportWorkflowKeys(
    workflow: ISpeakeasyWorkflow,
    choice: ISpeakeasyTargetChoice,
    collector: DiagnosticCollector,
  ): void {
    const { workflowTarget } = choice;
    if (workflow.speakeasyVersion !== null) {
      this.speakeasyFindingService.notImported(
        workflow.file,
        ['speakeasyVersion'],
        {
          why: `it pins Speakeasy to ${workflow.speakeasyVersion}`,
          fix: 'Set `generator_version` in the workspace file to pin stainlex.',
        },
        collector,
      );
    }
    const source = workflow.sources.find(({ name }) => name === workflowTarget?.source);
    if (source?.hasRegistry === true) {
      this.speakeasyFindingService.notImported(
        workflow.file,
        ['sources', source.name, 'registry'],
        { why: "it publishes the spec to Speakeasy's hosted registry", fix: nothingToDo },
        collector,
      );
    }
    this.reportTransformations(workflow, source, collector);
    for (const key of workflowTarget?.otherKeys ?? []) {
      this.reportTargetKey(workflow, choice, key, collector);
    }
  }

  /** One report per `transformations` entry: none is translated, since none is an Overlay action. */
  private reportTransformations(
    workflow: ISpeakeasyWorkflow,
    source: ISpeakeasyWorkflowSource | undefined,
    collector: DiagnosticCollector,
  ): void {
    source?.transformations.forEach((transformation: IJsonObject, index) => {
      const [name = 'transformation'] = Object.keys(transformation);
      const segments = ['sources', source.name, 'transformations', String(index)];
      const note = speakeasyTransformationNotes.get(name);
      if (name === 'cleanup') {
        this.speakeasyFindingService.notImported(
          workflow.file,
          segments,
          { why: `\`${name}\`: ${note ?? ''}`, fix: nothingToDo },
          collector,
        );
        return;
      }
      this.speakeasyFindingService.noEquivalent(
        workflow.file,
        segments,
        `\`${name}\` is not an OpenAPI Overlay action: ${note ?? 'stainlex has no equivalent'}`,
        collector,
      );
    });
  }

  /** A target key that is neither mapped nor a known hosted feature. */
  private reportTargetKey(
    workflow: ISpeakeasyWorkflow,
    choice: ISpeakeasyTargetChoice,
    key: string,
    collector: DiagnosticCollector,
  ): void {
    const segments = ['targets', choice.name, key];
    const note = speakeasyTargetKeyNotes.get(key);
    if (note === undefined) {
      this.speakeasyFindingService.noEquivalent(
        workflow.file,
        segments,
        'a workflow key with no stainlex equivalent',
        collector,
      );
      return;
    }
    this.speakeasyFindingService.notImported(
      workflow.file,
      segments,
      { why: note, fix: nothingToDo },
      collector,
    );
  }
}
