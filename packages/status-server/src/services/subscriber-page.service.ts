import {
  PageTheme,
  removeTrailingSlashes,
  renderBrand,
  renderLetterIcon,
  toDataAddress,
} from '@stainlex/status';

import { subscriberRefusalWords, subscriberWords } from '../constants/subscriber-words.constant.js';
import type { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ISubscriberPage } from '../interfaces/i-subscriber-page.js';
import type { PageBrandService } from './page-brand.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { SubscriberAssetService } from './subscriber-asset.service.js';

/**
 * The frame of every page of the subscriber port, and its pages that say no (F50, look guide §4, `.door`): the team's name and
 * logo, one narrow column, and the way back to the public page.
 */
export class SubscriberPageService {
  /**
   * @param assets - where the style is served.
   * @param brands - knows whose page it is.
   * @param publicUrl - where readers go.
   */
  constructor(
    private readonly assets: Pick<SubscriberAssetService, 'stylePath' | 'toBrandPath'>,
    private readonly brands: Pick<PageBrandService, 'readBrand'>,
    private readonly publicUrl: string,
  ) {}

  /**
   * Answers with a page.
   *
   * @param page - what is on it.
   * @param status - the HTTP status.
   * @returns the answer.
   */
  async answer(page: ISubscriberPage, status = 200): Promise<Response> {
    return new Response((await this.renderPage(page)).toString(), {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  /**
   * Draws the link to the public page.
   *
   * @param label - its words.
   * @param anchor - the place on the page, such as `#get-updates`; empty for its top.
   * @returns the link, which looks like a button.
   */
  renderPageLink(label: string, anchor = ''): SafeHtml {
    const address = `${removeTrailingSlashes(this.publicUrl)}/${anchor}`;
    return safeHtml`<div class="door-next"><a class="button button-secondary" href="${address}">${label}</a></div>`;
  }

  /**
   * Draws the page of a refusal. It goes by the status alone, because the words of the exception are the admin's.
   *
   * @param refusal - the refusal.
   * @returns the whole page.
   */
  async render({
    headers,
    status,
  }: Pick<RequestRefusedException, 'headers' | 'status'>): Promise<string> {
    const content = this.renderPageLink(subscriberWords.openPage);
    const { title, text } = subscriberRefusalWords[status];
    const waitSeconds = Number(headers.get('Retry-After') ?? 0);
    const words = {
      title,
      text: waitSeconds === 0 ? text : subscriberWords.waitFor(Math.ceil(waitSeconds / 60)),
    };
    return (await this.renderPage({ ...words, content })).toString();
  }

  /** @returns the page that says that something went wrong inside, for when {@link render} did not end in time. */
  renderPlain(): Promise<string> {
    return this.render({ headers: new Map(), status: 500 });
  }

  private async renderPage({ title, text, content }: ISubscriberPage): Promise<SafeHtml> {
    const brand = await this.brands.readBrand();
    const { accentColour, faviconKey, name, theme } = brand;
    const letter = new TextEncoder().encode(renderLetterIcon(name, accentColour).toString());
    const icon = faviconKey === null ? toDataAddress('image/svg+xml', letter) : `/${faviconKey}`;
    const themeName = theme === PageTheme.dark ? '' : safeHtml` data-theme="${theme}"`;
    const brandPath = this.assets.toBrandPath(accentColour);
    const brandStyle =
      brandPath === null ? '' : safeHtml`<link rel="stylesheet" href="${brandPath}">\n`;
    return safeHtml`<!doctype html>
<html lang="en"${themeName}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} | ${name}</title>
<link rel="icon" href="${icon}">
<link rel="stylesheet" href="${this.assets.stylePath}">
${brandStyle}</head>
<body>
<main class="door"><div>
<p class="status-brand">${renderBrand(brand, name, (key) => `/${key}`)}</p>
<h1>${title}</h1>
<p class="lead">${text}</p>
${content}
</div></main>
</body>
</html>
`;
  }
}
