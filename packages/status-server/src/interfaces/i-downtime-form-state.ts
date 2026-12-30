import type { IDowntime } from '@stainlex/status';

import type { SafeHtml } from '../services/safe-html.function.js';
import type { IDowntimeCheck } from './i-downtime-check.js';
import type { IDowntimeValues } from './i-downtime-values.js';

/** The form of a downtime as it is to be drawn (F50, design appendix §D, screens 4 and 5). */
export interface IDowntimeFormState {
  /** The downtime it changes; `null` for a new one. */
  downtime: IDowntime | null;
  /** What the fields hold. */
  values: IDowntimeValues;
  /** What they held at first, or hold on the page by now. */
  seen: IDowntimeValues;
  /** What is said about the values. */
  check: IDowntimeCheck;
  /** The revision of the page the person has seen. */
  seenRevision: number;
  /** The id of the change, when the form was sent and did nothing; left out for a new one. */
  changeId?: string;
  /** Whether nobody has sent it yet, so that the script may load it again or put back what was typed before. */
  isFresh: boolean;
  /** Whether somebody else came first, so that the person decides between the two versions. */
  isConflict: boolean;
  /** What stands beside the form in place of the preview. */
  aside?: SafeHtml;
}
