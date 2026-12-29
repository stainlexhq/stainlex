import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { DomainException } from '@stainlex/diagnostics';
import {
  type IMonitorCore,
  type IMonitorRunReport,
  type IMonitorRunOnceRequest,
  type IRunOnceSummary,
  serverlessHostTimeLimitMs,
  summariseRunOnce,
} from '@stainlex/monitor';

import {
  monitorServeAllInterfaces,
  monitorServeRunFailedMessage,
  monitorServeRunPath,
  monitorServeSingleFlightMessage,
} from '../constants/monitor-serve.constant.js';
import type { IMonitorServeError } from '../interfaces/i-monitor-serve-error.js';

/**
 * Serves `POST /run` for Cloud Run: each call runs the due checks once (F48, M16 design §8).
 *
 * @remarks
 * No authentication here: Cloud Run's IAM and the Cloud Scheduler's OIDC token guard the endpoint, and the deploy
 * makes the service private. One run at a time (single flight): a call while one runs gets `429` and runs nothing.
 * Each run has a deadline under Cloud Run's 300 s request limit (F50, appendix 2 §G). No response carries a check's body, a secret or an error's text.
 */
export class MonitorServeService {
  private inFlight: Promise<void> | null = null;

  /**
   * @param monitor - the monitor whose `runOnce` runs the checks, state and reports kept where `request` names.
   * @param request - what every call runs: the same due checks of one directory.
   * @param onRunFailed - told, with one secret-free line, of a run that rejected without being aborted (the daemon's
   *   `reportPassFailure` path).
   * @param onRunCompleted - told of the report of each run that completed, to write its failed deliveries and a failed
   *   heartbeat to stderr.
   */
  constructor(
    private readonly monitor: Pick<IMonitorCore, 'runOnce'>,
    private readonly request: Omit<IMonitorRunOnceRequest, 'hostTimeLimitMs'>,
    private readonly onRunFailed: (line: string) => void,
    private readonly onRunCompleted: (report: IMonitorRunReport) => void,
  ) {}

  /**
   * Listens until `signal` aborts, then abandons the run in flight and closes the server.
   *
   * @param port - the port to listen on; `0` picks a free one.
   * @param signal - the first SIGINT or SIGTERM, which is also the run's signal: an interrupted run sends nothing and
   *   writes neither the state nor a report, as the daemon's does.
   * @param onListening - told the bound port once the server accepts calls.
   * @returns once the server is closed; rejects when it cannot listen, such as on a port in use.
   */
  async serve(
    port: number,
    signal: AbortSignal,
    onListening?: (boundPort: number) => void,
  ): Promise<void> {
    const server = createServer((request, response) => {
      void this.handle(request, response, signal);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, monitorServeAllInterfaces, resolve);
    });
    const address = server.address();
    onListening?.(typeof address === 'object' && address !== null ? address.port : port);
    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
      }
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
    const closed = new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await this.inFlight?.catch(() => undefined);
    server.closeAllConnections();
    await closed;
  }

  /** Routes one call: `POST /run` runs; any other method or path is `404`. */
  private async handle(
    request: IncomingMessage,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<void> {
    request.resume();
    if (request.method !== 'POST' || request.url?.split('?')[0] !== monitorServeRunPath) {
      response.writeHead(404).end();
      return;
    }
    if (this.inFlight !== null) {
      this.answer(response, 429, { error: monitorServeSingleFlightMessage });
      return;
    }
    const runRequest = { ...this.request, hostTimeLimitMs: serverlessHostTimeLimitMs };
    this.inFlight = this.monitor.runOnce(runRequest, signal).then(
      (report) => {
        this.onRunCompleted(report);
        this.answer(response, 200, summariseRunOnce(report));
      },
      (error: Error) => {
        if (!signal.aborted) {
          this.onRunFailed(`The run failed: ${this.describeFailure(error)}.`);
        }
        this.answer(response, 500, { error: monitorServeRunFailedMessage });
      },
    );
    try {
      await this.inFlight;
    } catch {
      response.destroy();
    } finally {
      this.inFlight = null;
    }
  }

  /** The secret-free name of a failure: a `DomainException`'s code, else the error's `name`; never its message. */
  private describeFailure(error: Error): string {
    return error instanceof DomainException ? error.code : error.name;
  }

  /** Writes one JSON answer. */
  private answer(
    response: ServerResponse,
    status: number,
    body: IRunOnceSummary | IMonitorServeError,
  ): void {
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  }
}
