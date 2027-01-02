import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';

/** The JSON report the parity runner's jest command writes into the tree it runs in. */
const jestReportFile = '.stainlex-jest-report.json';

/**
 * DIAGNOSTIC FOR ONE PARITY RUN, TO BE REVERTED: keeps jest's report of a run with a failed test, and
 * the query encoder that SDK shipped, beside the results, which CI uploads. The runner deletes both with
 * its scratch tree, and a parity result names a failed test without its reason.
 *
 * @param runner - runs the processes.
 * @param resultsDirectory - where the files go.
 * @returns the same runner, which also keeps them.
 */
export const keepFailedJestReports = (
  runner: IProcessRunner,
  resultsDirectory: string,
): IProcessRunner => ({
  run: async (request: IChildProcessRequest): Promise<IChildProcessOutcome> => {
    const outcome = await runner.run(request);
    const reportPath = join(request.cwd, jestReportFile);
    const encoderPath = join(request.cwd, 'src/internal/utils/query.ts');
    if (outcome.exitCode !== 0 && existsSync(reportPath) && existsSync(encoderPath)) {
      const report: unknown = JSON.parse(readFileSync(reportPath, 'utf8'));
      const queryEncoder = readFileSync(encoderPath, 'utf8');
      mkdirSync(resultsDirectory, { recursive: true });
      writeFileSync(
        join(resultsDirectory, `query-encoder-diagnostic-${basename(request.cwd)}.json`),
        JSON.stringify({ report, queryEncoder }, null, 2),
      );
    }
    return outcome;
  },
});
