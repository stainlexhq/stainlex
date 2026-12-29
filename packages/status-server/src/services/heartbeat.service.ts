import type { IHttpRequester } from '@stainlex/monitor';
import { logLine, StatusConfigPart, toSafeText } from '@stainlex/status';

import type { ITickLoopOptions } from '../interfaces/i-tick-loop-options.js';
import type { TeamAlertService } from './team-alert.service.js';

/** How long one ping may take. */
const pingTimeoutMs = 10_000;

/** The first ping and one more, so that one lost packet does not alert the team. */
const pingAttempts = 2;

/**
 * Pings an outside service after each good tick (F50, design part 3 §16.1), so that somebody notices when this server
 * falls silent.
 *
 * @remarks
 * Whoever has the address can ping it, so it is a secret and in no message.
 */
export class HeartbeatService {
  /**
   * @param url - `heartbeatUrl` of `status.yml`.
   * @param httpRequester - makes the call.
   * @param alerts - tells the team when the service does not answer.
   * @param reportFailure - writes a line to the log.
   */
  constructor(
    private readonly url: string,
    private readonly httpRequester: IHttpRequester,
    private readonly alerts: TeamAlertService,
    private readonly reportFailure: ITickLoopOptions['reportFailure'],
  ) {}

  /**
   * Pings once, and a second time when that fails. It never rejects.
   *
   * @param signal - ends it when the server stops.
   */
  async ping(signal: AbortSignal): Promise<void> {
    let problem: string | null = null;
    for (let attempt = 0; attempt < pingAttempts; attempt += 1) {
      problem = await this.findProblem(signal);
      if (signal.aborted) return;
      if (problem === null) {
        await this.alerts.tellBack(StatusConfigPart.heartbeat);
        return;
      }
    }
    const reason = toSafeText(problem ?? '', [this.url]);
    this.reportFailure(logLine`The heartbeat was not delivered: ${reason}`);
    await this.alerts.tellStopped(StatusConfigPart.heartbeat, reason);
  }

  /** Makes one call; gives why it did not count, or `null`. */
  private async findProblem(signal: AbortSignal): Promise<string | null> {
    const { failure, status } = await this.httpRequester.send(
      {
        method: 'GET',
        url: this.url,
        headers: {},
        body: null,
        timeoutMs: pingTimeoutMs,
        allowedHosts: [],
      },
      signal,
    );
    if (failure !== null) return failure.reason;
    return status >= 200 && status < 300 ? null : `the service answered HTTP ${String(status)}`;
  }
}
