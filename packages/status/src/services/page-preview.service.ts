import type { IClock } from '@stainlex/writer-kit';

import type { PageFields } from '../interfaces/i-page-fields.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusPageServices } from '../interfaces/i-status-page-services.js';
import type { SiteContentService } from './site-content.service.js';
import type { SiteModelMapperService } from './site-model-mapper.service.js';

/**
 * Shows the page as it is now, before any of it is published (F50, design appendix §D): the front page with other settings, for
 * screen 8, and the public model, for `GET P/preview`.
 */
export class PagePreviewService {
  /**
   * @param contents - reads the page.
   * @param mapper - makes the public model from it, so that a preview shows nothing the page would not.
   * @param pages - draws the page and its style.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly contents: SiteContentService,
    private readonly mapper: SiteModelMapperService,
    private readonly pages: Pick<IStatusPageServices, 'assets' | 'frontPage'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Makes the public model of the page. Nothing is drawn, so it costs little on a large page.
   *
   * @param pageId - the page.
   * @param publicUrl - where readers open it.
   * @returns the model, with the serial number 0, because no pass has made it.
   */
  async readModel(pageId: string, publicUrl: string): Promise<ISiteModel> {
    const nowMs = this.clock.now().getTime();
    const { rows, days, figures, lastWrittenAtMs } = await this.contents.readContent(pageId, nowMs);
    const changedAtMs = lastWrittenAtMs ?? nowMs;
    const edition = { serial: 0, changedAtMs, publicUrl, emergencyFileIds: [] };
    return this.mapper.mapSiteModel({ rows, days, figures, edition });
  }

  /**
   * Draws the page.
   *
   * @param pageId - the page.
   * @param fields - its name and settings as they would be. The logos are `data:` addresses, because the page loads nothing.
   * @returns the whole document, with its files in it. It has no script.
   */
  async drawFrontPage(pageId: string, fields: PageFields): Promise<string> {
    const model = await this.readModel(pageId, '');
    const page = { ...model.page, ...fields };
    const { assets, frontPage } = this.pages;
    const inlineAssets = assets.createInlineAssets(page);
    return frontPage.renderFrontPage({ ...model, page }, inlineAssets).toString();
  }
}
