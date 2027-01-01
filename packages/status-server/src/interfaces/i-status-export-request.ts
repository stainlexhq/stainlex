/** What somebody wants of an export (F50, design appendix §C, `status export`). */
export interface IStatusExportRequest {
  /** Whether the subscribers, and what was sent to each, stay inside. */
  isWithoutSubscribers: boolean;
}
