import { dirname, join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import type { IParityFixtureRequest, ParityRunnerService } from '@stainlex/migrate';

import type { IParityRunOutcome } from './interfaces/i-parity-run-outcome.js';

/**
 * The fixtures whose baseline ships every mock test as skipped (hypeman's config sets
 * `settings.disable_mock_tests`, D108), so `ParityRunnerService.recordSkippedTests` records them
 * beside the three checks (F46, T3).
 */
export const skippedTestFixtures: readonly string[] = ['hypeman-ts-22f83f9d', 'hypeman-go-0.21.0'];

/** The file the separate recording's result is written to, beside `parity-result.json`. */
const skippedTestsResultFile = 'skipped-tests-result.json';

/**
 * Records what a fixture's skipped mock tests send, when the fixture is one of
 * `skippedTestFixtures`.
 *
 * @param parityRunner - the target's runner.
 * @param request - the request the three checks ran on. Its diagnostics stay its own: this recording's
 *   go to a collector that is dropped, as its result names every difference.
 * @returns the recording's result under the key a run's outcome holds it by, or no key for any other
 *   fixture.
 * @throws WireRecordingUnavailableException when the switched-on tests sent nothing.
 */
export async function recordSkippedTestFixture(
  parityRunner: ParityRunnerService,
  request: IParityFixtureRequest,
): Promise<Pick<IParityRunOutcome, 'skippedTestsResult'>> {
  if (!skippedTestFixtures.includes(request.fixture)) {
    return {};
  }
  return {
    skippedTestsResult: await parityRunner.recordSkippedTests({
      ...request,
      resultPath: join(dirname(request.resultPath), skippedTestsResultFile),
      collector: new DiagnosticCollector(diagnosticCatalogue),
    }),
  };
}
