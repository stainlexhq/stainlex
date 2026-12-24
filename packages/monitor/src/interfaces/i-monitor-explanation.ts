import type { ICheckExplanation } from './i-check-explanation.js';
import type { IDeliveryResult } from './i-delivery-result.js';

/**
 * What `monitor explain` says about a run report (F48, appendix D.2, design §12).
 */
export interface IMonitorExplanation {
  /** One explanation per failed check, in the report's order. */
  checks: ICheckExplanation[];
  /** The alert deliveries that failed, in the report's order, so a missed alert is named (M17 design §5.8). */
  failedDeliveries: IDeliveryResult[];
}
