import type { IDowntime } from './i-downtime.js';

/** One planned downtime in a list of them, without its timeline (F50, design appendix §D, screen 5). */
export type IDowntimeListEntry = Pick<
  IDowntime,
  | 'id'
  | 'name'
  | 'state'
  | 'startedAt'
  | 'resolvedAt'
  | 'scheduledFor'
  | 'scheduledUntil'
  | 'components'
>;
