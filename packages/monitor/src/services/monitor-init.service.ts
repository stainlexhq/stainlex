import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import {
  cronIntervalReference,
  environmentBlockSlot,
  environmentNoteSlot,
  deployReservedNamePrefix,
  deployVersionSlot,
  installCommandSlot,
  monitorWorkflowTargets,
  runnerMinimumIntervalMs,
} from '../constants/monitor-workflow.constant.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { MonitorRunnerTarget } from '../enums/monitor-runner-target.enum.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorInitRequest } from '../interfaces/i-monitor-init-request.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import type { CheckFileLoaderService } from './check-file-loader.service.js';
import type { CheckFileWriterService } from './check-file-writer.service.js';
import { MonitorDeployTemplateService } from './monitor-deploy-template.service.js';
import type { ScheduleService } from './schedule.service.js';

/**
 * Writes the deploy files of `monitor init --target` (F48, design §8.3, appendix §G; M16 design §7): the scheduled
 * CI workflow, or a serverless runner's files.
 *
 * @remarks
 * The output is a pure function of the templates, the stainlex version and the environment names of the checks,
 * `environments.yml` and the `config.yml` heartbeat, sorted,
 * so two runs write the same bytes. No secret value is ever read or written: each name appears only as a
 * `secrets.NAME` reference (GitHub) or in a comment (GitLab); the serverless templates fill only names too.
 */
export class MonitorInitService {
  private readonly monitorDeployTemplateService = new MonitorDeployTemplateService();

  /**
   * @param checkFileLoaderService - reads the checks whose environment names and schedules the workflow serves.
   * @param scheduleService - gives a cron check's interval.
   * @param checkFileWriterService - creates the workflow without overwriting; its target directory is the
   *   repository root.
   * @param cliVersion - the stainlex CLI's own version, which pins the install line (U-1).
   */
  constructor(
    private readonly checkFileLoaderService: CheckFileLoaderService,
    private readonly scheduleService: ScheduleService,
    private readonly checkFileWriterService: CheckFileWriterService,
    private readonly cliVersion: string,
  ) {}

  /**
   * Writes the files of a target.
   *
   * @param request - the target, the checks' directory and the output path.
   * @returns the outcome. Loader diagnostics and, for a CI provider, one `Monitor/ScheduleBelowRunnerMinimum`
   *   warning per check under five minutes are included; any of the target's files already existing raises
   *   `Monitor/InitTargetExists` naming it and nothing is written. A serverless template whose environment names
   *   cannot each become a distinct parameter id raises `Monitor/InitParameterIdCollision`, and nothing is written.
   */
  init(request: IMonitorInitRequest): IMonitorWriteOutcome {
    const load = this.checkFileLoaderService.load(request.checkDirectory);
    const target = monitorWorkflowTargets[request.ci];
    const names = this.collectEnvironmentNames(load);
    const templates = target.files.map((file) => ({
      file,
      text: this.readTemplate(file.templateFileName),
    }));
    const collidingNames = target.isServerless
      ? [
          ...this.monitorDeployTemplateService.findReservedNames(names),
          ...templates.flatMap(({ text }) =>
            this.monitorDeployTemplateService.findParameterIdCollisions(text, names),
          ),
        ]
      : [];
    if (collidingNames.length > 0) {
      const diagnostics = [
        ...load.diagnostics,
        ...collidingNames.map((group) => this.buildCollisionDiagnostic(group)),
      ];
      return { plannedPaths: [], writtenPaths: [], diagnostics, isFailing: true };
    }
    const files = templates.map(({ file, text }): IPlannedFile => ({
      path: this.resolveOutputPath(target.isServerless, file.defaultPath, request.outputPath),
      text: this.fillTemplate(request.ci, text, names),
      check: null,
    }));
    const existingPaths = this.checkFileWriterService.findExistingPaths(files);
    const outcome: IMonitorWriteOutcome =
      existingPaths.length > 0
        ? {
            plannedPaths: [],
            writtenPaths: [],
            diagnostics: existingPaths.map((path) => this.buildExistsDiagnostic(path)),
            isFailing: true,
          }
        : this.checkFileWriterService.writeAll(files, false);
    const belowMinimum = target.isServerless
      ? []
      : load.checks.flatMap((check) => this.warnIfBelowMinimum(check));
    const diagnostics = [...load.diagnostics, ...belowMinimum, ...outcome.diagnostics];
    return {
      ...outcome,
      diagnostics,
      isFailing: diagnostics.some((diagnostic) => diagnostic.severity === DiagnosticSeverity.error),
    };
  }

  /**
   * @param isServerless - whether `--output` is a directory (serverless) or the workflow file (CI).
   * @param defaultPath - the file's default path.
   * @param outputPath - `--output`, or `null`.
   * @returns where the file is written.
   */
  private resolveOutputPath(
    isServerless: boolean,
    defaultPath: string,
    outputPath: string | null,
  ): string {
    if (outputPath === null) {
      return defaultPath;
    }
    return isServerless ? posix.join(outputPath, defaultPath) : outputPath;
  }

  /**
   * @returns every environment name the checks, `environments.yml` and `config.yml`'s heartbeat URLs use, sorted and
   *   without repeats: each becomes a secret slot.
   */
  private collectEnvironmentNames(load: ICheckFileLoad): string[] {
    const { heartbeat } = load.settings;
    const heartbeatNames = [heartbeat?.url, heartbeat?.failUrl].flatMap(
      (reference) => envReferencePattern.exec(reference ?? '')?.[1] ?? [],
    );
    const names = [
      ...load.checks.flatMap((check) => check.environmentNames),
      ...load.environmentNames,
      ...heartbeatNames,
    ];
    return [...new Set(names)].sort();
  }

  /**
   * @param ci - the target.
   * @param template - the template text.
   * @param names - the sorted environment names.
   * @returns the template with its slots filled, LF.
   */
  private fillTemplate(
    ci: MonitorRunnerTarget,
    template: string,
    names: readonly string[],
  ): string {
    if (monitorWorkflowTargets[ci].isServerless) {
      return this.monitorDeployTemplateService.fill(template, names, this.cliVersion);
    }
    const environmentSlot =
      ci === MonitorRunnerTarget.github ? environmentBlockSlot : environmentNoteSlot;
    const environment =
      ci === MonitorRunnerTarget.github
        ? this.renderSecretsBlock(names)
        : this.renderVariablesNote(names);
    return template
      .replaceAll('\r\n', '\n')
      .replace(`${environmentSlot}\n`, environment === '' ? '' : `${environment}\n`)
      .replaceAll(deployVersionSlot, this.cliVersion)
      .replaceAll(installCommandSlot, `npx --yes @stainlex/cli@${this.cliVersion}`);
  }

  /** @returns the text of a template file. */
  private readTemplate(templateFileName: string): string {
    return readFileSync(
      fileURLToPath(new URL(`../../templates/${templateFileName}`, import.meta.url)),
      'utf8',
    );
  }

  /** @returns the run step's `env:` block mapping each name from `secrets`, or `''` for none. */
  private renderSecretsBlock(names: readonly string[]): string {
    if (names.length === 0) {
      return '';
    }
    const lines = names.map((name) => `          ${name}: \${{ secrets.${name} }}`);
    return ['        env:', ...lines].join('\n');
  }

  /** @returns a comment naming the CI variables to define, or `''` for none. */
  private renderVariablesNote(names: readonly string[]): string {
    if (names.length === 0) {
      return '';
    }
    return `#\n# Define these CI/CD variables in the project settings: ${names.join(', ')}.`;
  }

  /** @returns a warning when the check's schedule fires more often than the workflow runs. */
  private warnIfBelowMinimum(check: ILoadedCheck): IDiagnostic[] {
    const schedule = check.schedule;
    if (schedule === null) {
      return [];
    }
    const intervalMs =
      schedule.everyMs ?? this.scheduleService.intervalMs(schedule, cronIntervalReference);
    if (intervalMs >= runnerMinimumIntervalMs) {
      return [];
    }
    return [
      this.buildDiagnostic(
        'Monitor/ScheduleBelowRunnerMinimum',
        DiagnosticSeverity.warning,
        `${check.path}: the check "${check.file.name}" is scheduled every ${intervalMs / 1000}s, but the CI workflow runs every ${runnerMinimumIntervalMs / 60_000} minutes, so it runs at most that often.`,
      ),
    ];
  }

  /** @returns the `Monitor/InitTargetExists` error naming the file that already exists. */
  private buildExistsDiagnostic(path: string): IDiagnostic {
    return this.buildDiagnostic(
      'Monitor/InitTargetExists',
      DiagnosticSeverity.error,
      `${path} already exists and was not overwritten. Delete it or choose another path with --output.`,
    );
  }

  /** @returns the `Monitor/InitParameterIdCollision` error naming the environment names that cannot get distinct ids. */
  private buildCollisionDiagnostic(names: readonly string[]): IDiagnostic {
    return this.buildDiagnostic(
      'Monitor/InitParameterIdCollision',
      DiagnosticSeverity.error,
      `The environment names ${names.join(', ')} cannot be used in the deploy files: a CloudFormation parameter id keeps only letters and digits, may not be empty and may not repeat another name's id or one the template already uses, and no name may start with ${deployReservedNamePrefix}, which the deploy script keeps for its own variables. Nothing was written. Rename them in the checks.`,
    );
  }

  private buildDiagnostic(
    code: string,
    severity: DiagnosticSeverity,
    message: string,
  ): IDiagnostic {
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
