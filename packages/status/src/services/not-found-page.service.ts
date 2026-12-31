import { pageWords } from '../constants/page-words.constant.js';
import { statusIdPattern } from '../constants/status-id-pattern.constant.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { toPageAddress } from './page-address.function.js';
import { renderPageHero } from './page-hero.function.js';
import type { PageShellService } from './page-shell.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = pageWords.notFound;

/**
 * Draws `404.html`, which the store or the CDN sends for an address without a file (F50, design appendix §E).
 *
 * @remarks
 * Its script, which no other page has, leads the addresses that incidents had at Instatus to the present ones (task 1907).
 * Without the script the reader has the links to the other pages.
 */
export class NotFoundPageService {
  /** @param shell - draws the frame. */
  constructor(private readonly shell: PageShellService) {}

  /**
   * @param model - the public model, for the page's name and look.
   * @param assets - the files the page loads.
   * @returns the whole document. It says nothing about the parts, since an open one never asks for a newer page.
   */
  renderNotFoundPage(model: ISiteModel, assets: IPageAssetKeys): SafeHtml {
    const pages = [
      ['', words.now],
      ['history', words.history],
      ['uptime', words.uptime],
    ] as const;
    const links = pages.map(
      ([path, label]) => safeHtml`<a href="${toPageAddress(model.page, path)}">${label}</a> `,
    );
    return this.shell.renderPage({
      model,
      assets,
      title: words.title,
      navigationPath: null,
      isFinal: true,
      changedAtMs: null,
      content: safeHtml`${renderPageHero({ title: words.title, lede: words.lede })}
<div class="container status-main" data-status-key="page" data-status-id-pattern="${statusIdPattern}">
<section class="panel" data-status-key="other-pages" aria-labelledby="other-pages">
<div class="panel-header"><h2 class="panel-title" id="other-pages">${words.pages}</h2></div>
<div class="panel-body small feeds">${links}</div>
</section>
</div>
`,
    });
  }
}
