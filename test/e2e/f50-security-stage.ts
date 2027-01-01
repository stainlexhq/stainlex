import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { resolvePublishHeaders } from '../../packages/status/src/services/publish-headers.function.js';
import { createStatusModule } from '../../packages/status/src/status.module.js';
import { fullDatabasePageId } from '../../packages/status/src/test-support/full-database.spec-support.js';
import { emergencyValidators } from '../../packages/status/src/test-support/emergency-page.spec-support.js';
import { makeRowsHostile } from '../../packages/status/src/test-support/hostile-rows.spec-support.js';
import type { InMemoryPublishTarget } from '../../packages/status/src/test-support/in-memory-publish-target.spec-support.js';
import { instatusLogo } from '../../packages/status-server/src/constants/instatus-logo.constant.js';
import { FullAdmin } from '../../packages/status-server/src/test-support/full-admin.spec-support.js';
import type { HeadlessBrowser } from './headless-browser.ts';
import { type IServedAdmin, serveAdmin, signInWithLink } from './status-admin-stage.ts';

/** A form of a page, as a press on one of its buttons would send it. */
export interface IFoundForm {
  /** Where it posts to. */
  readonly action: string;
  /** Its fields, the pressed button included. */
  readonly fields: ReadonlyArray<readonly [name: string, value: string]>;
  /** The names of the fields that take any text. */
  readonly textNames: readonly string[];
}

/** What a page did in the browser. */
export interface IPageReport {
  /** The host it came from. */
  readonly origin: string;
  /** Its address on that host. */
  readonly path: string;
  /** The hostile text that ran; `null` when none did. */
  readonly ran: string | null;
  /** What the page tried and its policy refused. */
  readonly refused: readonly string[];
  /** The marks of {@link findHostileMarkup}. */
  readonly markup: readonly string[];
  /** Its scripts: their addresses, or their text when they stand in the page. */
  readonly scripts: readonly string[];
  /** Everything it loaded. */
  readonly loaded: readonly string[];
  /** What it says, its title, pictures and fields included. */
  readonly text: string;
  /** Its forms, one for each button. */
  readonly forms: readonly IFoundForm[];
}

/** The one picture that the admin holds inside a page: the mark of Instatus, letter by letter. Any other is foreign. */
const ownPicture = /href="([^"]+)"/.exec(instatusLogo.toString())?.[1] ?? '';

/** JavaScript that lists what must not be in a document: what only hostile text could have put there. */
export const findHostileMarkup = `((page) => [...page.querySelectorAll('*')].flatMap((element) => [
  ...(element.localName === 'script' && element.textContent.trim() !== '' ? ['script: ' + element.textContent] : []),
  ...[...element.attributes].filter(({ name, value }) =>
    name.startsWith('on') || name === 'style' || (['href', 'src', 'action', 'formaction', 'data', 'xlink:href'].includes(name) && /^\\s*(javascript:|data:|vbscript:|x$)/i.test(value) && value !== ${JSON.stringify(ownPicture)}),
  ).map(({ name, value }) => element.localName + ' ' + name + '=' + value),
]))`;

/** JavaScript that says what the page did. */
const readReport = `({
  origin: location.origin,
  path: location.pathname,
  ran: window.ran ?? null,
  refused: window.refused,
  markup: ${findHostileMarkup}(document),
  scripts: [...document.scripts].map((script) => script.src || script.textContent),
  loaded: performance.getEntriesByType('resource').map(({ name }) => name),
  text: [document.title, document.body.textContent, ...[...document.images].map(({ alt }) => alt), ...[...document.querySelectorAll('input, textarea')].map(({ value }) => value)].join(' '),
  forms: [...document.forms].filter(({ method }) => method === 'post').flatMap((form) => {
    const buttons = [...form.elements].filter(({ type }) => type === 'submit');
    return buttons.map((button) => ({
      action: new URL((button.hasAttribute('formaction') ? button : form).getAttribute('formaction') ?? form.getAttribute('action') ?? '', location.href).pathname,
      fields: [...new FormData(form, button)].filter(([, value]) => typeof value === 'string'),
      textNames: [...form.elements].filter(({ type }) => ['text', 'textarea', 'email', 'url', 'search'].includes(type)).map(({ name }) => name),
    }));
  }),
})`;

/**
 * The admin and the public page of a database whose every text is hostile (F50, task 1775), both served on this machine,
 * each on a host of its own.
 */
export class SecurityStage {
  private constructor(
    /** The database. */
    readonly full: FullAdmin,
    /** The admin. */
    readonly admin: IServedAdmin,
    /** Where the public page is. */
    readonly publicUrl: string,
    private readonly publicServer: Server,
  ) {}

  /** Fills the database, publishes the page and serves both. */
  static async open(): Promise<SecurityStage> {
    const full = await FullAdmin.open(makeRowsHostile);
    const { access } = full;
    const publicServer = await servePublicFiles(access.publishTarget);
    const { port } = publicServer.address() as AddressInfo;
    const publicUrl = `http://127.0.0.1:${String(port)}`;
    await createStatusModule(access.parts)
      .createPublishPass({
        ...{ store: access.server.store, target: access.publishTarget },
        settings: { pageId: fullDatabasePageId, publicUrl, generator: '1' },
        isEmergencyFile: emergencyValidators.emergencyFile,
      })
      .publish();
    const admin = await serveAdmin(access, { publicUrl });
    return new SecurityStage(full, admin, publicUrl, publicServer);
  }

  /** Signs the owner in. */
  signIn(browser: HeadlessBrowser): Promise<void> {
    return signInWithLink(browser, this.full.access, this.admin.address, 'owner');
  }

  /** @returns the address of every HTML page that is public. */
  listPublicPages(): string[] {
    return [...this.full.access.publishTarget.files]
      .filter(([, { contentType }]) => contentType.startsWith('text/html'))
      .map(([key]) => `${this.publicUrl}/${key === 'index.html' ? '' : key}`);
  }

  /** @returns the address of every screen the admin has, one for each id that opens one. */
  async listScreens(): Promise<string[]> {
    const opened = await this.full.openEveryScreen(this.admin.handler);
    return [...opened].flatMap(([, answers]) =>
      answers
        .filter(({ response }) => response.ok && isHtml(response))
        .map(({ path }) => `${this.admin.address}${path}`),
    );
  }

  /**
   * Opens a page in the browser and lets it be.
   *
   * @param browser - the browser, after {@link watchPages}.
   * @param address - the page.
   * @returns what it did.
   */
  async visit(browser: HeadlessBrowser, address: string): Promise<IPageReport> {
    await this.full.clearLimits();
    await browser.goTo(address);
    // A field that takes the focus, and a picture that is not there, need a moment to run what they carry.
    await browser.evaluate('new Promise((resolve) => setTimeout(resolve, 50))');
    return browser.evaluate<IPageReport>(readReport);
  }

  /** Stops both servers and deletes the database. */
  async close(): Promise<void> {
    await this.admin.close();
    await new Promise((resolve) => {
      this.publicServer.close(resolve);
      this.publicServer.closeAllConnections();
    });
    await this.full.access.close();
  }
}

/** Has every page of the browser keep what its policy refuses. */
export async function watchPages(browser: HeadlessBrowser): Promise<void> {
  await browser.send('Page.enable', {});
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "window.refused = []; addEventListener('securitypolicyviolation', (event) => refused.push(event.effectiveDirective + ' ' + event.blockedURI));",
  });
}

/** @returns whether an answer is a page. */
export function isHtml({ headers }: Response): boolean {
  return headers.get('Content-Type')?.startsWith('text/html') === true;
}

/** Serves the files of the store as an object store does: under their own names, with their own types. */
export async function servePublicFiles({ files }: InMemoryPublishTarget): Promise<Server> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const key = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
    const file = files.get(key);
    const { contentType } = resolvePublishHeaders(key);
    response.writeHead(file === undefined ? 404 : 200, { 'Content-Type': contentType });
    response.end(file?.bytes ?? '');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}
