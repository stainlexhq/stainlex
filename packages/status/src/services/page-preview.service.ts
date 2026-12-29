import type { IClock } from '@stainlex/writer-kit';

import type { PageFields } from '../interfaces/i-page-fields.js';
import type { IStatusPageServices } from '../interfaces/i-status-page-services.js';
import type { SiteContentService } from './site-content.service.js';
import type { SiteModelMapperService } from './site-model-mapper.service.js';

/** Draws the front page as it would be with other settings, and publishes nothing (F50, design appendix §D, screen 8). */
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
   * Draws the page.
   *
   * @param pageId - the page.
   * @param fields - its name and settings as they would be. The logos are `data:` addresses, because the page loads nothing.
   * @returns the whole document, with its files in it. It has no script.
   */
  async drawFrontPage(pageId: string, fields: PageFields): Promise<string> {
    const nowMs = this.clock.now().getTime();
    const { rows, days, figures, lastWrittenAtMs } = await this.contents.readContent(pageId, nowMs);
    const changedAtMs = lastWrittenAtMs ?? nowMs;
    const edition = { serial: 0, changedAtMs, publicUrl: '', emergencyFileIds: [] };
    const model = this.mapper.mapSiteModel({ rows, days, figures, edition });
    const page = { ...model.page, ...fields };
    const { assets, frontPage } = this.pages;
    const inlineAssets = assets.createInlineAssets(page);
    return frontPage.renderFrontPage({ ...model, page }, inlineAssets).toString();
  }
}
