import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IMonitorHttpExchange } from '@stainlex/monitor';
import { type ILiveDocument, thisMachineHosts } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { doctorLimits } from '../constants/doctor-limits.constant.js';
import { doctorWords } from '../constants/doctor-words.constant.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorOptions } from '../interfaces/i-doctor-options.js';
import type { DoctorRequestService } from './doctor-request.service.js';
import { formatMoment } from './format-moment.function.js';
import { parseLiveDocument } from './parse-live-document.function.js';

const { error, note, warning } = DiagnosticSeverity;

/** The checks of `status doctor` about the admin: that it runs, that people can sign in, and its proxies (F50, part 3 §16.1). */
export class DoctorAdminService implements IDoctorPart {
  /**
   * @param options - the addresses and the public store.
   * @param requests - opens the admin as a browser does.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly options: IDoctorOptions,
    private readonly requests: DoctorRequestService,
    private readonly clock: IClock,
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
        failure: { code: null, severity: note, nextStep: proxy.nextStep },
        run: () => Promise.resolve(this.checkProxies(adminUrl)),
      },
    ];
  }

  private async checkAdmin(adminUrl: string): Promise<IDoctorFinding[]> {
    const health = await this.requests.open(`${adminUrl}/healthz`);
    const text = new TextDecoder().decode(health.body).trim();
    if (health.status === 503 && text === 'unhealthy') {
      return [{ code: 'Status/AdminUnreachable', severity: error, ...doctorWords.admin.idle }];
    }
    return health.status === 200 && text === 'healthy'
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

  /** Tells a server that does not run from an address that does not lead to it, by what it last wrote to the store. */
  private async describeSilence(
    adminUrl: string,
    health: IMonitorHttpExchange,
  ): Promise<IDoctorFinding> {
    const { down, hidden, onlyHere } = doctorWords.admin;
    const reason = this.requests.describe(health);
    const live = await this.readLiveDocument();
    const seenAtMs = live?.writer === 'admin' ? Date.parse(live.checkedAt) : null;
    const isAlive =
      seenAtMs !== null && this.clock.now().getTime() - seenAtMs < doctorLimits.serverAliveForMs;
    if (isAlive && thisMachineHosts.has(new URL(adminUrl).hostname)) {
      return { code: null, severity: note, ...onlyHere(adminUrl) };
    }
    const lastSeen = seenAtMs === null ? null : formatMoment(seenAtMs);
    return {
      ...{ code: 'Status/AdminUnreachable', severity: error },
      ...(isAlive ? hidden(adminUrl, reason) : down(reason, lastSeen)),
    };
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
  private checkProxies(adminUrl: string): IDoctorFinding[] {
    const { config, isProxySeen } = this.options;
    const hasProxy = isProxySeen || adminUrl.startsWith('https://');
    return config.trustedProxies > 0 || !hasProxy
      ? []
      : [
          {
            ...{ code: 'Status/ProxyNotTrusted', severity: warning },
            ...doctorWords.proxy.notTrusted(isProxySeen),
          },
        ];
  }
}
