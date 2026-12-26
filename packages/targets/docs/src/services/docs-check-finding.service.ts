import {
  DiagnosticSeverity,
  type IChildProcessOutcome,
  type IProjectCheckFinding,
} from '@stainlex/writer-kit';

import {
  docsListedProblems,
  docsOutputHeadLines,
  docsOutputTailLines,
  docsVerifyScriptPath,
} from '../constants/docs-site-check.constant.js';
import type {
  DocsSiteProblem,
  IDocsRouteMissing,
  IDocsSampleInvalid,
  IDocsToolMissing,
} from '../interfaces/i-docs-site-problem.js';

/** What to do about a step that was stopped. */
const timeoutFix =
  'The site may be fine and only too large for the limit: build it yourself in its folder, or pass --skip-tests, which leaves out its install and its build.';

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
   * @param fix - what to do next, unless the step was stopped at the time limit.
   * @returns a `Docs/SiteBuildFailed` Error whose message holds the start and the end of the output.
   */
  toBuildFailure(
    problem: string,
    outcome: IChildProcessOutcome,
    fix: string,
  ): IProjectCheckFinding {
    const ending = `${problem} (${this.describeEnding(outcome)}).`;
    const output = this.shortenOutput(outcome);
    return {
      code: 'Docs/SiteBuildFailed',
      severity: DiagnosticSeverity.error,
      message: output === '' ? ending : `${ending} Its output:\n${output}`,
      fix: outcome.timedOut ? timeoutFix : fix,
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
            message: `The built docs site has no page of the API reference in '${problem.directory}': its config does not call stainlexDocs().`,
            fix: `Add to astro.config.mjs, the second line inside starlight({ ... }):\n${integrationLines.join('\n')}`,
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
        return [this.toToolFinding(problem.tool)];
      case 'routeMissing':
      case 'sampleInvalid':
        return [];
    }
  }

  /** Says whose samples were not checked. Most machines have no PowerShell 7, so for that it is a Note. */
  private toToolFinding(tool: IDocsToolMissing['tool']): IProjectCheckFinding {
    return tool === 'bash'
      ? {
          code: 'Toolchain/NotFound',
          severity: DiagnosticSeverity.warning,
          message:
            'The curl samples of the docs site were not checked: no bash that works was found.',
          fix: 'Install bash (Git for Windows has one), or set STAINLEX_TOOLCHAIN_BASH to it, and build again.',
        }
      : {
          code: 'Toolchain/NotFound',
          severity: DiagnosticSeverity.note,
          message:
            'The PowerShell samples of the docs site were not checked: PowerShell 7 (pwsh) was not found.',
          fix: 'To have them checked, install PowerShell 7 so that pwsh is on PATH, and build again.',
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
        message: `The built docs site lacks ${this.count(problems.length, 'page')} of the API reference:\n${this.list(
          problems.map(({ file, page }) => `${file}: ${page}`),
        )}`,
        fix: 'A page or plugin of your own may take the same address: rename it, or move the reference with stainlexDocs({ basePath }). If there is none, report it to stainlex.',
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
        message: `${this.count(problems.length, 'HTTP sample')} of the docs site cannot be parsed:\n${this.list(
          problems.map(
            ({ stainlessPath, snippet, message }) => `${stainlessPath}, ${snippet}: ${message}`,
          ),
        )}`,
        fix: 'Look at the example values of these methods in the spec, and report the sample to stainlex.',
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

  /** Keeps the first and the last lines of the output that say anything, and counts those between. */
  private shortenOutput({ output }: IChildProcessOutcome): string {
    const lines = output.split(/\r\n?|\n/).filter((line) => line.trim() !== '');
    const leftOut = lines.length - docsOutputHeadLines - docsOutputTailLines;
    return leftOut <= 0
      ? lines.join('\n')
      : [
          ...lines.slice(0, docsOutputHeadLines),
          `[... ${this.count(leftOut, 'line')} ...]`,
          ...lines.slice(-docsOutputTailLines),
        ].join('\n');
  }
}
