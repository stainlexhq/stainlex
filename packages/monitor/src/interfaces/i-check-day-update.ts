import type { IDiagnostic } from '@stainlex/diagnostics';

import type { ICheckDayRead } from './i-check-day-read.js';

/**
 * What changing one daily file came to (F50, appendix 2 §G).
 */
export interface ICheckDayUpdate {
  /** Whether the store confirmed that it holds the change. */
  isWritten: boolean;
  /** The day as it is stored now; `null` when that is not known. */
  stored: ICheckDayRead | null;
  /** What to do when the store has no place for daily files yet; `null` for every other store. */
  unsupportedProblem: string | null;
  /** The Warnings raised. */
  warnings: IDiagnostic[];
}
