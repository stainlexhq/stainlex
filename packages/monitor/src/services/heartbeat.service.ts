import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import {
  heartbeatFailedCode,
  heartbeatNoFailUrlReason,
  heartbeatPingAttempts,
  heartbeatPingTimeoutMs,
} from '../constants/heartbeat.constant.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { historyUnwritableCode } from '../constants/run-history.constant.js';
import {
  webhookAcceptedStatusCeiling,
  webhookAcceptedStatusFloor,
  webhookServerErrorStatus,
} from '../constants/webhook-alert.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IHeartbeatResult } from '../interfaces/i-heartbeat-result.js';
import type { IHeartbeatScope } from '../interfaces/i-heartbeat-scope.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/**
 * The heartbeat (F48, M17 design 2 §6.3, D144): after a finished run, or a daemon pass with nothing due, one `GET` to
 * the URL the user configured in `config.yml`, so the service the user chose alerts when the pings stop.
 *
 * @remarks
 * `failUrl` is pinged instead of `url` when the monitor itself is impaired; a failing check is not an impairment,
 * because the alert channels report it. Without `failUrl` an impaired run pings nothing, and the missing ping alerts.
 * Stainlex ships no URL of its own (P8). The heartbeat fails open: a failed ping is a `Monitor/HeartbeatFailed`
 * Warning, which never changes whether the run fails. A reason never holds the URL or another secret.
 */
export class HeartbeatService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly redaction = new SecretRedactionService();

  /**
   * @param httpRequester - makes the ping; specs pass a loopback-only requester.
   */
  constructor(private readonly httpRequester: IHttpRequester) {}

  /**
   * Pings the heartbeat after a finished run's state, history and report are written, and adds the outcome to the
   * report.
   *
   * @param report - the run's final report, its write diagnostics included.
   * @param scope - the run's request (its directory and environment), its settings and its redaction set.
   * @param signal - aborts the ping.
   * @returns the report unchanged when `config.yml` sets no heartbeat; else the report with its `heartbeat` and, for a
   *   failed ping, one `Monitor/HeartbeatFailed` Warning. `isFailing` is not changed.
   */
  async recordHeartbeat(
    report: IMonitorRunReport,
    scope: IRunCompletionScope,
    signal: AbortSignal,
  ): Promise<IMonitorRunReport> {
    const heartbeat = await this.pingHeartbeat(
      {
        config: scope.settings.heartbeat,
        isImpaired: this.isImpaired(report.diagnostics, report.deliveries ?? []),
        environment: scope.request.environment,
        redactionSet: scope.links.redactionSet,
      },
      signal,
    );
    if (heartbeat === null) {
      return report;
    }
    const failure =
      heartbeat.status === HeartbeatStatus.failed
        ? [this.buildFailedDiagnostic(heartbeat, scope.request.checkDirectory)]
        : [];
    return { ...report, diagnostics: [...report.diagnostics, ...failure], heartbeat };
  }

  /**
   * Whether the monitor itself is impaired (design 2 §6.3).
   *
   * @param diagnostics - the run's diagnostics; every one is a `Monitor/*` diagnostic.
   * @param deliveries - the run's alert deliveries.
   * @returns `true` for an Error diagnostic (an unwritable state among them), `Monitor/HistoryUnwritable` or a failed
   *   delivery; a failed check is a result, never a diagnostic, so it is not an impairment.
   */
  isImpaired(
    diagnostics: readonly IDiagnostic[],
    deliveries: readonly IDeliveryResult[],
  ): boolean {
    return (
      diagnostics.some(
        ({ severity, code }) =>
          severity === DiagnosticSeverity.error || code === historyUnwritableCode,
      ) || deliveries.some(({ status }) => status === DeliveryStatus.failed)
    );
  }

  /**
   * Pings `url`, or `failUrl` when the monitor is impaired: one `GET` with no body, 10 s timeout, retried once on a
   * network error or a `5xx`.
   *
   * @param scope - the heartbeat config, whether the monitor is impaired, the environment and the secrets to redact.
   * @param signal - aborts the ping.
   * @returns `null` when no heartbeat is configured; `notConfigured` when the monitor is impaired and no `failUrl` is
   *   set (nothing is pinged); `pinged` for a `2xx`; else `failed` with a redacted reason, an unset variable included.
   *   The result's `url` is always the `{{env.NAME}}` reference, never the URL.
   */
  async pingHeartbeat(
    scope: IHeartbeatScope,
    signal: AbortSignal,
  ): Promise<IHeartbeatResult | null> {
    const { config } = scope;
    if (config === undefined) {
      return null;
    }
    const reference = scope.isImpaired ? config.failUrl : config.url;
    if (reference === undefined) {
      return {
        status: HeartbeatStatus.notConfigured,
        url: config.url,
        reason: heartbeatNoFailUrlReason,
      };
    }
    // The loader refuses a heartbeat URL that is not exactly `{{env.NAME}}`, so the name is always found.
    const name = envReferencePattern.exec(reference)?.[1] ?? '';
    const reason = await this.pingVariable(name, scope.environment, signal);
    return reason === null
      ? { status: HeartbeatStatus.pinged, url: reference, reason: null }
      : {
          status: HeartbeatStatus.failed,
          url: reference,
          reason: this.redactReason(reason, name, scope),
        };
  }

  /**
   * Pings the URL a variable holds.
   *
   * @returns `null` once a `2xx` answers; else why not, an unset variable included, not yet redacted.
   */
  private async pingVariable(
    name: string,
    environment: Readonly<Record<string, string>>,
    signal: AbortSignal,
  ): Promise<string | null> {
    const url = environment[name] ?? '';
    return url === ''
      ? `the heartbeat URL variable ${name} is not set`
      : this.sendPing(url, signal);
  }

  /** A failure's reason with the heartbeat URL and every secret of the run replaced by its `{{env.NAME}}`. */
  private redactReason(reason: string, name: string, scope: IHeartbeatScope): string {
    const own = this.redaction.buildRedactionSet(scope.environment, [name]);
    const secrets = [...own.secrets, ...scope.redactionSet.secrets].sort(
      (a, b) => b.value.length - a.value.length,
    );
    return this.redaction.redact(reason, { secrets });
  }

  /**
   * Sends the `GET`, once more after a network error or a `5xx`.
   *
   * @returns `null` once a `2xx` answers; else why the last attempt failed, not yet redacted.
   */
  private async sendPing(url: string, signal: AbortSignal): Promise<string | null> {
    let reason = '';
    for (let attempt = 0; attempt < heartbeatPingAttempts; attempt += 1) {
      const exchange = await this.httpRequester.send(
        {
          method: 'GET',
          url,
          headers: {},
          body: null,
          timeoutMs: heartbeatPingTimeoutMs,
          allowedHosts: [],
        },
        signal,
      );
      if (exchange.failure !== null) {
        reason = exchange.failure.reason;
        continue;
      }
      const { status } = exchange;
      if (status >= webhookAcceptedStatusFloor && status < webhookAcceptedStatusCeiling) {
        return null;
      }
      reason = `the heartbeat URL answered HTTP ${status}`;
      if (status < webhookServerErrorStatus) {
        return reason;
      }
    }
    return reason;
  }

  /** The `Monitor/HeartbeatFailed` Warning of a failed ping, located at `config.yml`'s `heartbeat`. */
  private buildFailedDiagnostic(heartbeat: IHeartbeatResult, checkDirectory: string): IDiagnostic {
    return this.diagnostics.build(
      heartbeatFailedCode,
      DiagnosticSeverity.warning,
      `The heartbeat ping to ${heartbeat.url} failed: ${heartbeat.reason ?? 'no reason given'}. The run's result stands; the heartbeat service alerts on the missing ping.`,
      { file: `${checkDirectory}/${settingsFileName}`, line: 1, column: 1, keyPath: 'heartbeat' },
    );
  }
}
