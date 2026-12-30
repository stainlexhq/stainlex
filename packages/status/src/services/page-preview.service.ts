import type { IClock } from '@stainlex/writer-kit';

import type { PageFields } from '../interfaces/i-page-fields.js';
import type { ISignUpSettings } from '../interfaces/i-sign-up-settings.js';
import type { ISiteEdition } from '../interfaces/i-site-edition.js';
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
   * @param addresses - where readers open it, and where they sign up for emails.
   * @returns the model, with the serial number 0, because no pass has made it.
   */
  async readModel(
    pageId: string,
    addresses: Pick<ISiteEdition, 'publicUrl' | 'signUp'>,
  ): Promise<ISiteModel> {
    const nowMs = this.clock.now().getTime();
    const content = await this.contents.readContent(pageId, nowMs);
    const changedAtMs = content.lastWrittenAtMs ?? nowMs;
    const edition = { serial: 0, changedAtMs, ...addresses, emergencyFileIds: [] };
    return this.mapper.mapSiteModel({ ...content, edition });
  }

  /**
   * Draws the page.
   *
   * @param pageId - the page.
   * @param signUp - where readers sign up for emails; `undefined` while they cannot.
   * @param fields - its name and settings as they would be; the title of the list of other status pages is the saved one. The logos are `data:` addresses, because the page loads nothing.
   * @returns the whole document, with its files in it. It has no script.
   */
  async drawFrontPage(
    pageId: string,
    signUp: ISignUpSettings | undefined,
    fields: Omit<PageFields, 'linkedPagesTitle'>,
  ): Promise<string> {
    const model = await this.readModel(pageId, { publicUrl: '', signUp });
    const page = { ...model.page, ...fields };
    const { assets, frontPage } = this.pages;
    const inlineAssets = assets.createInlineAssets(page);
    return frontPage.renderFrontPage({ ...model, page }, inlineAssets).toString();
  }
}
