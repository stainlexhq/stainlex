import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IScratchFile } from '@stainlex/surface';

import { ParityCheckStatus } from '../enums/parity-check-status.enum.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { WireRecordingUnavailableException } from '../exceptions/wire-recording-unavailable.exception.js';
import type { IParityComparison } from '../interfaces/i-parity-comparison.js';
import type { ISkippedTestRule } from '../interfaces/i-skipped-test-rule.js';

/** What an exception of this recording names as the thing that could not run. */
const recordingName = "the baseline's skipped tests";

/**
 * Switches on the skipped mock tests of a scratch copy of the baseline.
 *
 * @param directory - the scratch copy, whose test files are rewritten. Never an SDK repository.
 * @param files - its test files.
 * @param rule - how the target writes a skip.
 * @returns every test file, as the copy now holds it.
 * @throws WireRecordingUnavailableException when no test was skipped, so there is nothing to record.
 */
export async function switchOnSkippedTests(
  directory: string,
  files: readonly IScratchFile[],
  rule: ISkippedTestRule,
): Promise<IScratchFile[]> {
  const switched = files.map((file) => {
    const text = file.bytes.toString('utf8');
    const running = rule.filePattern.test(file.path)
      ? text.replaceAll(rule.skipPattern, rule.replacement)
      : text;
    return running === text ? file : { path: file.path, bytes: Buffer.from(running, 'utf8') };
  });
  const changed = switched.filter((file) => !files.includes(file));
  if (changed.length === 0) {
    throw new WireRecordingUnavailableException(
      recordingName,
      'the baseline holds no test its generator skipped',
    );
  }
  await Promise.all(changed.map(({ path, bytes }) => writeFile(join(directory, path), bytes)));
  return switched;
}

/**
 * Refuses a recording in which the baseline sent nothing: it proves nothing, whatever the reason.
 *
 * @param comparison - checks 1 and 3 on the switched-on tests.
 * @throws WireRecordingUnavailableException when check 3 ran on no request, or did not run although
 *   check 1 found nothing. A check 3 that did not run because check 1 failed is left to the result,
 *   which names check 1's differences and has no parity.
 */
export function assertRequestsRecorded(comparison: IParityComparison): void {
  const wire = comparison.checks.find(({ check }) => check === ParityCheckKind.wire);
  const hasRun = wire !== undefined && wire.status !== ParityCheckStatus.notRun;
  const isEmpty = hasRun
    ? (comparison.baselineRequestCount ?? 0) === 0
    : comparison.differences.length === 0;
  if (isEmpty) {
    throw new WireRecordingUnavailableException(
      recordingName,
      wire?.reason ?? 'they were switched on and sent no request',
    );
  }
}
