/**
 * The settings-file part of `@stainlex/monitor`'s public surface (F48, M17 design §3.3, appendix §B), re-exported
 * whole by `index.ts`: the shape and the JSON Schema of `monitors/config.yml`, and what the status page checks its own
 * host file with (F50, task 1739): the one form of a secret reference and the builder of located diagnostics. Kept
 * in its own file so the package barrel stays under the file-size cap; every name here is part of the package's exports
 * exactly as if `index.ts` listed it.
 */
export { envReferencePattern } from './constants/monitor-literal.constant.js';
export { PagerDutySeverity } from './enums/pagerduty-severity.enum.js';
export type { IMonitorChannelConfig } from './interfaces/i-monitor-channel-config.js';
export type { IMonitorEmailChannelConfig } from './interfaces/i-monitor-email-channel-config.js';
export type { IMonitorHeartbeatConfig } from './interfaces/i-monitor-heartbeat-config.js';
export type { IMonitorHistoryConfig } from './interfaces/i-monitor-history-config.js';
export type { IMonitorPagerDutyChannelConfig } from './interfaces/i-monitor-pagerduty-channel-config.js';
export type { IMonitorQuorumConfig } from './interfaces/i-monitor-quorum-config.js';
export type { IMonitorSettingsFile } from './interfaces/i-monitor-settings-file.js';
export type { IMonitorWebhookChannelConfig } from './interfaces/i-monitor-webhook-channel-config.js';
export { monitorSettingsFileSchema } from './schemas/monitor-settings.schema.js';
export { CheckFileDiagnosticService } from './services/check-file-diagnostic.service.js';
