import { type PageBrand, PageTheme, renderBrand } from '@stainlex/status';

import { type AdminIconName, adminIcons } from '../constants/admin-icons.constant.js';
import { adminMenu } from '../constants/admin-menu.constant.js';
import { returnPathRules } from '../constants/return-path-rules.constant.js';
import { roleLabels } from '../constants/role-labels.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminMenuEntry } from '../interfaces/i-admin-menu-entry.js';
import type { IAdminScreen } from '../interfaces/i-admin-screen.js';
import type { IDoorOptions } from '../interfaces/i-door-options.js';
import type { IDocumentOptions } from '../interfaces/i-document-options.js';
import type { AdminAssetService } from './admin-asset.service.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import type { PageBrandService } from './page-brand.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { isRoleEnough } from './route-permission.function.js';

/** @returns the team's logo and name; without a logo the name alone, and never our own mark. */
function renderOwnBrand(brand: PageBrand): SafeHtml {
  return renderBrand(brand, brand.name, (key) => `/${key}`);
}

/** The frame of every page of the admin (F50, look guide §4): the menu, the head of the page, and the plain page without the menu. */
export class AdminShellService {
  /**
   * @param assets - where the style is served.
   * @param forms - draws the token in the form that signs out.
   * @param brands - knows whose admin it is, for the pages of somebody who is not signed in.
   */
  constructor(
    private readonly assets: AdminAssetService,
    private readonly forms: AdminFormService,
    private readonly brands: Pick<PageBrandService, 'readBrand'>,
  ) {}

  /**
   * Draws a screen with the menu, for somebody who is signed in.
   *
   * @param screen - the screen.
   * @returns the whole page.
   */
  renderScreen(screen: IAdminScreen): SafeHtml {
    return this.renderDocument(
      screen.tabTitle ?? screen.title,
      screen.brand,
      safeHtml`<a class="skip-link" href="#main">Skip to content</a>
<div class="admin">
<header class="admin-side">
<div class="admin-bar"><a class="status-brand" href="/">${renderOwnBrand(screen.brand)}</a>${this.renderReportLink(screen)}<button class="button button-secondary button-small admin-menu-button" type="button" popovertarget="menu">Menu</button></div>
${this.renderMenu(screen)}
</header>
<main class="admin-main" id="main"><div class="admin-content">
${screen.message ?? ''}${this.renderHead(screen)}
${screen.content}
</div></main>
</div>`,
      { scriptPath: this.assets.scriptPath },
    );
  }

  /**
   * Draws the hidden field that carries the wanted page through a sign-in.
   *
   * @param returnPath - a path that `resolveReturnPath` gave; `null` for Home.
   * @returns the field; nothing for Home.
   */
  renderReturnField(returnPath: string | null): SafeHtml | string {
    return returnPath === null
      ? ''
      : safeHtml`<input type="hidden" name="${returnPathRules.fieldName}" value="${returnPath}">`;
  }

  /**
   * Draws a page for somebody who is not signed in: one narrow column, without the menu.
   *
   * @param title - the heading.
   * @param content - everything under it.
   * @param options - where to go on to, and whether it needs the script.
   * @returns the whole page.
   */
  async renderDoor(
    title: string,
    content: SafeHtml,
    { heading, nextAddress, hasScript = false, isWide = false }: IDoorOptions = {},
  ): Promise<SafeHtml> {
    const brand = await this.brands.readBrand();
    return this.renderDocument(
      title,
      brand,
      safeHtml`<main class="${isWide ? 'admin admin-main door-wide' : 'door'}"><div>
<p class="status-brand">${renderOwnBrand(brand)}</p>
<h1>${heading ?? title}</h1>
${content}
</div></main>`,
      {
        ...(nextAddress === undefined ? {} : { nextAddress }),
        ...(hasScript ? { scriptPath: this.assets.scriptPath } : {}),
      },
    );
  }

  /** @returns the way back, the heading with its state and what stands under it, and the buttons beside it. */
  private renderHead({
    title,
    heading: drawn,
    back,
    state,
    note,
    actions,
  }: IAdminScreen): SafeHtml {
    const backLink =
      back === undefined
        ? ''
        : safeHtml`<a class="back" href="${back.path}">${renderIcon('chevron')}${back.label}</a>
`;
    const heading =
      state === undefined
        ? safeHtml`<h1>${drawn ?? title}</h1>`
        : safeHtml`<div class="page-title"><h1>${drawn ?? title}</h1>${state}</div>`;
    const text =
      note === undefined ? heading : safeHtml`<div class="page-head-text">${heading}${note}</div>`;
    return safeHtml`${backLink}<div class="page-head">${text}${actions === null ? '' : safeHtml`<div class="actions">${actions}</div>`}</div>`;
  }

  /** @returns a whole page. */
  private renderDocument(
    title: string,
    { faviconKey, name, theme }: PageBrand,
    body: SafeHtml,
    { nextAddress, scriptPath }: IDocumentOptions,
  ): SafeHtml {
    const next =
      nextAddress === undefined
        ? ''
        : safeHtml`
<meta http-equiv="refresh" content="${`0;url=${nextAddress}`}">`;
    const script =
      scriptPath === undefined
        ? ''
        : safeHtml`<script src="${scriptPath}" defer></script>
`;
    const themeName = theme === PageTheme.dark ? '' : safeHtml` data-theme="${theme}"`;
    return safeHtml`<!doctype html>
<html lang="en"${themeName}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${next}
<title>${title} | ${name} admin</title>
<link rel="icon" href="/${faviconKey ?? 'favicon.ico'}">
<link rel="stylesheet" href="${this.assets.stylePath}">
${script}</head>
<body>
${this.renderIconSprite(body)}
${body}
</body>
</html>
`;
  }

  /** @returns the drawings of the icons the page uses, and no others. */
  private renderIconSprite(body: SafeHtml): SafeHtml {
    const markup = body.toString();
    const names = (Object.keys(adminIcons) as AdminIconName[]).filter((name) =>
      markup.includes(`"#icon-${name}"`),
    );
    return safeHtml`<svg width="0" height="0" class="icon-sprite" aria-hidden="true">${names.map(
      (name) =>
        safeHtml`<symbol id="icon-${name}" viewBox="0 0 16 16">${adminIcons[name]}</symbol>`,
    )}</svg>`;
  }

  /**
   * @returns the way to report a problem, on every screen and in reach of a thumb: it is what people come for in a hurry.
   *   On a phone the style shows its first word only.
   */
  private renderReportLink({ member }: IAdminScreen): SafeHtml | string {
    return isRoleEnough(member.role, MemberRole.editor)
      ? safeHtml`<a class="button button-secondary button-small admin-report" href="/incidents/new"><span>Report<span class="admin-report-more"> a problem</span></span></a>`
      : '';
  }

  /** @returns the menu with the screens the person's role opens, the way out to the public page, and the person. */
  private renderMenu({ member, menuPath, publicUrl }: IAdminScreen): SafeHtml {
    const groups = adminMenu.flatMap((group) => {
      const entries = group.filter((entry) => isRoleEnough(member.role, entry.role));
      if (entries.length === 0) {
        return [];
      }
      return safeHtml`<ul>${entries.map((entry) => this.renderEntry(entry, menuPath))}</ul>
`;
    });
    const publicPage =
      publicUrl === null
        ? ''
        : safeHtml`<li><a href="${publicUrl}">${renderIcon('external')}Open the public page</a></li>
`;
    return safeHtml`<nav class="admin-nav" id="menu" popover aria-label="Admin">
${groups}<ul>${publicPage}<li><a href="/me"${this.renderCurrent('/me', menuPath)}>${renderIcon('people')}${member.name}<span class="admin-role">${roleLabels[member.role]}</span></a></li>
<li><form method="post" action="/sign-out">${this.forms.renderToken(member)}<button type="submit">${renderIcon('signOut')}Sign out</button></form></li></ul>
</nav>`;
  }

  /** @returns the mark of the menu's line whose screen is open. */
  private renderCurrent(path: string, menuPath: string): SafeHtml | string {
    return path === menuPath ? safeHtml` aria-current="page"` : '';
  }

  private renderEntry({ path, icon, label }: IAdminMenuEntry, menuPath: string): SafeHtml {
    return safeHtml`<li><a href="${path}"${this.renderCurrent(path, menuPath)}>${renderIcon(icon)}${label}</a></li>
`;
  }
}
