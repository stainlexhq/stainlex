/**
 * The run history part of `@stainlex/monitor`'s public surface (F48 M17, task 1210), re-exported whole by `index.ts`:
 * the store port and its file adapter, the record and summary shapes, the key and text rules every store shares, and
 * the services that build records and fold summaries, and the dashboard built from them (task 1215). Kept in its own
 * file so the package barrel stays under the file-size cap.
 */
export type { IRunHistoryStore } from './ports/run-history-store.port.js';
export type { IAlertClaimStore } from './ports/alert-claim-store.port.js';
export type { IAlertClaim } from './interfaces/i-alert-claim.js';
export { AlertClaimKind } from './enums/alert-claim-kind.enum.js';
export { ClaimCreateOutcome } from './enums/claim-create-outcome.enum.js';
export { alertClaimsKept } from './constants/quorum.constant.js';
export type { IRunHistoryRecord } from './interfaces/i-run-history-record.js';
export type { IRunHistoryCheck } from './interfaces/i-run-history-check.js';
export type { IRunHistoryCheckFailure } from './interfaces/i-run-history-check-failure.js';
export type { IRunFailureDetail } from './interfaces/i-run-failure-detail.js';
export type { IRunHistorySummary } from './interfaces/i-run-history-summary.js';
export type { IRunHistoryCheckSummary } from './interfaces/i-run-history-check-summary.js';
export type { IRunHistoryResult } from './interfaces/i-run-history-result.js';
export type { IRunHistoryDay } from './interfaces/i-run-history-day.js';
export type { ICheckDay } from './interfaces/i-check-day.js';
export type { ICheckDayFigures } from './interfaces/i-check-day-figures.js';
export type { ICheckDayRead } from './interfaces/i-check-day-read.js';
export type { ICountedRun } from './interfaces/i-counted-run.js';
export { checkDaySchemaVersion, checkDaysKept } from './constants/check-day.constant.js';
export { parseCheckDayText, toCheckDayText } from './services/check-day-text.function.js';
export type { IRunHistoryLastFailure } from './interfaces/i-run-history-last-failure.js';
export type { IRunHistorySummaryRead } from './interfaces/i-run-history-summary-read.js';
export type { IRunHistorySource } from './interfaces/i-run-history-source.js';
export type { IRunHistoryScope } from './interfaces/i-run-history-scope.js';
export type { IDeliveryResult } from './interfaces/i-delivery-result.js';
export { AlertChannelKind } from './enums/alert-channel-kind.enum.js';
export { AlertEventKind } from './enums/alert-event-kind.enum.js';
export { DeliveryStatus } from './enums/delivery-status.enum.js';
export {
  defaultFailureDetailKept,
  defaultHistoryKeepDays,
  historyConflictCode,
  historyLatencyBucketBoundsMs,
  historyRecentKept,
  historyUnreadableCode,
  historyUnwritableCode,
} from './constants/run-history.constant.js';
export {
  toCheckDayKey,
  toCheckDayPrefix,
  toClaimKey,
  toClaimPrefix,
  toClaimsPrefix,
  toFailureDetailKey,
  toFailureDetailPrefix,
  toFailureLocationPrefix,
  toRunDayPrefix,
  toRunRecordKey,
  toSummaryKey,
  toSummaryPrefix,
} from './services/run-history-key.function.js';
export {
  parseAlertClaimText,
  parseRunFailureDetailText,
  parseRunHistorySummaryText,
  toRunHistoryText,
} from './services/run-history-text.function.js';
export { createRunHistoryProgress } from './services/run-write-progress.function.js';
export { RunHistoryService } from './services/run-history.service.js';
export { RunHistorySummaryService } from './services/run-history-summary.service.js';
export { FileRunHistoryStore } from './services/file.run-history-store.js';
export type { IMonitorDashboardRequest } from './interfaces/i-monitor-dashboard-request.js';
export type { IDashboardModel } from './interfaces/i-dashboard-model.js';
export type { IDashboardCheck } from './interfaces/i-dashboard-check.js';
export type { IDashboardCheckLocation } from './interfaces/i-dashboard-check-location.js';
export type { IDashboardLastFailure } from './interfaces/i-dashboard-last-failure.js';
export type { IDashboardUptime } from './interfaces/i-dashboard-uptime.js';
export type { IDashboardUnavailableHistory } from './interfaces/i-dashboard-unavailable-history.js';
export type { IDashboardPage } from './interfaces/i-dashboard-page.js';
export {
  dashboardCheckDirectory,
  dashboardFailureDetailKept,
  dashboardIndexPath,
  dashboardUnwritableCode,
} from './constants/dashboard.constant.js';
export { DashboardModelService } from './services/dashboard-model.service.js';
export { HtmlDashboardService } from './services/html-dashboard.service.js';
export { MonitorDashboardService } from './services/monitor-dashboard.service.js';
export * from './status-feed.exports.js';
