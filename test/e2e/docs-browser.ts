import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { delimiter, extname, join } from 'node:path';

import { WebSocket } from 'ws';

import { environment } from './docs-site-e2e-support.ts';

/** Where Chrome or Edge is installed when it is not on `PATH`: Windows, then macOS. */
const installedBrowsers = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

/** The names a Linux package installs it under; GitHub's Ubuntu runners have the first. */
const browserNames = ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];

/** What a browser needs to be told; it refuses a script or WebAssembly of another type. */
const contentTypes: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

/** How long a page may take to show what a test waits for. */
const waitLimitMs = 30_000;

/** How long the browser may take to start on a loaded machine. */
const startLimitMs = 60_000;

/** One answer of Chrome's DevTools protocol, with the fields read here. */
interface IDevToolsMessage {
  /** The command it answers. */
  readonly id?: number;
  /** What the command returned. */
  readonly result?: {
    /** The new tab. */
    readonly targetId?: string;
    /** The session attached to it. */
    readonly sessionId?: string;
    /** An evaluated expression's value. */
    readonly result?: { readonly value?: unknown };
    /** What the expression threw. */
    readonly exceptionDetails?: { readonly exception?: { readonly description?: string } };
  };
  /** Why the command failed. */
  readonly error?: { readonly message: string };
}

/**
 * Finds a Chrome or Edge of this machine.
 *
 * @returns its path, or `null` when there is none.
 */
export function findBrowser(): string | null {
  const folders = (environment.PATH ?? environment.Path ?? '').split(delimiter);
  const onPath = folders.flatMap((folder) => browserNames.map((name) => join(folder, name)));
  return [...onPath, ...installedBrowsers].find((path) => existsSync(path)) ?? null;
}

/**
 * A headless Chrome on a built site, served on this machine as a static host does: what a reader sees, with the
 * page's scripts run. It speaks Chrome's DevTools protocol, so the repository needs no browser package.
 */
export class DocsBrowser {
  private nextId = 1;
  private sessionId: string | undefined;
  private readonly waiting = new Map<number, (message: IDevToolsMessage) => void>();

  /**
   * @param server - the static server.
   * @param browser - Chrome.
   * @param socket - its DevTools connection.
   */
  private constructor(
    private readonly server: Server,
    private readonly browser: ChildProcess,
    private readonly socket: WebSocket,
  ) {
    socket.on('message', (data: Buffer) => {
      const message = JSON.parse(data.toString('utf8')) as IDevToolsMessage;
      if (message.id !== undefined) {
        this.waiting.get(message.id)?.(message);
        this.waiting.delete(message.id);
      }
    });
  }

  /**
   * Serves a site and opens a browser on it.
   *
   * @param browserPath - Chrome or Edge, from `findBrowser`.
   * @param distDirectory - the built site.
   * @param base - the base path it was built for: empty, or for example `/docs`.
   * @param profilePath - a folder for the browser's own files, which it creates; the caller deletes it.
   */
  static async open(
    browserPath: string,
    distDirectory: string,
    base: string,
    profilePath: string,
  ): Promise<DocsBrowser> {
    const server = createStaticServer(distDirectory, base);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = spawn(
      browserPath,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profilePath}`,
        '--no-first-run',
        '--no-sandbox',
        '--disable-background-networking',
        '--disable-dev-shm-usage',
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    try {
      const socket = new WebSocket(await readDevToolsAddress(browser));
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve);
        socket.once('error', reject);
      });
      const page = new DocsBrowser(server, browser, socket);
      const { targetId } = await page.send('Target.createTarget', { url: 'about:blank' });
      const attached = await page.send('Target.attachToTarget', { targetId, flatten: true });
      page.sessionId = attached.sessionId;
      return page;
    } catch (error) {
      browser.kill();
      server.close();
      throw error;
    }
  }

  /**
   * Goes to a page and waits until it is loaded.
   *
   * @param path - the path from the host's root.
   */
  async goTo(path: string): Promise<void> {
    const { port } = this.server.address() as AddressInfo;
    await this.send('Page.navigate', { url: `http://127.0.0.1:${String(port)}${path}` });
    await this.waitFor(
      `location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete'`,
    );
  }

  /**
   * Evaluates an expression in the page.
   *
   * @param expression - JavaScript whose value is JSON.
   * @returns the value.
   * @throws {Error} with what the expression threw.
   */
  async evaluate<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails !== undefined) {
      throw new Error(`${expression}: ${exceptionDetails.exception?.description ?? 'it threw'}`);
    }
    return result?.value as T;
  }

  /**
   * Waits until an expression is true in the page. One that throws, as while the page changes, is not yet true.
   *
   * @param expression - JavaScript.
   * @throws {Error} when it is not true in time.
   */
  async waitFor(expression: string): Promise<void> {
    const deadline = Date.now() + waitLimitMs;
    while (Date.now() < deadline) {
      if (await this.evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`the page never came to: ${expression}`);
  }

  /** Ends the browser and the server. */
  async close(): Promise<void> {
    const exited = new Promise<void>((resolve) => this.browser.once('exit', () => resolve()));
    await this.send('Browser.close', {}).catch(() => this.browser.kill());
    await exited;
    this.socket.terminate();
    await new Promise((resolve) => {
      this.server.close(resolve);
      this.server.closeAllConnections();
    });
  }

  /** Sends one command, and resolves with what it returned. */
  private async send(
    method: string,
    params: Readonly<Record<string, string | boolean | undefined>>,
  ): Promise<NonNullable<IDevToolsMessage['result']>> {
    const id = this.nextId++;
    const answer = new Promise<IDevToolsMessage>((resolve) => this.waiting.set(id, resolve));
    this.socket.send(JSON.stringify({ id, method, params, sessionId: this.sessionId }));
    const { result, error } = await answer;
    if (error !== undefined) {
      throw new Error(`${method}: ${error.message}`);
    }
    return result ?? {};
  }
}

/** Serves a folder under a base path as a static host does: a folder's address gives its `index.html`. */
function createStaticServer(distDirectory: string, base: string): Server {
  return createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const path = join(distDirectory, decodeURIComponent(pathname.slice(base.length)));
    const file = existsSync(path) && statSync(path).isDirectory() ? join(path, 'index.html') : path;
    if (!pathname.startsWith(`${base}/`) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'application/octet-stream' })
      .end(readFileSync(file));
  });
}

/** Reads the address of Chrome's DevTools, which it prints when it is ready. */
function readDevToolsAddress(browser: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let printed = '';
    const fail = (reason: string): void => {
      reject(new Error(`the browser did not start (${reason}): ${printed}`));
    };
    const timer = setTimeout(() => {
      fail('timed out');
    }, startLimitMs);
    browser.once('error', (error) => {
      clearTimeout(timer);
      fail(error.message);
    });
    browser.once('exit', () => {
      clearTimeout(timer);
      fail('it ended');
    });
    browser.stderr?.on('data', (chunk: Buffer) => {
      printed += chunk.toString('utf8');
      const address = /DevTools listening on (ws:\S+)/u.exec(printed)?.[1];
      if (address !== undefined) {
        clearTimeout(timer);
        resolve(address);
      }
    });
  });
}
