import { resolve } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import {
  generatedFileHeader,
  generatedScheduleEvery,
} from '../constants/monitor-generate.constant.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IApiModelLoader } from '../interfaces/i-api-model-loader.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IMonitorGenerateRequest } from '../interfaces/i-monitor-generate-request.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import { trimTrailingSeparators } from '../constants/path-separator.constant.js';
import { toUniqueSlugs } from './check-name.function.js';
import { CheckFileWriterService } from './check-file-writer.service.js';
import type { GenerateStepBuilderService } from './generate-step-builder.service.js';

/**
 * Writes starter smoke checks from the SDK model (F48, design §12; no LLM, D13).
 *
 * @remarks
 * One check file per top-level resource that has a usable `list` or `retrieve`, each step a `call` that asserts a 2xx
 * status and `matchesSchema`. A file carries no `environment` (the run's `--environment` or the pre-flight default
 * picks it) and no credential: a `call` step reads the SDK's client options from the environment at run time. The
 * text is a pure function of the model, so two runs write the same bytes.
 */
export class MonitorGenerateService {
  /**
   * @param apiModelLoader - builds the SDK model.
   * @param generateStepBuilderService - builds each resource's steps.
   * @param startDirectory - what a relative path is resolved against; the process's directory by default.
   */
  constructor(
    private readonly apiModelLoader: IApiModelLoader,
    private readonly generateStepBuilderService: GenerateStepBuilderService,
    private readonly startDirectory = '.',
  ) {}

  /**
   * Plans one check per resource and writes them without overwriting a file.
   *
   * @param request - the build source, the output directory and whether this is a dry run.
   * @returns the outcome of `CheckFileWriterService.writeAll`, with its paths prefixed by the `--out` directory as given, plus a
   *   `Monitor/GenerateMethodSkipped` warning naming each method left out; when the model cannot be built, `Monitor/ApiModelUnavailable` and nothing planned.
   */
  async generate(request: IMonitorGenerateRequest): Promise<IMonitorWriteOutcome> {
    const apiModel = await this.apiModelLoader.load(request.buildSource);
    if (apiModel === null) {
      return {
        plannedPaths: [],
        writtenPaths: [],
        diagnostics: [
          this.toDiagnostic(
            'Monitor/ApiModelUnavailable',
            DiagnosticSeverity.error,
            'The SDK model could not be built, so no checks were generated. Fix the config or spec errors reported above.',
          ),
        ],
        isFailing: true,
      };
    }
    const writer = new CheckFileWriterService(
      resolve(this.startDirectory, request.outputDirectory),
    );
    const files: IPlannedFile[] = [];
    const leftOut: string[] = [];
    const checkNames = toUniqueSlugs(
      apiModel.model.resources.map(({ name }) => name),
      'resource',
    );
    apiModel.model.resources.forEach((resource, index) => {
      const built = this.generateStepBuilderService.buildSteps(apiModel.model, resource, '');
      leftOut.push(...built.leftOut);
      if (built.steps.length > 0) {
        files.push(this.toPlannedFile(writer, resource.name, checkNames[index] ?? '', built.steps));
      }
    });
    const outcome = writer.writeAll(files, request.isDryRun);
    const directory = trimTrailingSeparators(request.outputDirectory);
    const withDirectory = (paths: readonly string[]): string[] =>
      paths.map((path) => `${directory}/${path}`);
    return {
      ...outcome,
      plannedPaths: withDirectory(outcome.plannedPaths),
      writtenPaths: withDirectory(outcome.writtenPaths),
      diagnostics: [
        ...outcome.diagnostics,
        ...leftOut.map((message) =>
          this.toDiagnostic('Monitor/GenerateMethodSkipped', DiagnosticSeverity.warning, message),
        ),
      ],
    };
  }

  /**
   * The check file of one resource: its path, its YAML and the document the writer validates; its name is the
   * resource's slug, made distinct across the resources (`-2`, `-3`; `resource-<n>` when the slug is empty).
   */
  private toPlannedFile(
    writer: CheckFileWriterService,
    resourceName: string,
    checkName: string,
    steps: IMonitorStepConfig[],
  ): IPlannedFile {
    const check: IMonitorCheckFile = {
      name: checkName,
      description: `Smoke checks for the ${resourceName} resource, generated from the SDK model.`,
      schedule: { every: generatedScheduleEvery },
      notify: MonitorNotifyMode.failures,
      steps,
    };
    return {
      path: `${check.name}.monitor.yml`,
      text: writer.toYaml(check, generatedFileHeader),
      check,
    };
  }

  /** A diagnostic with no location. */
  private toDiagnostic(code: string, severity: DiagnosticSeverity, message: string): IDiagnostic {
    return {
      code,
      severity,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }
}
