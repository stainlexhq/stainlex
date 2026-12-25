import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { type IOutputFile, snippetUnitDirectory, TargetCheckStep } from '@stainlex/writer-kit';

import { snippetTypeCheckFailedCode } from '../constants/target-check-codes.constant.js';
import { SnippetCheckOutputException } from '../exceptions/snippet-check-output.exception.js';
import type { ISnippetCheckRequest } from '../interfaces/i-snippet-check-request.js';
import type { IFullCheckCommandOutcome } from '../interfaces/i-full-check-command-outcome.js';
import type { ISnippetError } from '../interfaces/i-snippet-error.js';
import type { CheckCommandRunnerService } from './check-command-runner.service.js';

/**
 * A compiler line that names a snippet unit: `snippets/<stem>.<ext>` (tsc, pyright) or
 * `snippets/<stem>/main.go` (`go vet`), followed by the position. The stem is everything before the
 * extension, and may hold dots (`accounts.list.default`); the line is kept from `snippets/` on.
 */
const unitLinePattern = new RegExp(
  `(${snippetUnitDirectory}[\\\\/](.+?)(?:\\.[A-Za-z]+|[\\\\/]main\\.go)[:(].*)$`,
);

/** How many lines of one snippet's errors its finding names; the rest are counted. */
const shownLinesPerSnippet = 3;

/** How much of unreadable output an internal fault quotes. */
const faultOutputChars = 2000;

/** The fix every `Snippet/TypeCheckFailed` suggests. */
const typeCheckFailedFix =
  'Correct the method, its readme.example_requests values or its x-stainless-snippets entry, or the SDK, so the snippet compiles.';

/**
 * Type-checks every generated snippet of an SDK writer against its SDK: one unit per snippet in the
 * check-only directory, one run of the writer's `snippetCheckCommand` over them all, and one
 * `Snippet/TypeCheckFailed` per failing snippet, naming its method (F36, M8 task 717).
 *
 * @remarks
 * - It adds no checker: the command is the target's own toolchain, `tsc`, `pyright` or `go vet`,
 *   run by the runner as every check command is, and the units and configs come from the writer
 *   (`buildSnippetCheckFiles`), so a docs target (M20 S6) checks any writer the same way.
 * - Like a README block, a failing snippet is an Error finding and does not fail the target's
 *   checks, so the SDK is still written.
 * - One process with N units, not N: each unit is a module or package of its own, so an error is
 *   attributed by file name, and the cost is one compiler start whatever the model holds.
 */
export class SnippetCheckService {
  /**
   * @param checkCommandRunnerService - runs the command, and finds an installed package for the
   *   check-only configs.
   */
  constructor(private readonly checkCommandRunnerService: CheckCommandRunnerService) {}

  /**
   * Type-checks a writer's snippets and reports each one that does not compile.
   *
   * @param request - the writer, the SDK model, the SDK directory and the check-only directory.
   * @param collector - receives one `Snippet/TypeCheckFailed` per failing snippet, in the order the
   *   compiler first names them.
   * @throws ToolchainNotFoundException when the command's toolchain is not on the machine.
   * @throws CheckCommandUnavailableException when the command is not installed, or did not run to
   *   its end.
   * @throws SnippetCheckOutputException when the command fails without naming a snippet unit.
   */
  async check(request: ISnippetCheckRequest, collector: DiagnosticCollector): Promise<void> {
    const { writer, model, sdkPath, configDirectory, checkEnvironment } = request;
    const { snippetCheckCommand: command, target } = writer;
    if (command === null) {
      return;
    }
    const files = writer.buildSnippetCheckFiles(model, {
      sdkPath,
      configDirectory,
      resolvePackageDirectory: (packageName) =>
        this.checkCommandRunnerService.resolveInstalledPath(target, packageName),
    });
    if (files.length === 0) {
      return;
    }
    await this.writeFiles(configDirectory, files);
    const outcome = await this.checkCommandRunnerService.runCommand(
      {
        target,
        step: TargetCheckStep.lint,
        workingDirectory: configDirectory,
        environment: {},
        checkEnvironment,
      },
      command,
    );
    if (outcome.succeeded) {
      return;
    }
    this.reportFailures(target, outcome, collector);
  }

  /**
   * Turns a failed run into one finding per failing snippet.
   *
   * @param target - the target whose snippets were checked.
   * @param outcome - how the run ended and what it printed.
   * @param collector - receives the findings.
   * @throws SnippetCheckOutputException when the output names no snippet unit.
   */
  private reportFailures(
    target: string,
    outcome: IFullCheckCommandOutcome,
    collector: DiagnosticCollector,
  ): void {
    const errors = this.parseErrors(outcome.output);
    if (errors.length === 0) {
      throw new SnippetCheckOutputException(
        `${outcome.summary}: ${outcome.output.slice(0, faultOutputChars)}`,
      );
    }
    for (const stem of [...new Set(errors.map((error) => error.stem))]) {
      collector.add(
        this.toTypeCheckFailure(
          target,
          stem,
          errors.filter((error) => error.stem === stem),
        ),
      );
    }
  }

  /**
   * Writes the units and configs into the check-only directory.
   *
   * @param configDirectory - the check-only directory.
   * @param files - the files, with paths relative to it.
   */
  private async writeFiles(configDirectory: string, files: readonly IOutputFile[]): Promise<void> {
    for (const { path, content } of files) {
      await mkdir(dirname(join(configDirectory, path)), { recursive: true });
      await writeFile(join(configDirectory, path), content, 'utf8');
    }
  }

  /**
   * Reads the lines of a failed run that name a snippet unit.
   *
   * @param output - what the command printed, LF only.
   * @returns each such line with its unit, in the order printed.
   */
  private parseErrors(output: string): readonly ISnippetError[] {
    return output.split('\n').flatMap((text) => {
      const match = unitLinePattern.exec(text);
      return match === null ? [] : [{ stem: match[2] ?? '', line: (match[1] ?? '').trim() }];
    });
  }

  /**
   * Describes one failing snippet as its `Snippet/TypeCheckFailed`.
   *
   * @param target - the target whose snippet failed.
   * @param stem - the unit's stem: the method's dotted path, then the snippet's name.
   * @param errors - the unit's lines: the first few are named, the rest counted.
   */
  private toTypeCheckFailure(
    target: string,
    stem: string,
    errors: readonly ISnippetError[],
  ): IDiagnostic {
    const separatorIndex = stem.lastIndexOf('.');
    const method = stem.slice(0, separatorIndex);
    const snippetName = stem.slice(separatorIndex + 1);
    const shown = errors.slice(0, shownLinesPerSnippet).map(({ line }) => line);
    const hiddenCount = errors.length - shown.length;
    const more = hiddenCount > 0 ? `, and ${hiddenCount} more.` : '';
    return {
      code: snippetTypeCheckFailedCode,
      severity: DiagnosticSeverity.error,
      message: `The ${target} snippet for method ${method} (${snippetName}) does not type-check: ${shown.join('; ')}${more}`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: typeCheckFailedFix,
    };
  }
}
