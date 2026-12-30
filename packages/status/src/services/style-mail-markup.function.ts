import { mailFonts } from '../constants/mail-fonts.constant.js';
import { mailColourClasses as classes } from '../constants/mail-palettes.constant.js';
import type { IMailPalette } from '../interfaces/i-mail-palette.js';

/** How one tag of drawn Markdown looks in a mail: its colour class and its style. */
interface IMarkupTagStyle {
  /** The tag to write instead; the tag itself when it is not given. */
  tag?: string;
  /** The class of the colour that a dark reader's program swaps; none when the tag takes the colour of what holds it. */
  className?: string;
  /** What it looks like, inline. */
  style: string;
}

/** The heading of a text is a bold line, because a mail has no outline to keep in order. */
const headingStyle: IMarkupTagStyle = { tag: 'p', style: 'margin:0 0 8px;font-weight:600;' };

/** @returns how each tag looks in the colours of a mail. */
function createTagStyles(light: IMailPalette): Readonly<Record<string, IMarkupTagStyle>> {
  return {
    a: { className: classes.accent, style: `color:${light.accent};text-decoration:underline;` },
    p: { style: 'margin:0 0 12px;' },
    ul: { style: 'margin:0 0 12px;padding:0 0 0 22px;' },
    ol: { style: 'margin:0 0 12px;padding:0 0 0 22px;' },
    li: { style: 'margin:0 0 4px;' },
    strong: { style: 'font-weight:600;' },
    del: { style: 'text-decoration:line-through;' },
    code: {
      className: classes.inset,
      style: `background-color:${light.inset};font-family:${mailFonts.mono};font-size:0.875em;padding:1px 4px;border-radius:3px;`,
    },
    pre: {
      className: classes.inset,
      style: `background-color:${light.inset};font-family:${mailFonts.mono};font-size:13px;line-height:1.5;margin:0 0 12px;padding:12px;border-radius:6px;white-space:pre-wrap;word-break:break-word;`,
    },
    blockquote: {
      className: classes.lineStrong,
      style: `margin:0 0 12px;padding:0 0 0 12px;border-left:3px solid ${light.lineStrong};`,
    },
    table: { style: 'margin:0 0 12px;border-collapse:collapse;font-size:14px;' },
    th: {
      className: classes.line,
      style: `padding:6px 10px;border-bottom:1px solid ${light.line};font-weight:600;text-align:left;`,
    },
    td: {
      className: classes.line,
      style: `padding:6px 10px;border-bottom:1px solid ${light.line};`,
    },
    hr: {
      className: classes.line,
      style: `margin:12px 0;border:0;border-top:1px solid ${light.line};`,
    },
    h3: headingStyle,
    h4: headingStyle,
    h5: headingStyle,
    h6: headingStyle,
  };
}

/** A tag that opens, with the attributes `micromark` gave it. Everything between `<` and `>` is its own: text of the team is escaped. */
const openingTag =
  /<(p|ul|ol|li|a|strong|del|code|pre|blockquote|table|th|td|hr|h[3-6])((?:\s[^>]*)?)>/g;

/** A heading that closes. */
const closingHeading = /<\/h[3-6]>/g;

/**
 * Gives the Markdown that `IncidentMarkdownService` drew the style a mail needs (F50, task 1792): a mail program takes no
 * stylesheet it can trust, so every tag carries its own.
 *
 * @param markup - the drawn Markdown, which has only tags that `micromark` wrote.
 * @param palette - the light colours of the mail.
 * @returns the markup, with a style on each tag. The text takes the colour of what holds it.
 */
export function styleMailMarkup(markup: string, palette: IMailPalette): string {
  const tagStyles = createTagStyles(palette);
  return markup
    .replaceAll(closingHeading, '</p>')
    .replaceAll(openingTag, (_, name: string, attributes: string) => {
      const { className, style, tag = name } = tagStyles[name] ?? { style: '' };
      const classAttribute = className === undefined ? '' : ` class="${className}"`;
      return `<${tag}${attributes}${classAttribute} style="${style}">`;
    });
}
