import { type PageBrand, PageTheme, renderBrand } from '@stainlex/status';

import { type AdminIconName, adminIcons } from '../constants/admin-icons.constant.js';
import { adminMenu } from '../constants/admin-menu.constant.js';
import { roleLabels } from '../constants/role-labels.constant.js';
import type { IAdminMenuEntry } from '../interfaces/i-admin-menu-entry.js';
import type { IAdminScreen } from '../interfaces/i-admin-screen.js';
import type { IDoorOptions } from '../interfaces/i-door-options.js';
import type { IDocumentOptions } from '../interfaces/i-document-options.js';
import type { IRefusalWords } from '../interfaces/i-refusal-words.js';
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

/** The frame of every page of the admin (F50, look guide §4): the menu, the head of the page, and the plain page that says no. */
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
      screen.title,
      screen.brand,
      safeHtml`<a class="skip-link" href="#main">Skip to content</a>
<div class="admin">
<header class="admin-side">
<div class="admin-bar"><a class="status-brand" href="/">${renderOwnBrand(screen.brand)}</a><button class="button button-secondary button-small admin-menu-button" type="button" popovertarget="menu">Menu</button></div>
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
   * Draws the page that says no. It has no menu, because it is also for people who are not signed in.
   *
   * @param words - what to say.
   * @returns the whole page.
   */
  renderRefusal(words: IRefusalWords): Promise<SafeHtml> {
    const command =
      words.command === undefined ? '' : safeHtml`<pre tabindex="0">${words.command}</pre>`;
    const signIn =
      words.isSignInNext === true
        ? safeHtml`<form action="/sign-in"><button class="button">Sign in</button></form>`
        : '';
    return this.renderDoor(
      words.title,
      safeHtml`<p class="lead">${words.text}</p>${command}${signIn}`,
    );
  }

  /**
   * Draws a page for somebody who is not signed in: one narrow column, without the menu.
   *
   * @param title - the heading.
   * @param content - everything under it.
   * @param options - where to go on to.
   * @returns the whole page.
   */
  async renderDoor(
    title: string,
    content: SafeHtml,
    { nextAddress }: IDoorOptions = {},
  ): Promise<SafeHtml> {
    const brand = await this.brands.readBrand();
    return this.renderDocument(
      title,
      brand,
      safeHtml`<main class="door"><div>
<p class="status-brand">${renderOwnBrand(brand)}</p>
<h1>${title}</h1>
${content}
</div></main>`,
      nextAddress === undefined ? {} : { nextAddress },
    );
  }

  /** @returns the way back, the heading with its state, and the buttons beside it. */
  private renderHead({ title, back, state, actions }: IAdminScreen): SafeHtml {
    const backLink =
      back === undefined
        ? ''
        : safeHtml`<a class="back" href="${back.path}">${renderIcon('chevron')}${back.label}</a>
`;
    const heading =
      state === undefined
        ? safeHtml`<h1>${title}</h1>`
        : safeHtml`<div class="page-title"><h1>${title}</h1>${state}</div>`;
    return safeHtml`${backLink}<div class="page-head">${heading}${actions === null ? '' : safeHtml`<div class="actions">${actions}</div>`}</div>`;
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

  /** @returns the menu with the screens the person's role opens, the way out to the public page, and the person. */
  private renderMenu({ member, menuPath, publicUrl }: IAdminScreen): SafeHtml {
    const groups = adminMenu.map((group) => {
      const entries = group.filter((entry) => isRoleEnough(member.role, entry.role));
      return safeHtml`<ul>${entries.map((entry) => this.renderEntry(entry, menuPath))}</ul>
`;
    });
    const publicPage =
      publicUrl === null
        ? ''
        : safeHtml`<li><a href="${publicUrl}">${renderIcon('external')}Open the public page</a></li>
`;
    return safeHtml`<nav class="admin-nav" id="menu" popover aria-label="Admin">
${groups}<ul>${publicPage}<li><a href="/me">${renderIcon('people')}${member.name}<span class="admin-role">${roleLabels[member.role]}</span></a></li>
<li><form method="post" action="/sign-out">${this.forms.renderToken(member)}<button type="submit">${renderIcon('signOut')}Sign out</button></form></li></ul>
</nav>`;
  }

  private renderEntry({ path, icon, label }: IAdminMenuEntry, menuPath: string): SafeHtml {
    const current = path === menuPath ? safeHtml` aria-current="page"` : '';
    return safeHtml`<li><a href="${path}"${current}>${renderIcon(icon)}${label}</a></li>
`;
  }
}
