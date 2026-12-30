import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IMonitorHttpExchange } from '@stainlex/monitor';
import {
  createStatusId,
  type ILiveDocument,
  type IPublishManifest,
  type IPublishTarget,
  resolvePublishHeaders,
  thisMachineHosts,
} from '@stainlex/status';

import { doctorAddressWords as words } from '../constants/doctor-address-words.constant.js';
import { doctorLimits } from '../constants/doctor-limits.constant.js';
import type { IDoctorAddressParts } from '../interfaces/i-doctor-address-parts.js';
import type { IDoctorCheck, IDoctorPart } from '../interfaces/i-doctor-check.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { IDoctorFrontPage } from '../interfaces/i-doctor-front-page.js';
import type { IDoctorPageFile } from '../interfaces/i-doctor-page-file.js';
import { toAddressFinding } from './doctor-page-file.service.js';
import { parseLiveDocument } from './parse-live-document.function.js';

const { note } = DiagnosticSeverity;

const frontPageKey = 'index.html';

const liveKey = 'live.json';

/** @returns the text of an answer. */
function readText({ body }: IMonitorHttpExchange): string {
  return new TextDecoder().decode(body);
}

/** @returns the serial number that a page of ours carries; `null` for any other page. */
function readSerial(html: string): number | null {
  const serial = /data-status-serial="(\d+)"/.exec(html)?.[1];
  return serial === undefined ? null : Number(serial);
}

/** Opens the public address as a reader's browser does, and compares what comes with the store (F50, design part 3 §11). */
export class DoctorAddressService implements IDoctorPart {
  /** @param parts - the address, the store and what opens and judges them. */
  constructor(private readonly parts: IDoctorAddressParts) {}

  /** @inheritdoc */
  listChecks(): readonly IDoctorCheck[] {
    const { config, stores } = this.parts.options;
    const { page } = stores;
    const publicUrl = config.publicUrl?.replace(/\/$/, '');
    if (publicUrl === undefined || page === null) {
      return [];
    }
    return [
      {
        name: words.name(publicUrl),
        failure: { code: 'Status/CheckNotMade', severity: note, nextStep: words.nextStep },
        run: () => this.checkAddress(publicUrl, page.open()),
      },
    ];
  }

  private async checkAddress(publicUrl: string, store: IPublishTarget): Promise<IDoctorFinding[]> {
    const answer = await this.parts.requests.open(`${publicUrl}/`);
    if (answer.failure !== null) {
      const reason = this.parts.requests.describe(answer);
      return thisMachineHosts.has(new URL(publicUrl).hostname)
        ? [{ code: 'Status/CheckNotMade', severity: note, ...words.onlyHere(reason) }]
        : [toAddressFinding(words.noAnswer(reason))];
    }
    const page = await store.read(frontPageKey);
    const findings =
      page === null
        ? await this.checkWithTestFile(publicUrl, store)
        : await this.checkPage(publicUrl, store, page.text, answer);
    return [...findings, ...this.askAboutAlwaysOnline(answer)];
  }

  /** Compares the published page with what the address serves. */
  private async checkPage(
    publicUrl: string,
    store: IPublishTarget,
    page: string,
    answer: IMonitorHttpExchange,
  ): Promise<IDoctorFinding[]> {
    const front = await this.findFrontPage(publicUrl, page, answer);
    if (front.file === null) {
      return front.findings;
    }
    // Read before the address is opened: what is public by then can only be newer.
    const live = parseLiveDocument((await store.read(liveKey))?.text ?? '');
    const [others, missing] = await Promise.all([
      this.openOtherFiles(publicUrl, store),
      this.checkMissingPage(publicUrl),
    ]);
    const files = [front.file, ...others];
    return [
      ...front.findings,
      ...this.parts.pageFiles.listFaults(files),
      ...(await this.findOldCopy(store, page, live, files)),
      ...missing,
    ];
  }

  /** Looks for the front page at `/`, and then at its own name, which tells whether only the index page is not set. */
  private async findFrontPage(
    publicUrl: string,
    page: string,
    answer: IMonitorHttpExchange,
  ): Promise<IDoctorFrontPage> {
    if (this.isPage(answer, page)) {
      return { file: { key: frontPageKey, path: '/', exchange: answer }, findings: [] };
    }
    const path = `/${frontPageKey}`;
    const named = await this.parts.requests.open(`${publicUrl}${path}`);
    if (this.isPage(named, page)) {
      const nextStep = this.describeIndexSetting(answer);
      const { problem } = words.noIndex;
      return {
        file: { key: frontPageKey, path, exchange: named },
        findings: [toAddressFinding({ problem, nextStep })],
      };
    }
    const advice = answer.status === 200 ? words.otherPage : words.refused(answer.status);
    return { file: null, findings: [toAddressFinding(advice)] };
  }

  /** Whether an answer is the page of the store, or another edition of a page of ours. */
  private isPage(exchange: IMonitorHttpExchange, page: string): boolean {
    const text = readText(exchange);
    return exchange.status === 200 && (text === page || readSerial(text) !== null);
  }

  /** Where the index page is set, by who answers. */
  private describeIndexSetting({ headers }: IMonitorHttpExchange): string {
    const { cloudflare, cloudFront, other } = words.noIndex;
    if (this.isCloudflare(headers)) {
      return cloudflare;
    }
    return headers['x-amz-cf-id'] === undefined ? other : cloudFront;
  }

  /** Opens one file of each other kind that is published: a page without an ending, the news of the page, and a style. */
  private async openOtherFiles(
    publicUrl: string,
    store: IPublishTarget,
  ): Promise<IDoctorPageFile[]> {
    const keys = this.listKeys((await store.read('publish.json'))?.text ?? '');
    const wanted = [
      liveKey,
      ...keys.filter((key) => key === 'history'),
      ...keys.filter((key) => /^assets\/.*\.css$/.test(key)).slice(0, 1),
    ];
    return Promise.all(
      wanted.map(async (key) => {
        const path = `/${key}`;
        return { key, path, exchange: await this.parts.requests.open(`${publicUrl}${path}`) };
      }),
    );
  }

  /** @returns the keys that `publish.json` lists; none when it is damaged, which the next pass repairs. */
  private listKeys(manifest: string): string[] {
    try {
      return Object.keys((JSON.parse(manifest) as Partial<IPublishManifest>).files ?? {});
    } catch {
      return [];
    }
  }

  /** Finds an old copy: a front page with an earlier number long after the new one, or news from long ago. */
  private async findOldCopy(
    store: IPublishTarget,
    page: string,
    live: ILiveDocument | null,
    files: readonly IDoctorPageFile[],
  ): Promise<IDoctorFinding[]> {
    const find = (key: string): string => {
      const file = files.find((one) => one.key === key);
      return file === undefined ? '' : readText(file.exchange);
    };
    const servedLive = parseLiveDocument(find(liveKey));
    const liveMs =
      live === null || servedLive === null
        ? 0
        : Date.parse(live.checkedAt) - Date.parse(servedLive.checkedAt);
    const isFrontOld = (readSerial(find(frontPageKey)) ?? Infinity) < (readSerial(page) ?? 0);
    const behindMs = Math.max(liveMs, isFrontOld ? await this.readFrontPageAge(store) : 0);
    return behindMs > doctorLimits.oldCopyAfterMs
      ? [toAddressFinding(words.oldCopy(Math.round(behindMs / 60_000)))]
      : [];
  }

  /** @returns how long ago the front page was written to the store, in milliseconds. */
  private async readFrontPageAge(store: IPublishTarget): Promise<number> {
    const listed = await store.list(frontPageKey);
    const file = listed.find(({ key }) => key === frontPageKey);
    return file === undefined ? 0 : this.parts.clock.now().getTime() - file.modifiedAt.getTime();
  }

  private async checkMissingPage(publicUrl: string): Promise<IDoctorFinding[]> {
    const name = `doctor-test-${createStatusId(this.parts.random)}`;
    const { failure, status } = await this.parts.requests.open(`${publicUrl}/${name}`);
    return failure !== null || status === 404 ? [] : [toAddressFinding(words.noNotFound(status))];
  }

  /**
   * Tries the address before there is a page: with a file of its own, so that the server's first page is never in the way.
   */
  private async checkWithTestFile(
    publicUrl: string,
    store: IPublishTarget,
  ): Promise<IDoctorFinding[]> {
    const key = `doctor-test-${createStatusId(this.parts.random)}.html`;
    const html = '<!doctype html><title>stainlex status doctor tests this address</title>\n';
    let exchange: IMonitorHttpExchange;
    try {
      await store.write(key, new TextEncoder().encode(html), resolvePublishHeaders(key));
      exchange = await this.parts.requests.open(`${publicUrl}/${key}`);
    } catch (failure) {
      await store.delete(key).catch(() => undefined);
      throw failure;
    }
    await store.delete(key);
    const notPublished = { code: 'Status/CheckNotMade', severity: note, ...words.notPublished };
    if (exchange.status !== 200) {
      return [toAddressFinding(words.refused(exchange.status)), notPublished];
    }
    return readText(exchange) === html
      ? [...this.parts.pageFiles.listFaults([{ key, path: `/${key}`, exchange }]), notPublished]
      : [toAddressFinding(words.otherPage), notPublished];
  }

  /** The setting cannot be seen from outside, so it is asked about whenever Cloudflare answers. */
  private askAboutAlwaysOnline({ headers }: IMonitorHttpExchange): IDoctorFinding[] {
    return this.isCloudflare(headers)
      ? [{ code: 'Status/AlwaysOnline', severity: note, ...words.alwaysOnline }]
      : [];
  }

  private isCloudflare(headers: IMonitorHttpExchange['headers']): boolean {
    return headers['cf-ray'] !== undefined || headers.server?.toLowerCase() === 'cloudflare';
  }
}
