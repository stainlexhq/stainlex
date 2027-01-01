import { brandMark } from '../constants/brand-mark.constant.js';
import { type PageIconName, pageIcons } from '../constants/page-icons.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPageFrame } from '../interfaces/i-page-frame.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import { renderBrand } from './brand.function.js';
import type { CustomHtmlService } from './custom-html.service.js';
import { isHub } from './is-hub.function.js';
import { isSafeLink, toPageAddress } from './page-address.function.js';
import { renderPageIcon } from './page-icon.function.js';
import { toPageTitle } from './page-name.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = pageWords.shell;

/**
 * What a page may load and do: only files of its own host, and no form. An inline style or script is refused.
 *
 * @remarks
 * `data:` is for the small drawings inside the stylesheet, and for a typeface or a picture inside the team's own (D263).
 */
const contentPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data:";

/** The same for a preview, which has its files in itself and loads none. */
const inlineContentPolicy =
  "default-src 'none'; style-src data:; font-src data:; img-src data:; base-uri 'none'; form-action 'none'";

/** Where the feeds and "Get updates" are: on the front page. */
const updatesAnchor = '#get-updates';

/**
 * The frame of every public page (F50 look §4): the header, the notices about the page itself, and the footer. A team can
 * have its own header and footer (D263); everything between them stays ours.
 *
 * @remarks
 * The page works in full without its script. What it carries for it, the `data-status-*` attributes, is the contract in
 * the design appendix, §E.
 */
export class PageShellService {
  /**
   * @param time - writes days and times.
   * @param customHtml - draws the header and the footer of the team's own.
   */
  constructor(
    private readonly time: PageTimeService,
    private readonly customHtml: CustomHtmlService,
  ) {}

  /**
   * @param frame - the page.
   * @returns the whole document.
   */
  renderPage(frame: IPageFrame): SafeHtml {
    const { assets, content, model, oldTitle, title } = frame;
    const { page } = model;
    const { customFooterHtml, customHeaderHtml } = page;
    const script =
      assets.scriptKey === null
        ? ''
        : safeHtml`<script src="${toPageAddress(page, assets.scriptKey)}" defer></script>\n`;
    const customStyle =
      assets.customStyleKey === null
        ? ''
        : safeHtml`<link rel="stylesheet" href="${toFileAddress(frame, assets.customStyleKey)}">\n`;
    const old =
      oldTitle === undefined
        ? ''
        : safeHtml` data-status-old="${`${oldTitle} | ${toPageTitle(page.name)}`}"`;
    const body = safeHtml`<a class="skip-link" href="#main">${words.skipLink}</a>
${customHeaderHtml === null ? renderHeader(frame) : this.customHtml.renderHtml(customHeaderHtml)}
${renderNotices()}
<main id="main">
${content}</main>
${customFooterHtml === null ? this.renderFooter(frame) : this.customHtml.renderHtml(customFooterHtml)}`;
    return safeHtml`<!doctype html>
<html ${this.renderRootAttributes(frame)}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${resolveContentPolicy(frame)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title${old}>${title} | ${toPageTitle(page.name)}</title>
${page.description === null ? '' : safeHtml`<meta name="description" content="${page.description}">\n`}${page.isHiddenFromSearch ? safeHtml`<meta name="robots" content="noindex">\n` : ''}<link rel="icon" href="${toFileAddress(frame, assets.iconKey)}">
<link rel="stylesheet" href="${toFileAddress(frame, assets.styleKey)}">
${customStyle}${script}${renderLinkTarget(assets)}</head>
<body>
${renderIconSprite(body)}
${body}
</body>
</html>
`;
  }

  /** @returns the language, the theme and what the page says about itself to its script. */
  private renderRootAttributes({ changedAtMs, isFinal, model }: IPageFrame): SafeHtml {
    const { page, serial } = model;
    const changed =
      changedAtMs === null
        ? ''
        : safeHtml` data-status-changed="${new Date(changedAtMs).toISOString()}"`;
    const theme = page.theme === PageTheme.dark ? '' : safeHtml` data-theme="${page.theme}"`;
    return safeHtml`lang="${pageWords.language}"${theme} data-status-serial="${isFinal ? 'final' : serial}"${changed} data-status-live="${toPageAddress(page, 'live.json')}" data-status-zone="${page.timeZone}"`;
  }

  /** @returns when the page last changed, the team's links, and our line unless the team hides it. */
  private renderFooter({ changedAtMs, model }: IPageFrame): SafeHtml {
    const { isPoweredByHidden, links } = model.page;
    const drawnLinks = links
      .filter(({ url }) => isSafeLink(url))
      .map(({ label, url }) => safeHtml`<a href="${url}">${label}</a> `);
    const poweredBy = isPoweredByHidden
      ? ''
      : safeHtml`<a class="powered-by" href="https://stainlex.dev">${brandMark}${words.poweredBy}</a>`;
    return safeHtml`<footer class="status-footer"><div class="container">
${changedAtMs === null ? '' : this.renderChanged(changedAtMs, model.page)}<div class="status-links">${drawnLinks}${poweredBy}</div>
</div></footer>`;
  }

  /** @returns when the page last changed, and whose time it shows. */
  private renderChanged(changedAtMs: number, { timeZone }: ISitePage): SafeHtml {
    const zone = this.time.formatZone(changedAtMs, timeZone);
    const changed = this.time.formatFullMoment(changedAtMs, timeZone);
    return safeHtml`<p>${words.lastChanged(changed)} ${words.timeZone(toPlace(timeZone), zone)}</p>\n`;
  }
}

/**
 * @returns what a page may load and do. Only the front page has the form for emails, so it alone may send to the subscriber
 *   port, by a form or by the script. `'self'` is for the way back: browsers hold a redirect after a form to the policy too.
 */
function resolveContentPolicy({ assets, model, navigationPath }: IPageFrame): string {
  if (assets.isInline === true) return inlineContentPolicy;
  const { subscriberUrl } = model.page;
  if (subscriberUrl === undefined || navigationPath !== '') {
    return `${contentPolicy}; connect-src 'self'; base-uri 'none'; form-action 'none'`;
  }
  const { origin } = new URL(subscriberUrl);
  return `${contentPolicy}; connect-src 'self' ${origin}; base-uri 'none'; form-action 'self' ${origin}`;
}

/** @returns the header: the page's name, its other pages and the way to the feeds. A hub has no uptime to show. */
function renderHeader(frame: IPageFrame): SafeHtml {
  const { model, navigationPath } = frame;
  const { page } = model;
  const entries = [
    ['', words.now],
    ['history', words.history],
    ['uptime', words.uptime],
  ] as const;
  const shown = isHub(model) ? entries.filter(([path]) => path !== 'uptime') : entries;
  const links = shown.map(([path, label]) => {
    const current = path === navigationPath ? safeHtml` aria-current="page"` : '';
    return safeHtml`<a href="${toPageAddress(page, path)}"${current}>${label}</a> `;
  });
  const updates = navigationPath === '' ? updatesAnchor : toPageAddress(page, updatesAnchor);
  return safeHtml`<header class="status-header"><div class="container">
<a class="status-brand" href="${toPageAddress(page, '')}">${renderBrand(page, toPageTitle(page.name), (key) => toFileAddress(frame, key))}</a>
<nav class="status-nav" aria-label="${words.navigation}">${links}</nav>
<a class="button button-secondary button-small" href="${updates}">${words.getUpdates}</a>
</div></header>`;
}

/** @returns the address of a file the page loads; a preview has the file itself there already. */
function toFileAddress({ assets, model }: IPageFrame, key: string): string {
  return assets.isInline === true ? key : toPageAddress(model.page, key);
}

/**
 * @returns for a preview, what sends every link to a new window. Its frame may open none, so a link does nothing there, and
 *   does not put another page in place of the preview.
 */
function renderLinkTarget({ isInline }: IPageAssetKeys): SafeHtml | string {
  return isInline === true ? safeHtml`<base target="_blank">\n` : '';
}

/** @returns the notices the page's script shows when it cannot tell whether the page is current, both hidden until then. */
function renderNotices(): SafeHtml {
  const icon = renderPageIcon('degraded');
  return safeHtml`<p class="hidden-text" role="status" data-status-announce="${words.pageUpdated}"></p>
<div role="status" data-status-key="notices">
<div class="status-notice" data-status-notice="old" hidden><p class="container">${icon}<span><b>${words.outOfDate}</b> ${words.lastConfirmed} <span data-status-time></span>.</span></p></div>
<div class="status-notice" data-status-notice="by-hand" hidden><p class="container">${icon}<span><b>${words.updatedByHand} <span data-status-time></span>.</b> ${words.updatesPaused}</span></p></div>
</div>`;
}

/**
 * @param body - the page.
 * @returns the drawings of the icons it uses, and no others. They are lines without a style, too.
 */
function renderIconSprite(body: SafeHtml): SafeHtml {
  const markup = body.toString();
  const names = (Object.keys(pageIcons) as PageIconName[]).filter((name) =>
    markup.includes(`"#icon-${name}"`),
  );
  return safeHtml`<svg width="0" height="0" class="icon-sprite" aria-hidden="true">
${names.map(
  (name) =>
    safeHtml`<symbol id="icon-${name}" viewBox="0 0 16 16" fill="none" stroke="currentColor">${pageIcons[name]}</symbol>\n`,
)}</svg>`;
}

/** @returns the place a zone is named after, such as `New York`. */
export function toPlace(timeZone: string): string {
  return timeZone.slice(timeZone.lastIndexOf('/') + 1).replaceAll('_', ' ');
}
