import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  cliResultSchemaVersion,
  type IBuildRequest,
  type IMigrateExportCheckRequest,
  type IMigrateOutcome,
} from '@stainlex/core';
import { type Command, Option } from 'commander';

import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMigrateCommandOptions } from '../interfaces/i-migrate-command-options.js';
import type { IMigrateJsonReport } from '../interfaces/i-migrate-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';

/** The file names `--out` writes into its directory. */
const markdownReportFileName = 'migration-report.md';
const jsonReportFileName = 'migration-report.json';

/**
 * Adds `stainlex migrate` to the program (F46, F42), calling the pipeline, printing its report and
 * recording its exit code on the run.
 */
export class MigrateCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `migrate [--out <dir>] [--write] [--check-export [--repo <path>]...]`: reads the config and the spec, prints the migration report as
   * Markdown (or JSON under `--format json`), writes both files under `--out`, and exits `1` on any
   * unsuppressed Error or Fatal (an X7 Fatal included). It changes no other file, except the config under `--write`.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the command calls the pipeline for and records its exit code on.
   * @param toBuildRequest - turns the global flags into the pipeline's request.
   */
  register(
    program: Command,
    commandRun: ICommandRun,
    toBuildRequest: (globals: ICliOptions) => IBuildRequest,
  ): void {
    const migrate = this.addExportOptions(
      program
        .command('migrate')
        .summary(
          'Report how every key of an existing stainless.yml and every spec extension is handled.',
        )
        .description(
          'Reads an existing `stainless.yml` and spec and reports how stainlex handles every config key and every spec extension: honoured, renamed, unsupported and so on. With `--check-export` it also checks that your Stainless export is complete. Use it first when you move a project from Stainless.',
        )
        .option('--out <dir>', 'also write migration-report.md and migration-report.json to <dir>')
        .option(
          '--write',
          'also rewrite the config: rename targets.node to targets.typescript',
          false,
        ),
    );
    migrate.action(async (options: IMigrateCommandOptions, command: Command) => {
      this.assertExportFlags(command, options);
      const globals = command.optsWithGlobals<ICliOptions>();
      const { startDirectory, configOverride, specOverrides, isVerbose, allowRemoteRefs } =
        toBuildRequest(globals);
      const outcome = await commandRun.stainlexCore.migrate({
        startDirectory,
        configOverride,
        specOverrides,
        isVerbose,
        allowRemoteRefs,
        isWrite: options.write,
        exportCheck: this.toExportCheck(commandRun.startDirectory, options),
      });
      const json = this.toJsonText(outcome);
      if (options.out !== undefined) {
        const directory = resolve(commandRun.startDirectory, options.out);
        this.writeReports(directory, outcome.markdown, json);
      }
      for (const rewrite of outcome.appliedRewrites) {
        const dropped =
          outcome.droppedNodeEdition === null
            ? ''
            : ` (dropped edition ${outcome.droppedNodeEdition})`;
        this.diagnosticsReporterService.writeErr(`migrate --write applied: ${rewrite}${dropped}\n`);
      }
      commandRun.exitCode = this.exitCodeService.resolveMigrateExitCode(outcome);
      this.diagnosticsReporterService.writeOut(
        globals.format === OutputFormat.json ? json : outcome.markdown,
      );
    });
  }

  /** Adds `--check-export` and the flags that say what it checks. */
  private addExportOptions(command: Command): Command {
    return command
      .option(
        '--check-export',
        'also check the Stainless export: the config, the spec, the mirrors, open conflict PRs and the release snapshot',
        false,
      )
      .addOption(
        new Option(
          '--repo <path>',
          'a mirrored SDK repository (git clone --mirror) to check with --check-export; repeatable',
        )
          .argParser((path: string, paths: string[]) => [...paths, path])
          .default([]),
      )
      .option(
        '--config-repo <path>',
        'the repository the config was cloned from, to check its history with --check-export',
      )
      .option(
        '--transformed-spec <path>',
        'the exported transformed spec, checked by --check-export (location UNCONFIRMED)',
      )
      .option(
        '--build-record <path>',
        'the exported build record, checked by --check-export (location UNCONFIRMED)',
      );
  }

  /**
   * Refuses the export flags without `--check-export`, so none is silently ignored (P1).
   *
   * @throws CommanderError, a usage error (exit `2`).
   */
  private assertExportFlags(command: Command, options: IMigrateCommandOptions): void {
    const hasExportFlag =
      options.repo.length > 0 ||
      options.configRepo !== undefined ||
      options.transformedSpec !== undefined ||
      options.buildRecord !== undefined;
    if (!options.checkExport && hasExportFlag) {
      command.error(
        'error: --repo, --config-repo, --transformed-spec and --build-record need --check-export.',
        { exitCode: ExitCode.usage, code: 'stainlex.exportFlag' },
      );
    }
  }

  /** The export check's request, its paths made absolute against where stainlex was run; `null` without `--check-export`. */
  private toExportCheck(
    startDirectory: string,
    options: IMigrateCommandOptions,
  ): IMigrateExportCheckRequest | null {
    if (!options.checkExport) {
      return null;
    }
    const absolute = (path: string | undefined): string | null =>
      path === undefined ? null : resolve(startDirectory, path);
    return {
      repositoryPaths: options.repo.map((path) => resolve(startDirectory, path)),
      configRepositoryPath: absolute(options.configRepo),
      transformedSpecPath: absolute(options.transformedSpec),
      buildRecordPath: absolute(options.buildRecord),
    };
  }

  /** The JSON document: the report with the result schema's version in front, two-space indented. */
  private toJsonText(outcome: IMigrateOutcome): string {
    const document: IMigrateJsonReport = {
      schemaVersion: cliResultSchemaVersion,
      ...outcome.report,
    };
    return `${JSON.stringify(document, null, 2)}\n`;
  }

  /** Writes both reports into a directory, creating it, with the text exactly as printed (LF only). */
  private writeReports(directory: string, markdown: string, json: string): void {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, markdownReportFileName), markdown);
    writeFileSync(join(directory, jsonReportFileName), json);
  }
}
