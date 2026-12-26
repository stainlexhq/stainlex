import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

import { settingsFileName } from '../constants/monitor-settings.constant.js';

import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IRunscopeImportOutcome } from '../interfaces/i-runscope-import-outcome.js';
import type { IRunscopeImportRequest } from '../interfaces/i-runscope-import-request.js';
import type { IRunscopeImportRun } from '../interfaces/i-runscope-import-run.js';
import type { IRunscopeImportScope } from '../interfaces/i-runscope-import-scope.js';
import type { IRunscopeImportSource } from '../interfaces/i-runscope-import-source.js';
import { trimTrailingSeparators } from '../constants/path-separator.constant.js';
import { CheckFileWriterService } from './check-file-writer.service.js';
import type { RunscopeBucketPullService } from './runscope-bucket-pull.service.js';
import { toSlug } from './check-name.function.js';
import type { RunscopeExportReaderService } from './runscope-export-reader.service.js';
import type { RunscopeImportPlannerService } from './runscope-import-planner.service.js';

/** The bucket folder when neither a bucket key nor an export folder gives a usable name. */
const fallbackBucketSlug = 'runscope';

/**
 * @param startDirectory - what a relative path is resolved against.
 * @param path - an export file.
 * @returns how the report names it: its folder and its name, so the line is the same on every machine.
 */
const toFileLabel = (startDirectory: string, path: string): string =>
  `${basename(dirname(resolve(startDirectory, path)))}/${basename(path)}`;

/**
 * `stainlex monitor import runscope` (F48 task 961, design §9, appendix F.1): reads the export files and pulls the
 * `--bucket`, plans the import, and writes it through the check-file writer, never over a file.
 *
 * @remarks
 * `--dry-run` plans and checks the whole batch and writes nothing; the outcome carries the report text either way, so
 * the command can print it. The Runscope token is read by the pull from the request's environment and goes nowhere
 * else.
 */
export class RunscopeImportService {
  /**
   * @param reader - reads the export files.
   * @param pull - pulls the bucket through the Runscope API.
   * @param planner - maps, moves secrets and renders.
   * @param parts - the stainlex version the report names, and the start directory a relative path is resolved against.
   */
  constructor(
    private readonly reader: RunscopeExportReaderService,
    private readonly pull: RunscopeBucketPullService,
    private readonly planner: RunscopeImportPlannerService,
    private readonly parts: Pick<IMonitorModuleParts, 'generatorVersion' | 'startDirectory'>,
  ) {}

  /** What a relative path is resolved against. */
  private get startDirectory(): string {
    return this.parts.startDirectory ?? '.';
  }

  /**
   * Converts Runscope tests to check files.
   *
   * @param request - the export files or the bucket, the token variable, `--out` and `--dry-run`.
   * @returns the writer's outcome with its paths prefixed by the `--out` directory as given (as `generate` reports
   *   them), the report text and each test's fidelity. A file that already exists refuses the whole batch with
   *   `Monitor/ImportTargetExists`.
   * @throws ImportFileInvalidException - for an export file that is not a Runscope shape.
   * @throws RunscopeTokenMissingException - with `--bucket` and no token.
   * @throws RunscopeRequestFailedException - when a pull request fails.
   */
  async importRunscope(request: IRunscopeImportRequest): Promise<IRunscopeImportOutcome> {
    const run = await this.planImport(request);
    const reportText = run.plannedFiles.at(-1)?.text ?? '';
    const outcome = new CheckFileWriterService(
      resolve(this.startDirectory, request.outputDirectory),
    ).writeAll(run.plannedFiles, request.isDryRun);
    const directory = trimTrailingSeparators(request.outputDirectory);
    const withDirectory = (paths: readonly string[]): string[] =>
      paths.map((path) => `${directory}/${path}`);
    return {
      ...outcome,
      plannedPaths: withDirectory(outcome.plannedPaths),
      writtenPaths: withDirectory(outcome.writtenPaths),
      reportText,
      fidelity: run.fidelity,
    };
  }

  /**
   * Reads, pulls and plans the import, writing nothing.
   *
   * @param request - as {@link importRunscope}'s.
   * @returns the planned files, the report last, with the findings and the fidelity.
   */
  async planImport(request: IRunscopeImportRequest): Promise<IRunscopeImportRun> {
    const read = this.reader.read(request.filePaths);
    const pulled = await this.pull.pull(request);
    const source: IRunscopeImportSource = {
      tests: [...read.tests, ...pulled.tests],
      environments: [...read.environments, ...pulled.environments],
      schedules: [...read.schedules, ...pulled.schedules],
      unknownFields: [
        ...read.unknownFields.map((field) => ({
          ...field,
          source: toFileLabel(this.startDirectory, field.source),
        })),
        ...pulled.unknownFields,
      ],
    };
    return this.planner.plan(source, this.resolveScope(request));
  }

  /**
   * @param request - the import request.
   * @returns the bucket folder (the bucket key, else the first export file's folder) and the report's source line.
   */
  private resolveScope(request: IRunscopeImportRequest): IRunscopeImportScope {
    const [firstPath] = request.filePaths;
    const folder =
      firstPath === undefined ? '' : basename(dirname(resolve(this.startDirectory, firstPath)));
    const sources = [
      ...request.filePaths.map((path) => toFileLabel(this.startDirectory, path)),
      ...(request.bucketKey === null ? [] : [`bucket ${request.bucketKey}`]),
    ];
    const slug = toSlug(request.bucketKey ?? folder);
    return {
      bucketSlug: slug === '' ? fallbackBucketSlug : slug,
      source: sources.join(', '),
      isSettingsFilePresent: existsSync(
        resolve(this.startDirectory, request.outputDirectory, settingsFileName),
      ),
      version: this.parts.generatorVersion,
    };
  }
}
