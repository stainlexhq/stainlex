import {
  DiagnosticSeverity,
  type IChildProcessOutcome,
  type IProjectCheckFinding,
} from '@stainlex/writer-kit';

import {
  docsListedProblems,
  docsOutputTailLines,
  docsVerifyScriptPath,
} from '../constants/docs-site-check.constant.js';
import type {
  DocsSiteProblem,
  IDocsRouteMissing,
  IDocsSampleInvalid,
} from '../interfaces/i-docs-site-problem.js';

/** The two lines a site's config needs, which the scaffold's config has. */
const integrationLines = [
  "import { stainlexDocs } from './src/stainlex/index.ts';",
  'plugins: [stainlexDocs()],',
];

/**
 * Turns how a step of the docs check ended into findings (M20 task 1553): the output of a failed install
 * or build, and the lines `verify.mjs` prints.
 */
export class DocsCheckFindingService {
  /**
   * Describes a failed step.
   *
   * @param problem - what failed, such as `astro build` failing, as a sentence without its full stop.
   * @param outcome - how the command ended.
   * @param fix - what to do next.
   * @returns a `Docs/SiteBuildFailed` Error with the end of the output.
   */
  toBuildFailure(
    problem: string,
    outcome: IChildProcessOutcome,
    fix: string,
  ): IProjectCheckFinding {
    return {
      code: 'Docs/SiteBuildFailed',
      severity: DiagnosticSeverity.error,
      message: `${problem} (${this.describeEnding(outcome)}).`,
      fix,
      detail: this.readTail(outcome),
    };
  }

  /**
   * Reads what `verify.mjs` found.
   *
   * @param outcome - how it ended.
   * @returns one finding per kind of problem, naming the first few; a `Docs/SiteBuildFailed` Error when
   *   the script itself stopped.
   */
  readVerification(outcome: IChildProcessOutcome): readonly IProjectCheckFinding[] {
    const problems = this.parseProblems(outcome.stdout);
    if (outcome.exitCode !== 0 && problems.length === 0) {
      return [
        this.toBuildFailure(
          'The check of the built docs site stopped before its end',
          outcome,
          `Run \`node ${docsVerifyScriptPath} dist\` in the site's folder to see it, and build again.`,
        ),
      ];
    }
    return [
      ...problems.flatMap((problem) => this.toSingleFinding(problem)),
      ...this.toRouteFinding(problems.filter((problem) => problem.kind === 'routeMissing')),
      ...this.toSampleFinding(problems.filter((problem) => problem.kind === 'sampleInvalid')),
    ];
  }

  /** Reads the lines that are problems. A line of anything else, such as a Node warning, is skipped. */
  private parseProblems(output: string): readonly DocsSiteProblem[] {
    return output
      .split(/\r?\n/)
      .filter((line) => line.startsWith('{"kind":'))
      .map((line) => JSON.parse(line) as DocsSiteProblem);
  }

  /** Describes a problem that is found at most once. */
  private toSingleFinding(problem: DocsSiteProblem): readonly IProjectCheckFinding[] {
    switch (problem.kind) {
      case 'integrationMissing':
        return [
          {
            code: 'Docs/IntegrationMissing',
            severity: DiagnosticSeverity.error,
            message:
              'The built docs site has no page of the API reference: its config does not call stainlexDocs().',
            fix: `Add to astro.config.mjs, the second line inside starlight({ ... }):\n${integrationLines.join('\n')}`,
            detail: `No page of the reference is in '${problem.directory}'.`,
          },
        ];
      case 'siteMissing':
        return [
          {
            code: 'Docs/IntegrationMissing',
            severity: DiagnosticSeverity.note,
            message: `The docs site was built, but not to '${problem.directory}', so its pages were not checked.`,
            fix: `Check it yourself in the site's folder: node ${docsVerifyScriptPath} <the folder it is built to>`,
          },
        ];
      case 'toolMissing':
        return problem.tool === 'bash' ? [this.toBashFinding()] : [];
      case 'routeMissing':
      case 'sampleInvalid':
        return [];
    }
  }

  private toBashFinding(): IProjectCheckFinding {
    return {
      code: 'Toolchain/NotFound',
      severity: DiagnosticSeverity.warning,
      message: 'The curl samples of the docs site were not checked: bash was not found.',
      fix: 'Install bash (Git for Windows has one), or set STAINLEX_TOOLCHAIN_BASH to it, and build again.',
    };
  }

  private toRouteFinding(problems: readonly IDocsRouteMissing[]): readonly IProjectCheckFinding[] {
    if (problems.length === 0) {
      return [];
    }
    return [
      {
        code: 'Docs/RouteMissing',
        severity: DiagnosticSeverity.error,
        message: `The built docs site lacks ${this.count(problems.length, 'page')} of the API reference.`,
        fix: 'A page or plugin of your own may take the same address: rename it, or move the reference with stainlexDocs({ basePath }). If there is none, report it to stainlex.',
        detail: this.list(problems.map(({ file, page }) => `${file}: ${page}`)),
      },
    ];
  }

  private toSampleFinding(
    problems: readonly IDocsSampleInvalid[],
  ): readonly IProjectCheckFinding[] {
    if (problems.length === 0) {
      return [];
    }
    return [
      {
        code: 'Docs/SnippetParseFailed',
        severity: DiagnosticSeverity.error,
        message: `${this.count(problems.length, 'HTTP sample')} of the docs site cannot be parsed.`,
        fix: 'Look at the example values of these methods in the spec, and report the sample to stainlex.',
        detail: this.list(
          problems.map(
            ({ stainlessPath, snippet, message }) => `${stainlessPath}, ${snippet}: ${message}`,
          ),
        ),
      },
    ];
  }

  private count(count: number, noun: string): string {
    return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
  }

  /** Joins the first few lines, and counts the rest. */
  private list(lines: readonly string[]): string {
    const listed = lines.slice(0, docsListedProblems);
    const rest = lines.length - listed.length;
    return [...listed, ...(rest === 0 ? [] : [`and ${String(rest)} more`])].join('\n');
  }

  private describeEnding({ timedOut, spawnError, exitCode, signal }: IChildProcessOutcome): string {
    if (timedOut) {
      return 'it ran past the time limit and was stopped';
    }
    return (
      spawnError ??
      (exitCode === null
        ? `it was stopped by ${signal ?? 'a signal'}`
        : `exit code ${String(exitCode)}`)
    );
  }

  /** Reads the last lines of the output that say anything. */
  private readTail({ output }: IChildProcessOutcome): string {
    return output
      .split(/\r\n?|\n/)
      .filter((line) => line.trim() !== '')
      .slice(-docsOutputTailLines)
      .join('\n');
  }
}
