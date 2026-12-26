import type { DiffReportService, IBuildOutcome } from '@stainlex/core';
import {
  DiagnosticCollector,
  type DiagnosticJsonService,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { describe, expect, it, vi } from 'vitest';

import type { IChildProcessOutcome } from '../../../../packages/writer-kit/src/index.js';
import { DocsCheckFindingService } from '../../../../packages/targets/docs/src/services/docs-check-finding.service.js';
import { processOutputStreams } from '../constants/process-output-streams.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/** How a command that printed this ended. */
function endingWith(output: string): IChildProcessOutcome {
  return {
    exitCode: 1,
    signal: null,
    timedOut: false,
    spawnError: null,
    stdout: output,
    stderr: '',
    output,
    outputHead: output,
    outputChars: output.length,
    isOutputCut: false,
  };
}

/** What a user reads without `--debug` after a failed check of the docs site (M20 task 1553). */
describe('the text of a failed docs check', () => {
  const findingService = new DocsCheckFindingService();

  /** Prints a build whose docs target was written and has these findings. */
  function print(findings: ReturnType<DocsCheckFindingService['readVerification']>): string {
    const reporter = new DiagnosticsReporterService(
      {} as DiagnosticJsonService,
      {} as DiffReportService,
      processOutputStreams,
    );
    // The build's own collector, which refuses a severity the catalogue does not list.
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    for (const finding of findings) {
      const location = { spec: null, config: null, surface: null };
      collector.add({ ...finding, location, target: 'docs' });
    }
    const outcome: IBuildOutcome = {
      diagnostics: collector.list(),
      isFailing: true,
      writtenTargets: [],
      failedTargets: ['docs', 'python'],
      writtenFailedTargets: [
        {
          target: 'docs',
          outputPath: 'docs',
          fileCount: 45,
          hasCheckCommands: false,
          uncheckedReason: null,
          ownedOutput: null,
        },
      ],
      error: null,
    };
    const writeOut = vi.spyOn(reporter, 'writeOut').mockImplementation(() => undefined);
    reporter.reportOutcome(outcome, OutputFormat.pretty, ExitCode.failed, {
      debug: false,
      verbose: false,
    });
    return writeOut.mock.calls.map(([text]) => text).join('');
  }

  it('shows the file and the line that Astro names', () => {
    const output = endingWith('[mdx] Expected a closing tag for <b>\n  at guides/start.mdx:12:3\n');

    const text = print([findingService.toBuildFailure('It does not build', output, 'Fix it.')]);

    expect(text).toContain('  [mdx] Expected a closing tag for <b>\n');
    expect(text).toContain('guides/start.mdx:12:3\n  fix: Fix it.');
  });

  it.each([
    [
      { kind: 'routeMissing', file: 'api/pets/index.html', page: 'pets (http)' },
      'api/pets/index.html: pets (http)',
    ],
    [
      {
        kind: 'sampleInvalid',
        snippet: 'http.curl default',
        stainlessPath: 'pets',
        message: 'EOF',
      },
      'pets, http.curl default: EOF',
    ],
  ])('names what %j is about', (problem, line) => {
    const findings = findingService.readVerification(endingWith(JSON.stringify(problem)));

    expect(print(findings)).toContain(`\n  ${line}\n`);
  });

  it('names each parser that is missing', () => {
    const lines = ['bash', 'pwsh'].map((tool) => JSON.stringify({ kind: 'toolMissing', tool }));

    const text = print(findingService.readVerification(endingWith(lines.join('\n'))));

    expect(text).toContain('warning Toolchain/NotFound [docs]\n  The curl samples');
    expect(text).toContain('note Toolchain/NotFound [docs]\n  The PowerShell samples');
  });

  it('says that the site was written, and only of another target that it was not', () => {
    const text = print([]);

    expect(text).toContain('Wrote docs to docs (45 files); its check failed.\n');
    expect(text).not.toContain('Did not write docs');
    expect(text).toContain('Did not write python: ');
  });
});
