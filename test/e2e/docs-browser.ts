import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

import { HeadlessBrowser } from './headless-browser.ts';

/** What a browser needs to be told; it refuses a script or WebAssembly of another type. */
const contentTypes: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

/**
 * A headless Chrome on a built site, served on this machine as a static host does: what a reader sees, with the
 * page's scripts run.
 */
export class DocsBrowser {
  /**
   * @param server - the static server.
   * @param browser - the browser's tab.
   */
  private constructor(
    private readonly server: Server,
    private readonly browser: HeadlessBrowser,
  ) {}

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
    try {
      return new DocsBrowser(server, await HeadlessBrowser.open(browserPath, profilePath));
    } catch (error) {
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
    await this.browser.goTo(`http://127.0.0.1:${String(port)}${path}`);
  }

  /**
   * Evaluates an expression in the page.
   *
   * @param expression - JavaScript whose value is JSON.
   * @returns the value.
   * @throws {Error} with what the expression threw.
   */
  async evaluate<T>(expression: string): Promise<T> {
    return this.browser.evaluate<T>(expression);
  }

  /**
   * Waits until an expression is true in the page. One that throws, as while the page changes, is not yet true.
   *
   * @param expression - JavaScript.
   * @throws {Error} when it is not true in time.
   */
  async waitFor(expression: string): Promise<void> {
    await this.browser.waitFor(expression);
  }

  /** Ends the browser and the server. */
  async close(): Promise<void> {
    await this.browser.close();
    await new Promise((resolve) => {
      this.server.close(resolve);
      this.server.closeAllConnections();
    });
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
