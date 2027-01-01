import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

import type { ILiveDocument } from '@stainlex/status';

import {
  testOnlyHttpsCertificate,
  testOnlyHttpsPrivateKey,
} from '../../packages/status-runners/src/services/test-only-https.spec-support.js';
import {
  type IContainerMemory,
  type IMachineSize,
  StatusContainer,
} from './status-page-container.ts';
import { type ILoadSize, seedLoad } from './status-page-seed.ts';
import { MailStage } from '../e2e/f50-mail-stage.ts';
import { PublicAddress, S3PageStore } from '../e2e/f50-page-store.ts';
import type { S3Store } from '../e2e/f50-s3-store.ts';
import { until } from '../e2e/f50-support.ts';

/** What the image sets for the memory of its server (`docker/status/Dockerfile`), and nothing that a test needs. */
const imageVariables = {
  NODE_OPTIONS: '--max-old-space-size=128 --max-semi-space-size=4',
  MALLOC_ARENA_MAX: '2',
  MALLOC_TRIM_THRESHOLD_: '131072',
};

/** The file in which the server notes its figures, and the one that has it begin anew. */
const figuresFile = 'figures.json';
const restartFile = 'watch-anew';

/** What a run by hand wants to be different. */
export interface ILoadStageOptions {
  /** `email.perSecond`. */
  readonly perSecond?: number;
  /** The image and the machine to run the server in; this machine when left out. */
  readonly container?: { readonly image: string; readonly size: IMachineSize } | undefined;
}

/** How long the first publishing of years of incidents may take on a slow machine. */
const firstPublishLimitMs = 600_000;

/** What the server says of itself. */
export interface IServerFigures {
  /** The memory it has now, in bytes. */
  readonly rss: number;
  /** The most it ever had, in bytes. */
  readonly peak: number;
  /** The longest time for which it could answer nobody since the last {@link LoadStage.startWatching}, in milliseconds. */
  readonly longestStall: number;
}

/** How long something took, over many tries, in milliseconds. */
export interface IDurations {
  readonly count: number;
  readonly median: number;
  readonly p99: number;
  readonly longest: number;
}

/** What a page that is asked again and again answered. */
export interface IProbeResult extends IDurations {
  /** The path. */
  readonly path: string;
  /** Every status but 200, and every request that failed. */
  readonly failures: readonly string[];
}

/** How large a public file is, in bytes. */
export interface IFileSize {
  readonly raw: number;
  readonly compressed: number;
}

/** @returns the figures of some durations. */
export function describeDurations(durations: readonly number[]): IDurations {
  const sorted = durations.toSorted((left, right) => left - right);
  const at = (share: number): number => Math.round(sorted[Math.floor(sorted.length * share)] ?? 0);
  return {
    count: sorted.length,
    median: at(0.5),
    p99: at(0.99),
    longest: Math.round(sorted.at(-1) ?? 0),
  };
}

/** The status pages of other teams, on this machine. Each says that all is well, in a file as long as a real one. */
class ListedPages {
  private readonly server: Server;

  /** How many requests came. */
  requestCount = 0;

  constructor() {
    const components = Array.from({ length: 80 }, (_, index) => ({
      ...{ id: `c${String(index)}`, name: `Part ${String(index)}`, status: 'operational' },
      ...{ created_at: '2024-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
      ...{ position: index, description: null, showcase: true, group_id: null, page_id: 'page' },
    }));
    const tls = { cert: testOnlyHttpsCertificate, key: testOnlyHttpsPrivateKey };
    this.server = createServer(tls, (request, response) => {
      this.requestCount += 1;
      const isThere = request.url === '/api/v2/summary.json';
      const summary = {
        page: { id: 'page', name: request.headers.host },
        status: { indicator: 'none', description: 'All Systems Operational' },
        ...{ components, incidents: [], scheduled_maintenances: [] },
      };
      response.writeHead(isThere ? 200 : 404, { 'Content-Type': 'application/json' });
      response.end(isThere ? JSON.stringify(summary) : '{}');
    });
  }

  async open(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as AddressInfo).port;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

/**
 * Writes what the server loads before its own code: the listed pages have a public address in the DNS, so every check of the guarded
 * fetch lets them pass, and then the connection ends on this machine. And it notes its own figures once a second.
 */
function describePreload(listedPort: number): string {
  const code = `
import dns from 'node:dns/promises'; import tls from 'node:tls'; import { existsSync, rmSync, writeFileSync } from 'node:fs'; import { monitorEventLoopDelay } from 'node:perf_hooks'; import { syncBuiltinESMExports } from 'node:module';
for (const name of ['resolveTxt', 'resolveNs', 'resolve6']) dns.Resolver.prototype[name] = async () => [];
dns.Resolver.prototype.resolve4 = async () => ['1.0.0.1'];
const connect = tls.connect;
tls.connect = (options, ...rest) => /^status-\\d+\\.example\\.com$/.test(options?.host ?? '')
  ? connect({ host: '127.0.0.1', port: ${String(listedPort)}, servername: options.servername, rejectUnauthorized: false })
  : connect(options, ...rest);
syncBuiltinESMExports();
const delay = monitorEventLoopDelay({ resolution: 10 }); delay.enable();
setInterval(() => {
  if (existsSync('${restartFile}')) { rmSync('${restartFile}'); delay.reset(); }
  writeFileSync('${figuresFile}', JSON.stringify({ rss: process.memoryUsage.rss(), peak: process.resourceUsage().maxRSS * 1024, longestStall: Math.round(delay.max / 1e6) }));
}, 1000).unref();`;
  return `data:text/javascript,${encodeURIComponent(code)}`;
}

/** A server at work. */
interface IStartedServer {
  readonly mail: MailStage;
  readonly container: StatusContainer | null;
  readonly firstPublishMs: number;
}

/** Starts the server with the memory settings of the image, and waits until it has published everything. */
async function startServer(
  mail: MailStage,
  listedPort: number,
  { container: wanted }: ILoadStageOptions,
): Promise<IStartedServer> {
  const { page } = mail;
  page.hostVariables = {
    ...page.hostVariables,
    ...imageVariables,
    NODE_OPTIONS: `${imageVariables.NODE_OPTIONS} --import=${describePreload(listedPort)}`,
  };
  const container =
    wanted === undefined ? null : new StatusContainer(wanted.image, wanted.size, page.hostFolder);
  if (container !== null) {
    container.open(mail.ports, [listedPort, ...mail.calledPorts]);
    page.host = container;
  }
  const startedAt = performance.now();
  await mail.serve(firstPublishLimitMs);
  return { mail, container, firstPublishMs: performance.now() - startedAt };
}

/** Uses a link that signs somebody in. @returns the cookie of the session. */
async function signIn(link: string, adminUrl: string): Promise<string> {
  const answer = await fetch(link, {
    ...{ method: 'POST', redirect: 'manual' },
    headers: { Origin: adminUrl },
  });
  return (answer.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
}

/**
 * A page at full load, run by the real command (F50, task 1810): its server has the memory settings of the image, its store is an S3
 * store on this machine, and a mail provider takes what it sends.
 */
export class LoadStage {
  /** The page, its server and its mail. */
  readonly mail: MailStage;
  /** How long the server took from its start to a page that is whole, in milliseconds. */
  readonly firstPublishMs: number;
  private readonly container: StatusContainer | null;

  private constructor(
    { container, firstPublishMs, mail }: IStartedServer,
    private readonly address: PublicAddress,
    private readonly listedPages: ListedPages,
    private readonly cookie: string,
  ) {
    this.mail = mail;
    this.firstPublishMs = firstPublishMs;
    this.container = container;
  }

  /** Makes a page, starts its server, publishes everything once and signs an owner in. */
  static async open(size: ILoadSize, options: ILoadStageOptions = {}): Promise<LoadStage> {
    const address = await PublicAddress.open();
    const mail = await MailStage.open(address, {
      store: 'an S3 store',
      perSecond: options.perSecond ?? 10,
    });
    seedLoad(mail.page.databasePath, size);
    mail.passTestEmail();
    const link = await mail.createOwnerLink();
    const listedPages = new ListedPages();
    const started = await startServer(mail, await listedPages.open(), options);
    return new LoadStage(started, address, listedPages, await signIn(link, mail.adminUrl));
  }

  /** The public store. */
  get s3(): S3Store {
    const { store } = this.mail.page;
    if (!(store instanceof S3PageStore)) throw new Error('This page is in a folder.');
    return store.s3;
  }

  /** How many requests the listed pages got. */
  get listedRequestCount(): number {
    return this.listedPages.requestCount;
  }

  /** Has the server forget how long it was busy so far. */
  async startWatching(): Promise<void> {
    if (this.container !== null) this.container.writeFile(restartFile);
    else await writeFile(join(this.mail.page.hostFolder, restartFile), '');
  }

  /** @returns what the server says of itself. */
  async readFigures(): Promise<IServerFigures> {
    let text = '';
    // The server may be writing the file.
    await until('the server says how it is', async () => {
      text =
        this.container?.readFile(figuresFile) ??
        (await readFile(join(this.mail.page.hostFolder, figuresFile), 'utf8').catch(() => ''));
      return text.endsWith('}');
    });
    return JSON.parse(text) as IServerFigures;
  }

  /**
   * Asks a page of the admin again and again, one request after the other, as the check of the image and a person do.
   *
   * @param path - the page.
   * @param everyMs - how long from one request to the next.
   * @param signal - ends it.
   */
  async probe(path: string, everyMs: number, signal: AbortSignal): Promise<IProbeResult> {
    const durations: number[] = [];
    const failures: string[] = [];
    while (!signal.aborted) {
      const startedAt = performance.now();
      const status = await fetch(`${this.mail.adminUrl}${path}`, {
        headers: { Cookie: this.cookie },
        redirect: 'manual',
      }).then(
        async (response) => {
          await response.arrayBuffer();
          return String(response.status);
        },
        (error: unknown) => String(error),
      );
      const durationMs = performance.now() - startedAt;
      durations.push(durationMs);
      if (status !== '200') failures.push(status);
      await pause(Math.max(everyMs - durationMs, 0));
    }
    return { path, failures, ...describeDurations(durations) };
  }

  /**
   * Posts an update and waits until readers can have it.
   *
   * @returns how long the call took, and how long it was until the whole page was in the store, in milliseconds.
   */
  async publishUpdate(id: string, body: string): Promise<{ callMs: number; publicMs: number }> {
    const { page } = this.mail;
    let { serial: seenSerial } = await page.fetchJson<ILiveDocument>('live.json');
    const startedAt = performance.now();
    await this.mail.write({ status: 'identified', body }, id);
    const callMs = performance.now() - startedAt;
    let publicMs = 0;
    // Only the small file is asked for again and again: this process also is the store, and must not be what is slow.
    await until('the update is public', async () => {
      const { serial } = await page.fetchJson<ILiveDocument>('live.json');
      if (serial === seenSerial) return false;
      seenSerial = serial;
      publicMs = performance.now() - startedAt;
      // It may be an edition from right before the update.
      return (await page.fetchText('index.html')).includes(body);
    });
    return { callMs, publicMs };
  }

  /** @returns what the kernel says of the container's memory; `null` without a container. */
  readContainerMemory(): IContainerMemory | null {
    return this.container?.readMemory() ?? null;
  }

  /** @returns how large each public file is. */
  async measureFiles(): Promise<Map<string, IFileSize>> {
    const files = await this.mail.page.store.readAll();
    return new Map(
      [...files].map(([key, body]) => [
        key,
        { raw: body.byteLength, compressed: gzipSync(body).byteLength },
      ]),
    );
  }

  /** Ends everything, and deletes every file. */
  async close(): Promise<void> {
    await this.mail.close();
    await Promise.all([this.listedPages.close(), this.address.close()]);
    this.container?.close();
  }
}
