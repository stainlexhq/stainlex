import { PublishStage } from '../enums/publish-stage.enum.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPublishDocument } from '../interfaces/i-publish-document.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusPageServices } from '../interfaces/i-status-page-services.js';
import type { ITextDocument } from '../interfaces/i-text-document.js';
import type { PageScriptService } from './page-script.service.js';

/**
 * Lists the files readers get, and draws them (F50, design part 1 §5.1, appendix §E).
 *
 * @remarks
 * A new page, feed or JSON file joins the page by a line in `drawTexts`: its key, its stage and its text.
 */
export class SiteDocumentService implements ISiteDocumentSource {
  /**
   * @param pages - draws the pages and the files they load.
   * @param scripts - gives the script that keeps an open page up to date.
   */
  constructor(
    private readonly pages: IStatusPageServices,
    private readonly scripts: PageScriptService,
  ) {}

  /** @inheritdoc */
  async createDocuments(model: ISiteModel): Promise<IPublishDocument[]> {
    const { files, iconKey, styleKey } = await this.pages.assets.createAssets(model.page);
    const script = await this.scripts.createPageScript();
    const texts = [
      { key: script.key, stage: PublishStage.assets, text: script.text },
      ...this.drawTexts(model, { styleKey, iconKey, scriptKey: script.key }),
    ];
    const encoder = new TextEncoder();
    return [
      ...files.map(({ body, key }) => ({ key, body, stage: PublishStage.assets })),
      ...texts.map(({ key, stage, text }) => ({ key, body: encoder.encode(text), stage })),
    ];
  }

  /** Draws every file that is text and can change without a new name. */
  private drawTexts(model: ISiteModel, assets: IPageAssetKeys): ITextDocument[] {
    const { frontPage } = this.pages;
    return [
      {
        key: 'index.html',
        stage: PublishStage.front,
        text: frontPage.renderFrontPage(model, assets).toString(),
      },
    ];
  }
}
