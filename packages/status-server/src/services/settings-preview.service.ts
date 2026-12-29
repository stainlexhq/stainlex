import {
  type FixedPageTheme,
  type PageFields,
  PageTheme,
  renderBrand,
  renderLetterIcon,
  resolvePublishHeaders,
  toDataAddress,
} from '@stainlex/status';

import { previewHeaders } from '../constants/security-headers.constant.js';
import { previewGoneWords, settingsWords } from '../constants/settings-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISettingsScreenTools } from '../interfaces/i-settings-screen.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readPreviewKey, toPreviewKey } from './settings-preview-key.function.js';

const { preview: words } = settingsWords;

/** Where a link of a preview says it leads. The frame opens no window, so nothing ever asks for it. */
const nowhere = 'https://preview.invalid/';

/** Shows the page as it would look, before anything is saved (F50, design appendix §D, screen 8). */
export class SettingsPreviewService {
  /** @param tools - what the screen works with. */
  constructor(private readonly tools: ISettingsScreenTools) {}

  /** @returns the page in the frame. */
  buildRoutes(): readonly Route[] {
    return [
      {
        method: 'GET',
        path: '/settings/preview/<key>',
        role: MemberRole.owner,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        frameHeaders: previewHeaders,
        handle: (request, context) => this.showPage(request, context),
      },
    ];
  }

  /**
   * Draws the panel with the page in its frame, the logo on both grounds, and the tab.
   *
   * @param fields - the settings to show.
   * @param isSaved - whether they are on the page. While they are not, the panel has an id for the button that leads to it.
   * @returns the panel.
   */
  renderPanel(fields: PageFields, isSaved: boolean): SafeHtml {
    const state = isSaved ? settingsWords.onPageNow : settingsWords.notSavedYet;
    return safeHtml`<section class="panel settings-preview"${isSaved ? '' : safeHtml` id="preview"`} aria-labelledby="preview-title"><div class="panel-header"><h2 class="panel-title" id="preview-title">${words.title}</h2><span class="small muted">${state}</span></div>
<div class="panel-body">
<iframe class="page-frame" src="/settings/preview/${toPreviewKey(fields)}" title="${words.frame}" sandbox=""></iframe><p class="hint">${words.hint}</p>
<div class="brand-samples">${this.renderSample(fields, PageTheme.light, words.onLight)}${this.renderSample(fields, PageTheme.dark, words.onDark)}${this.renderTab(fields)}</div>
</div></section>`;
  }

  /** @returns the top of a page in one theme, with the logo it would have there. */
  private renderSample(fields: PageFields, theme: FixedPageTheme, caption: string): SafeHtml {
    const brand = renderBrand({ ...fields, theme }, fields.name, (key) => `/${key}`);
    return safeHtml`<figure><div class="brand-sample" data-theme="${theme}"><span class="status-brand">${brand}</span></div><figcaption class="hint">${caption}</figcaption></figure>
`;
  }

  /** @returns the page's tab in a browser. */
  private renderTab({ faviconKey, name }: PageFields): SafeHtml {
    const letter = new TextEncoder().encode(renderLetterIcon(name).toString());
    const address = faviconKey === null ? toDataAddress('image/svg+xml', letter) : `/${faviconKey}`;
    return safeHtml`<figure><div class="tab-sample"><img src="${address}" alt="" width="16" height="16"><span>${name}</span></div><figcaption class="hint">${words.inTab}</figcaption></figure>`;
  }

  /**
   * Answers with the page itself. It holds its style and its logos, so the frame needs nothing from the admin.
   *
   * @remarks
   * Anybody can write such an address, and it would show their words at the admin's address. So it opens in a frame only, and
   * `frame-ancestors` lets nobody but the admin frame it.
   */
  private async showPage(request: Request, { parameters }: IMemberRouteContext): Promise<Response> {
    const preview = readPreviewKey(parameters.get('key') ?? '');
    if (preview === null || request.headers.get('Sec-Fetch-Dest') !== 'iframe') {
      throw new RequestRefusedException(404, new Map(), previewGoneWords);
    }
    const { id } = await this.tools.pages.requirePage();
    const { linkLabels, ...look } = preview;
    const markup = await this.tools.previews.drawFrontPage(id, {
      ...look,
      description: null,
      isHiddenFromSearch: false,
      links: linkLabels.map((label) => ({ label, url: nowhere })),
      logoKey: await this.readAddress(look.logoKey),
      darkLogoKey: await this.readAddress(look.darkLogoKey),
      faviconKey: null,
    });
    return new Response(markup, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }

  /** @returns an image as an address that holds it; `null` for none, and for one that is gone. */
  private async readAddress(key: string | null): Promise<string | null> {
    const bytes = key === null ? null : await this.tools.images.read(key);
    return key === null || bytes === null
      ? null
      : toDataAddress(resolvePublishHeaders(key).contentType, bytes);
  }
}
