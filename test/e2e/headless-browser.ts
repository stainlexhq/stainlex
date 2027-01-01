import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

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

/** How long a page may take to show what a test waits for. */
const waitLimitMs = 30_000;

/** How long the browser may take to start on a loaded machine. */
const startLimitMs = 60_000;

/** How long it may take to end the browser and delete its profile, which is less than a hook may take (`vitest.config.ts`). */
const endLimitMs = 45_000;

/** One thing a page can ask about its reader's device, such as whether they want less motion. */
export interface IMediaFeature {
  /** The feature, as a media query names it. */
  readonly name: string;
  /** What the browser answers; empty for what it answers by itself. */
  readonly value: string;
}

/** The value of one parameter of a command. */
type DevToolsValue = string | number | boolean | readonly IMediaFeature[] | undefined;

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
    /** Why a page could not be opened. */
    readonly errorText?: string;
    /** A script that runs before each page, to remove it by. */
    readonly identifier?: string;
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
 * One tab of a headless Chrome. It speaks Chrome's DevTools protocol, so the repository needs no browser package.
 */
export class HeadlessBrowser {
  private nextId = 1;
  private sessionId: string | undefined;
  private readonly waiting = new Map<number, (message: IDevToolsMessage) => void>();

  /**
   * @param browser - Chrome.
   * @param socket - its DevTools connection.
   * @param profilePath - the folder with its own files.
   */
  private constructor(
    private readonly browser: ChildProcess,
    private readonly socket: WebSocket,
    private readonly profilePath: string,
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
   * Starts a browser with one empty tab.
   *
   * @param browserPath - Chrome or Edge, from `findBrowser`.
   * @param profilePath - a folder for the browser's own files, which `close` deletes.
   * @returns the tab.
   */
  static async open(browserPath: string, profilePath: string): Promise<HeadlessBrowser> {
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
      const page = new HeadlessBrowser(browser, socket, profilePath);
      const { targetId } = await page.send('Target.createTarget', { url: 'about:blank' });
      const attached = await page.send('Target.attachToTarget', { targetId, flatten: true });
      page.sessionId = attached.sessionId;
      return page;
    } catch (error) {
      browser.kill();
      throw error;
    }
  }

  /**
   * Goes to an address and waits until its page is loaded.
   *
   * @param url - the whole address.
   * @throws {Error} when it does not load in time, with where the browser is instead and why.
   */
  async goTo(url: string): Promise<void> {
    const { errorText = 'no reason given' } = await this.send('Page.navigate', { url });
    try {
      await this.waitFor(
        `location.pathname === ${JSON.stringify(new URL(url).pathname)} && document.readyState === 'complete'`,
      );
    } catch (error) {
      const place = await this.evaluate<string>("location.href + ', ' + document.readyState");
      throw new Error(`${url} did not load (${errorText}); the browser is at ${place}`, {
        cause: error,
      });
    }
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

  /**
   * Ends the browser and deletes its profile.
   *
   * @remarks
   * Chrome's crash handler outlives the browser and keeps files of the profile open, on a busy Windows for half a minute. It
   * holds the browser's `stderr` too, so `close` comes when the last process is gone, and `exit` too early. A profile that
   * cannot be deleted in time stays in the temporary folder: that is no fault of what was tested.
   */
  async close(): Promise<void> {
    const ended = new Promise<void>((resolve) => this.browser.once('close', () => resolve()));
    void this.send('Browser.close', {}).catch(() => this.browser.kill());
    const options = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 };
    const deleted = ended.then(() => rm(this.profilePath, options)).catch(() => undefined);
    await Promise.race([deleted, delay(endLimitMs, undefined, { ref: false })]);
    this.browser.kill();
    this.socket.terminate();
  }

  /**
   * Sends one command of the DevTools protocol.
   *
   * @param method - the command.
   * @param params - its parameters.
   * @returns what it returned.
   * @throws {Error} when the browser refuses it.
   */
  async send(
    method: string,
    params: Readonly<Record<string, DevToolsValue>>,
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
