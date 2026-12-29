import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { Ajv, type ValidateFunction } from 'ajv';
import { Document, isScalar, Scalar } from 'yaml';

import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorExtractionConfig } from '../interfaces/i-monitor-extraction-config.js';
import type { IMonitorRequestConfig } from '../interfaces/i-monitor-request-config.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import { monitorCheckFileSchema } from '../schemas/monitor-check-file.schema.js';

/** The step scripts written as block scalars. */
const scriptKeys = ['before', 'after'] as const;

/** The permissions Node gives a new file, less the user's `umask`. */
const usualFileMode = 0o666;

/** How many Ajv errors a refusal names. */
const reportedErrorCount = 3;

/**
 * Turns check files into YAML and writes a batch of planned files without ever overwriting one (F48 task 954).
 *
 * @remarks
 * Output is deterministic (P3): keys follow the order of appendix A.1 to A.3, never the order the caller built the
 * object in, the text is LF and carries no timestamp. A batch is all or nothing as far as it can be known in
 * advance: every path is checked to stay inside the target directory and to be new, and every check is validated
 * against the schema, before the first file is created.
 */
export class CheckFileWriterService {
  private readonly validateCheck: ValidateFunction<IMonitorCheckFile>;

  /**
   * @param targetDirectory - the directory planned paths are relative to, and may not leave.
   */
  constructor(private readonly targetDirectory: string) {
    this.validateCheck = new Ajv({
      allErrors: true,
      allowUnionTypes: true,
    }).compile<IMonitorCheckFile>(monitorCheckFileSchema);
  }

  /**
   * Renders a check file as YAML.
   *
   * @param check - the check file.
   * @param header - what the header comment names, such as the source it was imported from; may span lines.
   * @returns the `# <header>` comment lines, then the document, with keys in appendix order, step scripts as block
   *   scalars, LF line endings and no timestamp.
   */
  toYaml(check: IMonitorCheckFile, header: string): string {
    const document = new Document(this.orderCheck(check));
    check.steps.forEach((_step, index) => {
      for (const key of scriptKeys) {
        const script = document.getIn(['steps', index, 'scripts', key], true);
        if (isScalar(script)) {
          script.type = Scalar.BLOCK_LITERAL;
        }
      }
    });
    const headerComment = header
      .split(/\r?\n/)
      .map((line) => (line === '' ? '#' : `# ${line}`))
      .join('\n');
    return `${headerComment}\n${document.toString({ lineWidth: 0 })}`;
  }

  /**
   * Writes a batch of planned files, each exclusively.
   *
   * @param files - the files to create; paths are relative to the target directory.
   * @param isDryRun - when `true`, checks everything and reports the planned paths but creates nothing.
   * @returns the outcome. A path outside the target directory, a repeated path, a check that breaks the schema
   *   (`Monitor/ImportFileInvalid`) or a file that already exists (`Monitor/ImportTargetExists`) refuses the whole
   *   batch: nothing is written.
   */
  writeAll(files: readonly IPlannedFile[], isDryRun: boolean): IMonitorWriteOutcome {
    const diagnostics = [...this.findInvalidFiles(files), ...this.findExistingTargets(files)];
    if (diagnostics.length > 0) {
      return { plannedPaths: [], writtenPaths: [], diagnostics, isFailing: true };
    }
    const plannedPaths = files.map((file) => file.path);
    if (isDryRun) {
      return { plannedPaths, writtenPaths: [], diagnostics: [], isFailing: false };
    }
    return this.writeExclusively(files, plannedPaths);
  }

  /**
   * Creates each file with the `wx` flag, so a file that appeared after the pre-check is never overwritten.
   *
   * @param files - the files to create.
   * @param plannedPaths - their paths, in order.
   * @returns the outcome; when a file appeared in the meantime, `Monitor/ImportTargetExists` naming it, with the
   *   paths already created in `writtenPaths`. Any other file-system error propagates.
   */
  private writeExclusively(
    files: readonly IPlannedFile[],
    plannedPaths: readonly string[],
  ): IMonitorWriteOutcome {
    const writtenPaths: string[] = [];
    for (const file of files) {
      const absolutePath = resolve(this.targetDirectory, file.path);
      try {
        mkdirSync(dirname(absolutePath), { recursive: true });
        writeFileSync(absolutePath, file.text, {
          encoding: 'utf8',
          flag: 'wx',
          mode: file.mode ?? usualFileMode,
        });
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
          throw error;
        }
        return {
          plannedPaths,
          writtenPaths,
          diagnostics: [this.toExistsDiagnostic(file.path)],
          isFailing: true,
        };
      }
      writtenPaths.push(file.path);
    }
    return { plannedPaths, writtenPaths, diagnostics: [], isFailing: false };
  }

  /**
   * @param files - the planned files.
   * @returns an error for each file whose path leaves the target directory or repeats an earlier one, or whose
   *   check breaks the schema.
   */
  private findInvalidFiles(files: readonly IPlannedFile[]): IDiagnostic[] {
    const seenPaths = new Set<string>();
    const diagnostics: IDiagnostic[] = [];
    for (const file of files) {
      const problem = this.describeProblem(file, seenPaths);
      seenPaths.add(this.resolveInside(file.path) ?? file.path);
      if (problem !== null) {
        diagnostics.push(
          this.toDiagnostic('Monitor/ImportFileInvalid', `${file.path}: ${problem}`),
        );
      }
    }
    return diagnostics;
  }

  /**
   * @param file - one planned file.
   * @param seenPaths - the resolved paths of the files before it.
   * @returns why the file cannot be written, or `null` when it can.
   */
  private describeProblem(file: IPlannedFile, seenPaths: ReadonlySet<string>): string | null {
    const resolvedPath = this.resolveInside(file.path);
    if (resolvedPath === null) {
      return 'the path is outside the target directory';
    }
    if (seenPaths.has(resolvedPath)) {
      return 'the path is planned more than once';
    }
    if (file.check !== null && !this.validateCheck(file.check)) {
      const errors = (this.validateCheck.errors ?? [])
        .slice(0, reportedErrorCount)
        .map(
          (error) =>
            `${error.instancePath === '' ? '/' : error.instancePath} ${error.message ?? 'is invalid'}`,
        );
      return `the check breaks the check-file schema (${errors.join('; ')})`;
    }
    return null;
  }

  /**
   * @param files - the planned files.
   * @returns an error for each file whose path already exists. Paths outside the target are skipped: they are
   *   already refused.
   */
  private findExistingTargets(files: readonly IPlannedFile[]): IDiagnostic[] {
    return this.findExistingPaths(files).map((path) => this.toExistsDiagnostic(path));
  }

  /**
   * @param files - the planned files.
   * @returns the planned paths that already exist, in order. Paths outside the target are skipped.
   */
  findExistingPaths(files: readonly IPlannedFile[]): string[] {
    return files
      .filter((file) => {
        const resolvedPath = this.resolveInside(file.path);
        return resolvedPath !== null && existsSync(resolvedPath);
      })
      .map((file) => file.path);
  }

  /**
   * @param path - the planned path that already exists.
   * @returns the `Monitor/ImportTargetExists` error naming it.
   */
  private toExistsDiagnostic(path: string): IDiagnostic {
    return this.toDiagnostic(
      'Monitor/ImportTargetExists',
      `${path} already exists and was not overwritten. Move it or choose another directory.`,
    );
  }

  /**
   * @param path - a planned path.
   * @returns the absolute path, or `null` when it leaves the target directory.
   */
  private resolveInside(path: string): string | null {
    const absolutePath = resolve(this.targetDirectory, path);
    const fromTarget = relative(resolve(this.targetDirectory), absolutePath);
    const isInside =
      fromTarget !== '' &&
      fromTarget !== '..' &&
      !fromTarget.startsWith(`..${sep}`) &&
      !isAbsolute(fromTarget);
    return isInside ? absolutePath : null;
  }

  /**
   * @param code - the catalogued `Monitor/...` code.
   * @param message - one sentence, in the user's terms.
   * @returns an error diagnostic with no location.
   */
  private toDiagnostic(code: string, message: string): IDiagnostic {
    return {
      code,
      severity: DiagnosticSeverity.error,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }

  /**
   * @param check - a check file.
   * @returns a copy whose keys are in appendix A.1 order, steps included; an importer's `unconverted:` list (M17
   *   appendix §A.5) comes last, after `steps`, so a long list never pushes the steps down the file.
   */
  private orderCheck(check: IMonitorCheckFile): IMonitorCheckFile {
    return {
      name: check.name,
      description: check.description,
      environment: check.environment,
      schedule: check.schedule && { every: check.schedule.every, cron: check.schedule.cron },
      notify: check.notify,
      slack: check.slack,
      alerts: check.alerts,
      retries: check.retries,
      timeoutMs: check.timeoutMs,
      variables: check.variables,
      steps: check.steps.map((step) => this.orderStep(step)),
      unconverted: check.unconverted?.map((setting) => ({
        from: setting.from,
        field: setting.field,
        sourcePath: setting.sourcePath,
        reason: setting.reason,
        action: setting.action,
      })),
    };
  }

  /**
   * @param step - a step.
   * @returns a copy whose keys are in appendix A.2 order; a marker's `unconverted` follows `name` and `note`.
   */
  private orderStep(step: IMonitorStepConfig): IMonitorStepConfig {
    return {
      name: step.name,
      note: step.note,
      unconverted: step.unconverted && {
        from: step.unconverted.from,
        stepType: step.unconverted.stepType,
        sourcePath: step.unconverted.sourcePath,
        reason: step.unconverted.reason,
        action: step.unconverted.action,
      },
      request: step.request && this.orderRequest(step.request),
      call: step.call,
      with: step.with,
      pause: step.pause,
      use: step.use,
      variables: step.variables,
      if: step.if && { left: step.if.left, is: step.if.is, right: step.if.right },
      steps: step.steps?.map((inner) => this.orderStep(inner)),
      timeoutMs: step.timeoutMs,
      assert: step.assert?.map((assertion) => this.orderAssertion(assertion)),
      extract: step.extract?.map((extraction) => this.orderExtraction(extraction)),
      scripts: step.scripts && { before: step.scripts.before, after: step.scripts.after },
    };
  }

  /**
   * @param request - a request.
   * @returns a copy whose keys are in appendix A.2 order.
   */
  private orderRequest(request: IMonitorRequestConfig): IMonitorRequestConfig {
    return {
      method: request.method,
      url: request.url,
      path: request.path,
      headers: request.headers,
      basicAuth: request.basicAuth && {
        username: request.basicAuth.username,
        password: request.basicAuth.password,
      },
      query: request.query,
      json: request.json,
      form: request.form,
      multipart: request.multipart?.map((part) => ({
        name: part.name,
        value: part.value,
        fileName: part.fileName,
        contentType: part.contentType,
      })),
      text: request.text,
    };
  }

  /**
   * @param assertion - an assertion.
   * @returns a copy whose keys are in appendix A.3 order.
   */
  private orderAssertion(assertion: IMonitorAssertionConfig): IMonitorAssertionConfig {
    return {
      matchesSchema: assertion.matchesSchema,
      source: assertion.source,
      path: assertion.path,
      name: assertion.name,
      is: assertion.is,
      value: assertion.value,
    };
  }

  /**
   * @param extraction - an extraction.
   * @returns a copy whose keys are in appendix A.3 order.
   */
  private orderExtraction(extraction: IMonitorExtractionConfig): IMonitorExtractionConfig {
    return {
      from: extraction.from,
      path: extraction.path,
      name: extraction.name,
      as: extraction.as,
    };
  }
}
