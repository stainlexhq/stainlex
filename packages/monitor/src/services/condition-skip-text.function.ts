import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';

/**
 * One line per condition block whose `if` did not hold, shared by the Slack card, the HTML run report and
 * `monitor explain` (M17 design 2 §8.3), such as `condition false: steps 4–6 skipped`.
 *
 * @remarks
 * A block's steps follow its own step, and a block holds no block, so the steps it skipped are the `skipped` run right
 * after a block step whose evidence says it did not hold, up to the first importer marker skipped for being one: a
 * top-level marker after the block is not the block's (M17 design 2 §8.6). A check skipped by its pre-flight has no
 * evidence, so it gets no line.
 *
 * @param steps - the steps of the check's last attempt, in order.
 * @returns `condition false: step <n> skipped` or `condition false: steps <first>–<last> skipped` per such block, in
 *   step order; empty when every block held.
 */
export function describeSkippedBlocks(steps: readonly IMonitorStepResult[]): string[] {
  return steps.flatMap((step, position) => {
    if (step.condition?.isMet !== false) {
      return [];
    }
    const following = steps.slice(position + 1);
    const ended = following.findIndex(
      ({ status, isUnconverted }) => status !== MonitorStepStatus.skipped || isUnconverted === true,
    );
    const skipped = ended === -1 ? following : following.slice(0, ended);
    return [`condition false: ${describeRange(skipped.map(({ index }) => index))} skipped`];
  });
}

/** `step <n>` for one index, `steps <first>–<last>` for more. */
function describeRange(indexes: readonly number[]): string {
  const [first] = indexes;
  const last = indexes.at(-1);
  return first === last ? `step ${String(first)}` : `steps ${String(first)}–${String(last)}`;
}
