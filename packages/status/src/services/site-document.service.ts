import { EventKind } from '../enums/event-kind.enum.js';
import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IOldDocumentRequest } from '../interfaces/i-old-document-request.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusPageServices } from '../interfaces/i-status-page-services.js';
import type { ITextDocument } from '../interfaces/i-text-document.js';
import type { PageScriptService } from './page-script.service.js';

/** The file most tools read, which is written with the front page. */
const summaryKey = 'api/v2/summary.json';

/** What the key of a month's page begins with. */
const monthPrefix = 'history/';

/**
 * Lists the files readers get, and draws them (F50, design part 1 §5.1, appendix §E).
 *
 * @remarks
 * A new page joins the others by a line in `drawTexts`: its key, its stage and its text.
 */
export class SiteDocumentService implements ISiteDocumentSource {
  /**
   * @param pages - draws the pages and the files they load.
   * @param scripts - gives the scripts of the pages.
   */
  constructor(
    private readonly pages: IStatusPageServices,
    private readonly scripts: PageScriptService,
  ) {}

  /** @inheritdoc */
  async createDocuments(model: ISiteModel): Promise<IPublishDocument[]> {
    const { customStyleKey, files, iconKey, styleKey } = await this.pages.assets.createAssets(
      model.page,
    );
    const script = await this.scripts.createPageScript();
    const notFoundScript = await this.scripts.createNotFoundScript();
    const assets = { styleKey, customStyleKey, iconKey, scriptKey: script.key };
    const notFoundAssets = { ...assets, scriptKey: notFoundScript.key };
    const { notFoundPage } = this.pages;
    const texts = [
      ...[script, notFoundScript].map((file) => ({ ...file, stage: PublishStage.assets })),
      ...this.drawTexts(model, assets),
      {
        key: '404.html',
        stage: PublishStage.pages,
        text: notFoundPage.renderNotFoundPage(model, notFoundAssets).toString(),
      },
    ];
    return [
      ...files.map(({ body, key }) => ({ key, body, stage: PublishStage.assets })),
      ...texts.map(toDocument),
      ...this.pages.apiV2.createFiles(model).map(({ body, key }) => ({
        key,
        body,
        stage: key === summaryKey ? PublishStage.front : PublishStage.pages,
      })),
      ...this.pages.feeds
        .createFiles(model)
        .map(({ body, key }) => ({ key, body, stage: PublishStage.pages })),
    ];
  }

  /** @inheritdoc */
  async createOldDocuments(request: IOldDocumentRequest): Promise<IPublishDocument[]> {
    const { history, isWanted, model } = request;
    const { customStyleKey, iconKey, styleKey } = await this.pages.assets.createAssets(model.page);
    const { key: scriptKey } = await this.scripts.createPageScript();
    const assets = { styleKey, customStyleKey, iconKey, scriptKey };
    const currentIds = new Set(model.events.map(({ id }) => id));
    const events = history.events.filter(
      ({ id, kind }) =>
        !currentIds.has(id) &&
        (isWanted(toIncidentKey(id)) ||
          (kind === EventKind.incident && isWanted(toIncidentFileKey(id)))),
    );
    const fileKeys = new Set(events.map(({ id }) => toIncidentFileKey(id)));
    const files = this.pages.apiV2.createFiles({ ...history, events });
    return [
      ...this.drawOldMonths(request, assets).map(toDocument),
      ...events.map((event) => toDocument(this.drawIncident(history, event, assets))),
      ...files
        .filter(({ key }) => fileKeys.has(key))
        .map(({ body, key }) => ({ key, body, stage: PublishStage.pages })),
    ];
  }

  /** Draws every page that can change without a new name, but `404.html`, which has a script of its own. */
  private drawTexts(model: ISiteModel, assets: IPageAssetKeys): ITextDocument[] {
    const { frontPage, historyPage, uptimePage } = this.pages;
    const { front, pages } = PublishStage;
    const history = historyPage.renderHistoryPage(model, assets).toString();
    return [
      ...model.events.map((event) => this.drawIncident(model, event, assets)),
      ...historyPage.listMonths(model).map((month) => ({
        key: `${monthPrefix}${month}`,
        stage: pages,
        text: historyPage.renderMonthPage(model, month, assets).toString(),
      })),
      { key: 'history', stage: pages, text: history },
      { key: 'uptime', stage: pages, text: uptimePage.renderUptimePage(model, assets).toString() },
      {
        key: 'index.html',
        stage: front,
        text: frontPage.renderFrontPage(model, assets).toString(),
      },
    ];
  }

  /** Draws the page of one incident or downtime. */
  private drawIncident(
    model: ISiteModel,
    event: ISiteEvent,
    assets: IPageAssetKeys,
  ): ITextDocument {
    return {
      key: toIncidentKey(event.id),
      stage: PublishStage.pages,
      text: this.pages.incidentPage.renderIncidentPage(model, event, assets).toString(),
    };
  }

  /** Draws the wanted months between the oldest there is and the first one the model still holds. */
  private drawOldMonths(
    { history, isWanted, model, publishedKeys }: IOldDocumentRequest,
    assets: IPageAssetKeys,
  ): ITextDocument[] {
    const { historyPage } = this.pages;
    const [oldestKept = null] = publishedKeys
      .filter((key) => key.startsWith(monthPrefix))
      .map((key) => key.slice(monthPrefix.length))
      .sort();
    const months = historyPage.listAllMonths(history, oldestKept);
    const currentMonths = new Set(historyPage.listMonths(model));
    return months
      .filter((month) => !currentMonths.has(month) && isWanted(`${monthPrefix}${month}`))
      .map((month) => ({
        key: `${monthPrefix}${month}`,
        stage: PublishStage.pages,
        text: historyPage.renderOldMonthPage(history, month, months, assets).toString(),
      }));
  }
}

/** @returns the key of an event's page. */
function toIncidentKey(id: string): string {
  return `incidents/${id}`;
}

/** @returns the key of an incident's file for tools; a downtime has none. */
function toIncidentFileKey(id: string): string {
  return `api/v2/incidents/${id}.json`;
}

/** @returns a text file as bytes. */
function toDocument({ key, stage, text }: ITextDocument): IPublishDocument {
  return { key, stage, body: new TextEncoder().encode(text) };
}
