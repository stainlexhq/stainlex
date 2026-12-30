/**
 * One outage of one check: an unbroken run of failures, from its first failed run to the pass that ended it (F50,
 * appendix 2 §G). The check is the state entry that holds the record.
 *
 * @remarks
 * A skipped run says nothing about the service, so it neither opens nor ends an outage and is not counted.
 */
export interface IOutageRecord {
  /** The start of its first failed run, ISO 8601 UTC. */
  startedAt: string;
  /** The start of the run that passed again, ISO 8601 UTC; `null` while the outage lasts. */
  endedAt: string | null;
  /** Its failed runs, skipped ones left out. */
  failedRuns: number;
  /** Whether every failed run so far was slow: only response-time assertions failed (`OutageLogService.isSlowRun`). */
  isSlowOnly: boolean;
}
