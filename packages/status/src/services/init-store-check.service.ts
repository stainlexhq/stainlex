import { DiagnosticSeverity, DomainException, type IDiagnostic } from '@stainlex/diagnostics';
import type { IHttpRequester, IMonitorHttpExchange } from '@stainlex/monitor';
import type { IRandom } from '@stainlex/writer-kit';

import type { IStatusInitAddresses } from '../interfaces/i-status-init-addresses.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import type { StoreConditionCheckService } from './store-condition-check.service.js';
import { createStatusId } from './status-id.function.js';

/** The front page's key. */
const frontPageKey = 'index.html';

/** How long the public address may take to answer. */
const addressTimeoutMs = 10_000;

/** Some stores send the cross-origin header only to a request from another origin. */
const otherOrigin = 'https://example.com';

/** The longest a front page may be kept, in seconds: what it is stored with. */
const longestFrontPageAge = 30;

/**
 * Tries the public store and its address before `status init` writes anything (F50, design part 1 §0.1 and §5.1).
 */
export class InitStoreCheckService {
  /**
   * @param conditionCheckService - tests that the store keeps the conditions of a write.
   * @param httpRequester - opens the public address.
   * @param random - names the page that is put there for the test.
   */
  constructor(
    private readonly conditionCheckService: Pick<StoreConditionCheckService, 'check'>,
    private readonly httpRequester: IHttpRequester,
    private readonly random: IRandom,
  ) {}

  /**
   * Tries the store: writes, reads, lists and deletes a file. Then opens the page's address and looks for the store's
   * front page there; if there is none yet, one is put there for the moment and deleted again.
   *
   * @param target - the store, open.
   * @param addresses - the page's address and the store's. A folder's address is not opened, since nothing serves the
   *   folder before the containers run.
   * @returns a `Status/StoreWithoutConditions` or `Status/PublishFailed` Error when the store cannot be used, a
   *   `Status/PublicAddressWrong` Warning that lists all that is wrong with the address, or nothing.
   */
  async check(target: IPublishTarget, addresses: IStatusInitAddresses): Promise<IDiagnostic[]> {
    const { publishTo, publicUrl } = addresses;
    try {
      const fault = await this.conditionCheckService.check(target, publishTo);
      if (fault !== null) {
        return [fault];
      }
      await target.list('emergency/');
      const problems = publishTo.startsWith('./')
        ? []
        : await this.findAddressProblems(target, publicUrl);
      return problems.length === 0 ? [] : [this.buildAddressDiagnostic(publicUrl, problems)];
    } catch (error) {
      if (!(error instanceof DomainException)) {
        throw error;
      }
      return [
        this.buildDiagnostic(
          'Status/PublishFailed',
          DiagnosticSeverity.error,
          `${error.message} Check the name of the bucket, and that the key may read, write, list and delete in it. Then run init again.`,
        ),
      ];
    }
  }

  /** Compares the front page at the address with the one in the store. A page that is there already is not touched. */
  private async findAddressProblems(target: IPublishTarget, publicUrl: string): Promise<string[]> {
    const probe = `<!doctype html><title>stainlex tests this address: ${createStatusId(this.random)}</title>\n`;
    const isProbeWritten =
      (await target.write(frontPageKey, new TextEncoder().encode(probe), {
        ...resolvePublishHeaders(frontPageKey),
        ifNoneMatch: '*',
      })) !== null;
    try {
      const page = isProbeWritten ? probe : ((await target.read(frontPageKey))?.text ?? '');
      return this.listProblems(await this.openFrontPage(publicUrl), page);
    } finally {
      if (isProbeWritten) {
        await target.delete(frontPageKey);
      }
    }
  }

  private openFrontPage(publicUrl: string): Promise<IMonitorHttpExchange> {
    return this.httpRequester.send(
      {
        method: 'GET',
        url: `${publicUrl}/`,
        headers: { origin: otherOrigin },
        body: null,
        timeoutMs: addressTimeoutMs,
        allowedHosts: [],
      },
      new AbortController().signal,
    );
  }

  /** What is wrong with an answer. When it is not the page, its headers say nothing. */
  private listProblems(exchange: IMonitorHttpExchange, page: string): string[] {
    if (exchange.failure !== null) {
      return [`it does not answer (${exchange.failure.reason})`];
    }
    if (exchange.status !== 200) {
      return [
        `it answers with HTTP ${String(exchange.status)}, so make the files public and ${frontPageKey} the index page`,
      ];
    }
    if (new TextDecoder().decode(exchange.body) !== page) {
      return [`it shows another page than ${frontPageKey} in the store`];
    }
    return this.listHeaderProblems(exchange.headers);
  }

  private listHeaderProblems(headers: Readonly<Record<string, string>>): string[] {
    const readHeader = (name: string): string => headers[name] ?? '';
    const maxAge = /max-age=(\d+)/.exec(readHeader('cache-control'))?.[1] ?? 'none';
    const isAgeRight = Number(maxAge) <= longestFrontPageAge;
    const problems: string[] = [];
    if (!readHeader('content-type').startsWith('text/html')) {
      problems.push('the page is not sent as text/html, so browsers may download it');
    }
    if (!isAgeRight) {
      problems.push(
        `its Cache-Control is not the store's own, so readers may see old news: let it pass max-age=${String(longestFrontPageAge)} on`,
      );
    }
    if (!['*', otherOrigin].includes(readHeader('access-control-allow-origin'))) {
      problems.push(
        'the header Access-Control-Allow-Origin is missing, so your own site cannot read the status: allow GET from every origin',
      );
    }
    return problems;
  }

  private buildAddressDiagnostic(publicUrl: string, problems: readonly string[]): IDiagnostic {
    return this.buildDiagnostic(
      'Status/PublicAddressWrong',
      DiagnosticSeverity.warning,
      `${publicUrl} does not show the page of your store yet: ${problems.join('; ')}. Correct this at your store or CDN before you publish. A new name can take an hour to work. \`stainlex status doctor\` tests it again.`,
    );
  }

  private buildDiagnostic(
    code: string,
    severity: DiagnosticSeverity,
    message: string,
  ): IDiagnostic {
    return {
      code,
      severity,
      message,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
  }
}
