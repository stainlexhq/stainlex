import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ILiveDocument } from '../../packages/status/src/interfaces/i-live-document.js';
import type { IPageAssets } from '../../packages/status/src/interfaces/i-page-assets.js';
import type { IPageScript } from '../../packages/status/src/interfaces/i-page-script.js';
import { resolvePublishHeaders } from '../../packages/status/src/services/publish-headers.function.js';
import { createStatusPage, type StatusPageName } from './status-page-html.ts';

/** How long the CDN hands out a copy before it asks the store again: the `max-age` of the page's files. */
const copyKeptForMs = 30_000;

/** What can go wrong with a file: no answer at all, an error, a hotel's sign-in page, or an answer that never ends. */
export type StageFault = 'dropped' | 'error' | 'sign-in page' | 'hanging';

/** A copy the CDN holds. */
interface ICopy {
  /** The file's text. */
  readonly body: string | Buffer;
  /** When the CDN took it, on the stage's clock. */
  readonly takenAt: number;
}

/**
 * The published page's store with a CDN before it, on this machine and on a clock the test moves (F50, task 1737). The CDN
 * keeps each file for 30 seconds, and dates a copy as CloudFront does: with the time it was taken, and its age.
 */
export class StatusPageStage {
  /** The time on the server's clock, in milliseconds. */
  now: number;
  /** Who confirms the page once a minute; nobody when the admin is down. */
  writer: ILiveDocument['writer'] | null = 'admin';
  /** What is wrong, by path. */
  readonly faults = new Map<string, StageFault>();
  /** Every request, as its time and path. */
  readonly requests: Array<{ readonly at: number; readonly path: string }> = [];
  private readonly store = new Map<string, string | Buffer>();
  private readonly copies = new Map<string, ICopy>();
  private live: ILiveDocument;
  private readonly server: Server;

  /**
   * @param startsAt - the server's time, in UTC.
   * @param script - the page's script.
   * @param assets - its style, typefaces and icon.
   */
  constructor(
    startsAt: string,
    private readonly script: IPageScript,
    private readonly assets: IPageAssets,
  ) {
    this.now = Date.parse(startsAt);
    this.live = { serial: 0, checkedAt: startsAt, writer: 'admin' };
    for (const { key, body } of assets.files) {
      this.store.set(`/${key}`, Buffer.from(body));
    }
    this.store.set(`/${script.key}`, script.text);
    this.server = createServer((request, response) => {
      this.answer(request, response);
    });
  }

  /** The page's address. */
  get address(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}/`;
  }

  /** Starts to listen. */
  async open(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  /**
   * Publishes a page and confirms it.
   *
   * @param name - which page.
   * @param serial - its serial number, or `final`, which is published under the number after the last one.
   * @param change - changes its HTML first.
   */
  publish(
    name: StatusPageName,
    serial: number | 'final',
    change: (html: string) => string = (html) => html,
  ): void {
    const html = createStatusPage(name, {
      serial,
      changedAtMs: this.now,
      assets: { ...this.assets, scriptKey: this.script.key },
    });
    this.store.set('/', change(html));
    const liveSerial = serial === 'final' ? this.live.serial + 1 : serial;
    this.live = {
      serial: liveSerial,
      checkedAt: new Date(this.now).toISOString(),
      writer: this.writer ?? 'admin',
    };
  }

  /**
   * Puts the files that a server has published in the store, `live.json` included.
   *
   * @param files - the files, by key.
   */
  publishFiles(files: ReadonlyMap<string, Uint8Array>): void {
    for (const [key, bytes] of files) {
      this.store.set(key === 'index.html' ? '/' : `/${key}`, Buffer.from(bytes));
    }
    this.live = JSON.parse(String(this.store.get('/live.json'))) as ILiveDocument;
  }

  /**
   * Puts another file in the store.
   *
   * @param path - its path.
   * @param body - its text.
   */
  storeFile(path: string, body: string): void {
    this.store.set(path, body);
  }

  /**
   * Makes the CDN take a copy of a file now, so that it hands out this version for the whole 30 seconds.
   *
   * @param path - the file's path.
   */
  keepCopy(path: string): void {
    this.copies.set(path, { body: this.readStore(path) ?? '', takenAt: this.now });
  }

  /** @returns how many requests for a path have come since a time. */
  countRequests(path: string, since = 0): number {
    return this.requests.filter((request) => request.path === path && request.at >= since).length;
  }

  /** Stops listening. */
  async close(): Promise<void> {
    await new Promise((resolve) => {
      this.server.close(resolve);
      this.server.closeAllConnections();
    });
  }

  private readStore(path: string): string | Buffer | undefined {
    if (path === '/live.json') {
      const checkedAt = new Date(this.now - (this.now % 60_000)).toISOString();
      // As the server's minute goes by, a writer that is up confirms the page again.
      if (this.writer !== null && checkedAt > this.live.checkedAt) {
        this.live = { ...this.live, checkedAt, writer: this.writer };
      }
      return JSON.stringify(this.live);
    }
    return this.store.get(path);
  }

  private answer(request: IncomingMessage, response: ServerResponse): void {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    this.requests.push({ at: this.now, path });
    const fault = this.faults.get(path);
    if (fault === undefined) {
      this.sendCopy(path, request, response);
    } else if (fault === 'dropped') {
      request.socket.destroy();
    } else if (fault === 'error') {
      response.writeHead(503).end('try again');
    } else if (fault === 'sign-in page') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Welcome to our hotel</h1>');
    }
  }

  private sendCopy(path: string, request: IncomingMessage, response: ServerResponse): void {
    const kept = this.copies.get(path);
    const isKept = kept !== undefined && this.now - kept.takenAt < copyKeptForMs;
    const body = isKept ? kept.body : this.readStore(path);
    if (body === undefined) {
      const notFoundPage = this.readStore('/404.html');
      response.writeHead(404, { 'Content-Type': 'text/html' }).end(notFoundPage);
      return;
    }
    const takenAt = isKept ? kept.takenAt : this.now;
    this.copies.set(path, { body, takenAt });
    const { contentType, cacheControl } = resolvePublishHeaders(
      path === '/' ? 'index.html' : path.slice(1),
    );
    const entityTag = `"${createHash('sha256').update(body).digest('hex')}"`;
    response.sendDate = false;
    response.writeHead(request.headers['if-none-match'] === entityTag ? 304 : 200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      ETag: entityTag,
      Date: new Date(takenAt).toUTCString(),
      Age: String(Math.floor((this.now - takenAt) / 1000)),
    });
    response.end(response.statusCode === 304 ? undefined : body);
  }
}
