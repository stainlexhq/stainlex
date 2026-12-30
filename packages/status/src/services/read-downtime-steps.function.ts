import { usualTelling } from '../constants/usual-telling.constant.js';
import type { IDowntimeSteps } from '../interfaces/i-downtime-steps.js';

/**
 * Reads the steps of a downtime as the database has them (F50, appendix §A, column `stepsJson`).
 *
 * @param stepsJson - the column.
 * @returns the steps. A downtime from before there were subscribers says nothing of telling them, so it is as usual.
 */
export function readDowntimeSteps(stepsJson: string): IDowntimeSteps {
  const kept = JSON.parse(stepsJson) as Omit<IDowntimeSteps, 'telling'> & Partial<IDowntimeSteps>;
  return { ...kept, telling: kept.telling ?? usualTelling };
}
