import { mailFonts } from '../constants/mail-fonts.constant.js';
import { mailColourClasses as classes } from '../constants/mail-palettes.constant.js';
import { mailWords } from '../constants/mail-words.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IMailContent } from '../interfaces/i-mail-content.js';
import type { IMailFact } from '../interfaces/i-mail-fact.js';
import type { IMailLink } from '../interfaces/i-mail-link.js';
import type { IMailPalette } from '../interfaces/i-mail-palette.js';
import type { IMailUpdate } from '../interfaces/i-mail-update.js';
import type { IncidentMarkdownService } from './incident-markdown.service.js';
import { writeMailDarkStyle } from './mail-dark-style.function.js';
import { resolveMailPalette } from './mail-palette.function.js';
import { safeHtml } from './safe-html.function.js';
import { styleMailMarkup } from './style-mail-markup.function.js';

/** The width of the card in a program that does not know `max-width`. */
const cardWidth = 600;

/** What every table of a mail starts with: no space of its own, and a role that says it is for layout. */
const layoutTable = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/**
 * Draws a mail to a subscriber as HTML that survives Gmail and Outlook (F50, task 1792; look guide §2 and §3).
 *
 * @remarks
 * - **Tables, inline styles and system fonts,** because Outlook for Windows draws with Word and Gmail drops what it does not know.
 *   Every colour is inline, in the light theme; `writeMailDarkStyle` lets the programs that go dark swap the same colours by class.
 * - **It loads nothing but the page's logo.** No picture of ours, no web font, no stylesheet, no counter. Every link goes straight
 *   to the page or the subscriber port, never through an address that counts clicks.
 * - **Every word of a person or a team is escaped** by `safeHtml`; the team's Markdown is drawn by `IncidentMarkdownService`, in which
 *   nothing can run, and only given a style. The whole is a string, since nothing draws it into anything else.
 */
export class MailHtmlService {
  /** @param markdown - draws the text of an update. */
  constructor(private readonly markdown: IncidentMarkdownService) {}

  /**
   * @param content - what the mail says.
   * @returns the whole document.
   */
  render(content: IMailContent): string {
    const light = resolveMailPalette(content.accentColour, PageTheme.light);
    const card = [
      this.renderState(content, light),
      this.renderTitle(content, light),
      this.renderLead(content, light),
      this.renderFacts(content.facts, light),
      this.renderNewest(content.newest, light),
      this.renderEarlier(content.earlier, light),
      this.renderAction(content.action, light),
      this.renderAfterAction(content.afterAction, light),
    ].join('');
    return this.renderDocument(content, card, this.renderFooter(content, light), light);
  }

  /** @returns the document around the card: the head, the page's name or logo, the card and what stands below it. */
  private renderDocument(
    content: IMailContent,
    card: string,
    footer: string,
    light: IMailPalette,
  ): string {
    const { accentColour, logoUrl, pageName, pageUrl, preheader, subject } = content;
    const brand =
      logoUrl === null
        ? safeHtml`<a href="${pageUrl}" class="${classes.text}" style="color:${light.text};font-size:15px;font-weight:500;text-decoration:none;">${pageName}</a>`
        : safeHtml`<a href="${pageUrl}" style="text-decoration:none;"><img src="${logoUrl}" alt="${pageName}" height="28" style="display:block;border:0;height:28px;width:auto;max-width:240px;"></a>`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<title>${safeHtml`${subject}`.toString()}</title>
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin: 0; padding: 0; -webkit-text-size-adjust: 100%; }
a { overflow-wrap: anywhere; }
${writeMailDarkStyle(resolveMailPalette(accentColour, PageTheme.dark))}
</style>
</head>
<body class="${classes.surface}" style="margin:0;padding:0;background-color:${light.surface};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${light.surface};">${safeHtml`${preheader}`.toString()}</div>
<table ${layoutTable} width="100%" bgcolor="${light.surface}" class="${classes.surface}" style="background-color:${light.surface};"><tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table ${layoutTable} width="${String(cardWidth)}"><tr><td><![endif]-->
<table ${layoutTable} width="100%" style="max-width:${String(cardWidth)}px;font-family:${mailFonts.text};">
<tr><td style="padding:0 4px 16px;">${brand.toString()}</td></tr>
<tr><td bgcolor="${light.panel}" class="${classes.panel} ${classes.line}" style="background-color:${light.panel};border:1px solid ${light.line};border-radius:10px;padding:24px;font-family:${mailFonts.text};color:${light.text};">
${card}
</td></tr>
<tr><td style="padding:20px 4px 0;">${footer}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
`;
  }

  /** @returns the mark and the state word; nothing in a mail that has no state. */
  private renderState({ stateWord, tone }: IMailContent, light: IMailPalette): string {
    if (stateWord === '') return '';
    return safeHtml`<div style="font-size:14px;line-height:20px;font-weight:500;"><span class="m-tone-${tone}" style="color:${light.tones[tone]};font-size:16px;line-height:14px;">&#9679;</span>&nbsp;<span class="${classes.soft}" style="color:${light.soft};">${stateWord}</span></div>`.toString();
  }

  /** @returns the heading. */
  private renderTitle({ title }: IMailContent, light: IMailPalette): string {
    return safeHtml`<h1 class="${classes.text}" style="margin:8px 0 0;font-size:22px;line-height:30px;font-weight:400;letter-spacing:-0.01em;color:${light.text};">${title}</h1>`.toString();
  }

  /** @returns the sentence before the rest. */
  private renderLead({ lead }: IMailContent, light: IMailPalette): string {
    if (lead === null) return '';
    return safeHtml`<p class="${classes.soft}" style="margin:12px 0 0;font-size:16px;line-height:26px;color:${light.soft};">${lead}</p>`.toString();
  }

  /** @returns the facts under a hairline. */
  private renderFacts(facts: readonly IMailFact[], light: IMailPalette): string {
    if (facts.length === 0) return '';
    const rows = facts.map(({ label, values }) => {
      const labelCell = safeHtml`<td valign="top" width="96" class="${classes.muted}" style="padding:10px 12px 0 0;font-size:13px;line-height:20px;color:${light.muted};">${label}</td>`;
      const lines = values.map((value) => safeHtml`${value}`.toString()).join('<br>');
      return `<tr>${labelCell.toString()}<td valign="top" class="${classes.text}" style="padding:10px 0 0;font-size:14px;line-height:20px;color:${light.text};">${lines}</td></tr>`;
    });
    return `<div class="${classes.line}" style="margin-top:16px;border-top:1px solid ${light.line};"><table ${layoutTable} width="100%">${rows.join('')}</table></div>`;
  }

  /** @returns the update the mail is about. */
  private renderNewest(update: IMailUpdate | null, light: IMailPalette): string {
    if (update === null) return '';
    return `<div style="padding-top:20px;">${this.renderUpdate(update, true, light)}</div>`;
  }

  /** @returns the updates before it, in the quieter colours of the page's timeline. */
  private renderEarlier(updates: readonly IMailUpdate[], light: IMailPalette): string {
    if (updates.length === 0) return '';
    const blocks = updates.map(
      (update) => `<div style="padding-top:16px;">${this.renderUpdate(update, false, light)}</div>`,
    );
    return `<div class="${classes.line}" style="margin-top:24px;padding-top:20px;border-top:1px solid ${light.line};"><div class="${classes.muted}" style="font-size:13px;line-height:20px;color:${light.muted};">${mailWords.updates.earlier}</div>${blocks.join('')}</div>`;
  }

  /** @returns one update: its heading, then its text. The newest has the page's full colours, and an earlier one the quieter ones of its timeline. */
  private renderUpdate(
    { heading, text }: IMailUpdate,
    isNewest: boolean,
    light: IMailPalette,
  ): string {
    const [textClass, textColour, headingClass, headingColour] = isNewest
      ? [classes.text, light.text, classes.muted, light.muted]
      : [classes.muted, light.muted, classes.soft, light.soft];
    const head =
      safeHtml`<div class="${headingClass}" style="margin:0 0 6px;font-size:14px;line-height:20px;font-weight:500;color:${headingColour};">${heading}</div>`.toString();
    const body = styleMailMarkup(this.markdown.renderText(text, 3).toString(), light);
    return `${head}<div class="${textClass}" style="font-size:16px;line-height:26px;color:${textColour};">${body}</div>`;
  }

  /** @returns the one button. A cell with a fill and a link inside it, which Outlook draws as it should. */
  private renderAction({ label, url }: IMailLink, light: IMailPalette): string {
    const { button, buttonLine, onButton } = light;
    const [lineClass, line] =
      buttonLine === undefined
        ? ['', '']
        : [` ${classes.buttonLine}`, `border:1px solid ${buttonLine};`];
    const link = safeHtml`<a href="${url}" class="${classes.onButton}" style="display:inline-block;padding:14px 22px;font-size:15px;line-height:16px;font-weight:500;color:${onButton};text-decoration:none;">${label}</a>`;
    return `<table ${layoutTable} style="margin-top:24px;"><tr><td bgcolor="${button}" class="${classes.button}${lineClass}" style="background-color:${button};${line}border-radius:6px;">${link.toString()}</td></tr></table>`;
  }

  /** @returns the sentence after the button. */
  private renderAfterAction(afterAction: string | null, light: IMailPalette): string {
    if (afterAction === null) return '';
    return safeHtml`<p class="${classes.muted}" style="margin:20px 0 0;font-size:14px;line-height:22px;color:${light.muted};">${afterAction}</p>`.toString();
  }

  /** @returns why the person gets the mail, how to change it or leave, and whose time the times are. */
  private renderFooter(
    { footerLinks, reason, timeNote }: IMailContent,
    light: IMailPalette,
  ): string {
    const lines: string[] = [];
    if (reason !== null) lines.push(this.renderFooterLine(reason, light));
    if (footerLinks.length > 0) {
      const links = footerLinks.map(({ label, url }) =>
        safeHtml`<a href="${url}" class="${classes.accent}" style="color:${light.accent};text-decoration:underline;">${label}</a>`.toString(),
      );
      lines.push(
        `<div style="margin-top:8px;font-size:13px;line-height:22px;">${links.join('&nbsp;&nbsp;&middot;&nbsp;&nbsp;')}</div>`,
      );
    }
    if (timeNote !== null) lines.push(this.renderFooterLine(timeNote, light));
    return lines.join('');
  }

  /** @returns a line of the footer, in the quiet colour. */
  private renderFooterLine(line: string, light: IMailPalette): string {
    return safeHtml`<div class="${classes.muted}" style="margin-top:8px;font-size:13px;line-height:20px;color:${light.muted};">${line}</div>`.toString();
  }
}
