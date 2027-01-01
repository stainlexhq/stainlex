import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { PageTheme } from '../../packages/status/src/enums/page-theme.enum.js';
import type { ISiteModel } from '../../packages/status/src/interfaces/i-site-model.js';
import type { ISitePage } from '../../packages/status/src/interfaces/i-site-page.js';
import { PageScriptService } from '../../packages/status/src/services/page-script.service.js';
import { resolvePublishHeaders } from '../../packages/status/src/services/publish-headers.function.js';
import { createStatusPageServices } from '../../packages/status/src/status-page.module.js';
import { createDowntimeModel } from '../../packages/status/src/test-support/front-page-models.spec-support.js';
import { hubModels } from '../../packages/status/src/test-support/hub-models.spec-support.js';
import {
  createHistoryModel,
  createQuietModel,
} from '../../packages/status/src/test-support/history-models.spec-support.js';

/** The accent colours the pages are drawn with: none, a loud one, one that is hard to see on a light page and one on a dark page. */
export const accentColours = [null, '#e5007d', '#ffd400', '#000000'] as const;

/** Where the pages in a colour of their own have their form for emails, which has the one filled button. */
const subscriberUrl = 'https://status-mail.larkmoor.example';

/** The logo of every listed status page: a square, since only its place matters here. */
const exampleLogo =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#51635a"/></svg>';

/** The hubs, with the sign-up form that says what a hub sends, and the page with components and suppliers. */
const pagesWithLists = {
  hub: hubModels['hub-trouble'](),
  'hub-yellow': withAccent(hubModels['hub-trouble'](), '#ffd400'),
  'long-hub': hubModels['hub-many'](),
  suppliers: hubModels['page-suppliers'](),
};

/** @returns the page of a team with a colour of its own. */
function withAccent(model: ISiteModel, accentColour: string): ISiteModel {
  return { ...model, page: { ...model.page, accentColour } };
}

/** A public page in one state. */
export interface IPublicPage {
  /** What it is, for the report. */
  readonly name: string;
  /** Its path. */
  readonly path: string;
}

/** @returns every kind of public page of one model by its path, as `name` and HTML. */
async function drawPages(
  folder: string,
  model: ISiteModel,
  files: Map<string, string | Uint8Array>,
): Promise<IPublicPage[]> {
  const services = createStatusPageServices();
  const script = await new PageScriptService().createPageScript();
  const url = `https://status.larkmoor.example/${folder}`;
  const placed = { ...model, page: { ...model.page, url } };
  const { files: assetFiles, ...keys } = await services.assets.createAssets(placed.page);
  const assets = { ...keys, scriptKey: script.key };
  assetFiles.forEach(({ key, body }) => files.set(`/${folder}/${key}`, body));
  files.set(`/${folder}/${script.key}`, script.text);
  placed.linkedPages.forEach(({ logoKey }) =>
    files.set(`/${folder}/${logoKey ?? ''}`, exampleLogo),
  );
  const { frontPage, historyPage, incidentPage, notFoundPage, uptimePage } = services;
  const month = historyPage.listMonths(placed)[1];
  const pages: ReadonlyArray<readonly [string, string, string]> = [
    ['front page', '', frontPage.renderFrontPage(placed, assets).toString()],
    ['history', 'history', historyPage.renderHistoryPage(placed, assets).toString()],
    ...(month === undefined
      ? []
      : [
          [
            'one month',
            `history/${month}`,
            historyPage.renderMonthPage(placed, month, assets).toString(),
          ] as const,
        ]),
    ['uptime', 'uptime', uptimePage.renderUptimePage(placed, assets).toString()],
    ['not found', '404.html', notFoundPage.renderNotFoundPage(placed, assets).toString()],
    ...placed.events
      .slice(0, 6)
      .map(
        (event) =>
          [
            `event ${event.id}`,
            `incidents/${event.id}`,
            incidentPage.renderIncidentPage(placed, event, assets).toString(),
          ] as const,
      ),
  ];
  return pages.map(([name, key, html]) => {
    const path = `/${folder}/${key}`;
    files.set(path, html);
    return { name: `${folder}: ${name}`, path };
  });
}

/** @returns the look of a page with this accent. */
function toLook(accentColour: string | null): Partial<ISitePage> {
  const look = { accentColour, theme: PageTheme.dark };
  return accentColour === null ? look : { ...look, subscriberUrl };
}

/**
 * Every public page on this machine: a quiet day, an incident and downtime, each in our colours and in accents of others, and
 * the front pages with a list of other status pages.
 */
export class StatusAccessPages {
  private constructor(
    /** The pages. */
    readonly pages: readonly IPublicPage[],
    private readonly server: Server,
  ) {}

  /** The address of the host, without a slash at the end. */
  get address(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  /** Draws and serves them. */
  static async open(): Promise<StatusAccessPages> {
    const files = new Map<string, string | Uint8Array>();
    const pages: IPublicPage[] = [];
    const models = {
      quiet: createQuietModel(),
      incident: createHistoryModel(),
      downtime: createDowntimeModel(),
    };
    for (const [name, model] of Object.entries(models)) {
      for (const accentColour of accentColours) {
        const folder = accentColour === null ? name : `${name}-${accentColour.slice(1)}`;
        const page = { ...model.page, ...toLook(accentColour) };
        const drawn = await drawPages(folder, { ...model, page }, files);
        // Another accent changes only colours, and the front page has every place that takes one.
        pages.push(...(accentColour === null ? drawn : drawn.slice(0, 1)));
      }
    }
    for (const [name, model] of Object.entries(pagesWithLists)) {
      const page = { ...model.page, subscriberUrl: 'https://status-mail.example.net' };
      // The list is on the front page alone.
      pages.push(...(await drawPages(name, { ...model, page }, files)).slice(0, 1));
    }
    const server = createServer((request, response) => {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      const body = files.get(path);
      const { contentType } = resolvePublishHeaders(path.slice(1));
      response.writeHead(body === undefined ? 404 : 200, { 'Content-Type': contentType });
      response.end(body ?? '');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return new StatusAccessPages(pages, server);
  }

  /** Stops the server. */
  async close(): Promise<void> {
    await new Promise((resolve) => {
      this.server.close(resolve);
      this.server.closeAllConnections();
    });
  }
}
