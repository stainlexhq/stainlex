import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IMonitorHttpExchange } from '@stainlex/monitor';
import { type ILiveDocument, thisMachineHosts } from '@stainlex/status';

import { forwardedCountHeader } from '../constants/forwarded-count-header.constant.js';
import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { DoctorRequestService } from './doctor-request.service.js';
import { formatMoment } from './format-moment.function.js';
import { parseLiveDocument } from './parse-live-document.function.js';

const { error, note, warning } = DiagnosticSeverity;

/** @returns what `/healthz` says, without the line's end. */
function readHealth({ body }: IMonitorHttpExchange): string {
  return new TextDecoder().decode(body).trim();
}

/** Whether our server answers, and does its work. Another program can answer here too, so its word counts. */
function isHealthy(health: IMonitorHttpExchange): boolean {
  return health.status === 200 && readHealth(health) === 'healthy';
}

/** Whether our server answers, but has not finished its work lately. */
function isIdle(health: IMonitorHttpExchange): boolean {
  return health.status === 503 && readHealth(health) === 'unhealthy';
}

/** The checks of `status doctor` about the admin: that it runs, that people can sign in, and its proxies (F50, part 3 §16.1). */
export class DoctorAdminService implements IDoctorPart {
  /**
   * @param options - the addresses and the public store.
   * @param requests - opens the admin as a browser does.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly requests: DoctorRequestService,
  ) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { adminUrl } = this.options.config;
    if (adminUrl === undefined) {
      return [];
    }
    const { admin, proxy } = doctorWords;
    return [
      {
        name: admin.name,
        failure: { code: 'Status/AdminUnreachable', severity: error, nextStep: admin.nextStep },
        run: () => this.checkAdmin(adminUrl.replace(/\/$/, '')),
      },
      {
        name: proxy.name,
        failure: { code: 'Status/CheckNotMade', severity: note, nextStep: proxy.nextStep },
        run: () => this.checkProxies(adminUrl.replace(/\/$/, '')),
      },
    ];
  }

  private async checkAdmin(adminUrl: string): Promise<IDoctorFinding[]> {
    const health = await this.requests.open(`${adminUrl}/healthz`);
    if (isIdle(health)) {
      return [{ code: 'Status/AdminUnreachable', severity: error, ...doctorWords.admin.idle }];
    }
    return isHealthy(health)
      ? this.checkSignIn(`${adminUrl}/sign-in`)
      : [await this.describeSilence(adminUrl, health)];
  }

  private async checkSignIn(address: string): Promise<IDoctorFinding[]> {
    const { noOwner, noSignIn } = doctorWords.admin;
    const answer = await this.requests.open(address);
    if (answer.status === 200) {
      return [];
    }
    // The admin answers this way until it has its first owner, and never after that.
    return answer.status === 401
      ? [{ code: null, severity: note, ...noOwner }]
      : [
          {
            ...{ code: null, severity: warning },
            ...noSignIn(address, this.requests.describe(answer)),
          },
        ];
  }

  /**
   * Tells a server that does not run from an address that does not lead to it: by asking the server itself, past every
   * proxy. What it last wrote says nothing about now, since it can have stopped a moment ago.
   */
  private async describeSilence(
    adminUrl: string,
    health: IMonitorHttpExchange,
  ): Promise<IDoctorFinding> {
    const { down, hidden, onlyHere } = doctorWords.admin;
    const reason = this.requests.describe(health);
    const ownHealth = await this.requests.open(`${this.options.serverUrl}/healthz`);
    if (isIdle(ownHealth)) {
      return { code: 'Status/AdminUnreachable', severity: error, ...doctorWords.admin.idle };
    }
    if (!isHealthy(ownHealth)) {
      const live = await this.readLiveDocument();
      const lastSeen = live?.writer === 'admin' ? formatMoment(Date.parse(live.checkedAt)) : null;
      return { code: 'Status/AdminUnreachable', severity: error, ...down(reason, lastSeen) };
    }
    return thisMachineHosts.has(new URL(adminUrl).hostname)
      ? { code: 'Status/CheckNotMade', severity: note, ...onlyHere(adminUrl) }
      : { code: 'Status/AdminUnreachable', severity: error, ...hidden(adminUrl, reason) };
  }

  /** @returns what the server writes to the store with every tick; `null` when there is none or the store cannot be read. */
  private async readLiveDocument(): Promise<ILiveDocument | null> {
    // The check of the store says what is wrong with it.
    const file = await this.options.stores.page
      ?.open()
      .read('live.json')
      .catch(() => null);
    return parseLiveDocument(file?.text ?? '');
  }

  /**
   * The server itself speaks only http. So an https address says that a proxy is there, on a host that sees no request.
   */
  private async checkProxies(adminUrl: string): Promise<IDoctorFinding[]> {
    const { config, isProxySeen } = this.options;
    const { trustedProxies } = config;
    const { fewer, notTrusted } = doctorWords.proxy;
    const finding = { code: 'Status/ProxyNotTrusted', severity: warning } as const;
    if (trustedProxies > 0) {
      const count = await this.countArrivingAddresses(adminUrl);
      return count === null || count >= trustedProxies
        ? []
        : [{ ...finding, ...fewer(trustedProxies, count) }];
    }
    const hasProxy = isProxySeen || adminUrl.startsWith('https://');
    return hasProxy ? [{ ...finding, ...notTrusted(isProxySeen) }] : [];
  }

  /** @returns how many addresses come with a request that takes the way of a browser; `null` when our server does not say. */
  private async countArrivingAddresses(adminUrl: string): Promise<number | null> {
    const { headers } = await this.requests.open(`${adminUrl}/healthz`);
    const count = headers[forwardedCountHeader.toLowerCase()];
    return count === undefined ? null : Number(count);
  }
}
