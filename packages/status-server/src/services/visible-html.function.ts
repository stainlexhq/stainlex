import { isSafeLink } from '@stainlex/status';

import { decodeCharacters } from './decode-characters.function.js';

/** An element that is written again, and is still open. */
interface IOpenTag {
  name: string;
  /** Whether it was written: a link that nobody can open is only its words. */
  isWritten: boolean;
}

/** What is kept of a piece of markup. */
interface IReadToken {
  markup: string;
  /** Where the text goes on. */
  endsAt: number;
}

/** A comment as a browser ends it, a tag with its attributes, between whose quotes there may be a `>`, and any other `<!…>`. */
const tokens =
  /<!--(?:-?>|[^]*?(?:--!?>|$))|<(\/?)([a-z][^\s/>]*)((?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*)(?:>|$)|<[!?/][^>]*(?:>|$)/gi;

/** One attribute: its name, and its value with either quotes or none. */
const attributes = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** Elements in which nothing is markup. No reader sees what is in them, but for a field, which is no part of a text. */
const rawTags: ReadonlySet<string> = new Set([
  ...['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'noembed', 'noframes', 'xmp'],
]);

/** Other elements whose content no reader sees, or sees only when their picture fails. */
const unseenTags: ReadonlySet<string> = new Set([
  ...['head', 'template', 'datalist', 'dialog', 'object', 'audio', 'video', 'canvas', 'svg'],
]);

/** Elements without an end. */
const voidTags: ReadonlySet<string> = new Set([
  ...['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param'],
  ...['source', 'track', 'wbr'],
]);

/** The elements that `HtmlToMarkdownService` knows and that need no attribute. */
const plainTags: ReadonlySet<string> = new Set([
  ...['p', 'li', 'ul', 'ol', 'b', 'strong', 'i', 'em', 'tt', 'code', 'big', 'small'],
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
]);

/** Elements that stand on lines of their own, and are paragraphs here. */
const blockTags: ReadonlySet<string> = new Set([
  ...['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dd', 'dl', 'dt', 'figure'],
  ...['figcaption', 'footer', 'form', 'fieldset', 'header', 'main', 'nav', 'pre', 'section'],
  ...['summary', 'table', 'tr'],
]);

/** What stands for an element without an end, and between two cells. */
const singleTags: ReadonlyMap<string, string> = new Map([
  ['br', '<br>'],
  ['hr', '<hr>'],
  ['td', ' '],
  ['th', ' '],
]);

/** Names of classes that hide something in the usual style sheets. */
const hidingClasses: ReadonlySet<string> = new Set([
  ...['hidden', 'invisible', 'd-none', 'sr-only', 'visually-hidden'],
]);

/** What a style can say so that nobody sees something. One that is written in codes is taken for such a style. */
const hidingStyle =
  /\\|display:none|visibility:(?:hidden|collapse)|content-visibility:hidden|opacity:(?:0?\.0+|0(?:\.0*)?%?)(?:;|!|$)|(?:font-size|width|height|max-width|max-height|zoom):0(?:\.0*)?[a-z%]*(?:;|!|$)|clip(?:-path)?:|transform:[^;]*(?:scale|translate)|text-indent:-|(?:left|top|right|bottom|margin[a-z-]*):-\d{3}|color:(?:transparent|rgba\([^)]*,0(?:\.0*)?\))/i;

/** @returns the attributes of a tag, each with its characters as a reader of the page has them. The first of a name counts. */
function readAttributes(text: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const [, name = '', double, single, bare] of text.matchAll(attributes)) {
    const key = name.toLowerCase();
    if (!found.has(key)) found.set(key, decodeCharacters(double ?? single ?? bare ?? ''));
  }
  return found;
}

/** @returns whether nobody sees an element, by what it says itself. */
function isHidden(values: ReadonlyMap<string, string>): boolean {
  const classes = (values.get('class') ?? '').toLowerCase().split(/\s+/);
  const style = (values.get('style') ?? '').replaceAll(/\/\*[^]*?(?:\*\/|$)|\s+/g, '');
  return (
    values.has('hidden') || classes.some((one) => hidingClasses.has(one)) || hidingStyle.test(style)
  );
}

/** @returns whether a script is within a comment at its end: then it may hold the end of another one. */
function isInComment(content: string): boolean {
  return content.lastIndexOf('<!--') > content.lastIndexOf('-->');
}

/** @returns where an element ends in which nothing is markup. */
function findRawEnd(html: string, name: string, from: number): number {
  const ends = new RegExp(`</${name}(?=[\\s/>])[^>]*(?:>|$)`, 'gi');
  ends.lastIndex = from;
  let end = ends.exec(html);
  while (end !== null && name === 'script' && isInComment(html.slice(from, end.index))) {
    end = ends.exec(html);
  }
  return end === null ? html.length : end.index + end[0].length;
}

/** @returns by how much a tag changes how deep one is in elements of a name. */
function toStep([, slash, tag = '']: RegExpExecArray, name: string): number {
  if (tag.toLowerCase() !== name) return 0;
  return slash === '/' ? -1 : 1;
}

/** @returns where an element ends that nobody sees. Only an end of its own name ends it; without one, nothing after it is kept. */
function findUnseenEnd(html: string, name: string, from: number): number {
  const inner = new RegExp(tokens.source, tokens.flags);
  inner.lastIndex = from;
  let depth = 1;
  for (let token = inner.exec(html); token !== null; token = inner.exec(html)) {
    depth += toStep(token, name);
    if (depth === 0) return inner.lastIndex;
    const tag = (token[2] ?? '').toLowerCase();
    const isRaw = token[1] === '' && rawTags.has(tag);
    if (isRaw) inner.lastIndex = findRawEnd(html, tag, inner.lastIndex);
  }
  return html.length;
}

/** @returns an address as an attribute; `null` when nobody can open it. */
function toAddress(address: string | undefined): string | null {
  const trimmed = (address ?? '').trim();
  if (!isSafeLink(trimmed)) return null;
  return trimmed.replaceAll('&', '&amp;').replaceAll('"', '%22').replaceAll('<', '%3C');
}

/** @returns a picture; nothing for one that nobody can open. Its words are seen only when it fails, so they are left out. */
function drawPicture(address: string | null): string {
  return address === null ? '' : `<img src="${address}">`;
}

/** Writes the tags that readers see something of, each closed in its turn. */
class VisibleTagWriter {
  private readonly open: IOpenTag[] = [];

  /** @returns what stands for the beginning of an element. */
  begin(name: string, values: ReadonlyMap<string, string>): string {
    if (name === 'a') return this.beginLink(toAddress(values.get('href')));
    if (name === 'img') return drawPicture(toAddress(values.get('src')));
    const single = singleTags.get(name);
    if (single !== undefined) return single;
    const written = blockTags.has(name) ? 'p' : name;
    if (!plainTags.has(written)) return '';
    this.open.push({ name, isWritten: true });
    return `<${written}>`;
  }

  /** @returns the ends of an element and of those that are open in it; nothing for one that is not open. */
  end(name: string): string {
    const place = this.open.findLastIndex((one) => one.name === name);
    return place === -1 ? '' : this.endFrom(place);
  }

  /** @returns the ends of all that is open. */
  endAll(): string {
    return this.endFrom(0);
  }

  private beginLink(address: string | null): string {
    this.open.push({ name: 'a', isWritten: address !== null });
    return address === null ? '' : `<a href="${address}">`;
  }

  private endFrom(place: number): string {
    return this.open
      .splice(place)
      .toReversed()
      .filter(({ isWritten }) => isWritten)
      .map(({ name }) => `</${blockTags.has(name) ? 'p' : name}>`)
      .join('');
  }
}

/** @returns where the content of an element ends that is not to be kept; `null` for one that readers see. */
function findSkippedEnd(
  html: string,
  name: string,
  values: ReadonlyMap<string, string>,
  from: number,
): number | null {
  if (rawTags.has(name)) return findRawEnd(html, name, from);
  if (!unseenTags.has(name) && !isHidden(values)) return null;
  return voidTags.has(name) ? from : findUnseenEnd(html, name, from);
}

/** @returns what is kept of a comment or a tag, and where the text goes on. */
function readToken(html: string, token: RegExpExecArray, writer: VisibleTagWriter): IReadToken {
  const [piece, slash, written = '', rest = ''] = token;
  const endsAt = token.index + piece.length;
  const name = written.toLowerCase();
  // A comment has no name.
  if (name === '') return { markup: '', endsAt };
  if (slash === '/') return { markup: writer.end(name), endsAt };
  const values = readAttributes(rest);
  const skippedEnd = findSkippedEnd(html, name, values, endsAt);
  return skippedEnd === null
    ? { markup: writer.begin(name, values), endsAt }
    : { markup: '', endsAt: skippedEnd };
}

/**
 * Keeps of some HTML only what a reader sees, or can open (F50, task 1908).
 *
 * @remarks
 * **Here everything that is not known markup is text that readers see,** a comment and an attribute too, while a browser shows
 * neither. So nothing of a text from another service is staged that has not gone through this. It writes the few known tags anew, with
 * no attribute but the address of a link or a picture. What it does not understand it leaves out: rather a word too few than one that was
 * hidden. A style sheet of the page is not known here, but for the usual names of classes.
 *
 * @param html - a text, or a whole page.
 * @returns the HTML, for `HtmlToMarkdownService`.
 */
export function keepVisibleHtml(html: string): string {
  const scan = new RegExp(tokens.source, tokens.flags);
  const writer = new VisibleTagWriter();
  let kept = '';
  let end = 0;
  for (let token = scan.exec(html); token !== null; token = scan.exec(html)) {
    const { markup, endsAt } = readToken(html, token, writer);
    kept += html.slice(end, token.index) + markup;
    end = endsAt;
    scan.lastIndex = endsAt;
  }
  return kept + html.slice(end) + writer.endAll();
}

/** Every tag that {@link keepVisibleHtml} writes. */
const writtenTags = /<\/?[a-z][^<>]*>/g;

/** The two attributes that it writes. */
const writtenAddresses = /<(?:a href|img src)="([^"]*)">/g;

/**
 * Reads what a reader sees of some HTML, without its markup, to compare it with other HTML.
 *
 * @param html - a page, or a part of one.
 * @returns the words, with one space between them.
 */
export function readVisibleText(html: string): string {
  return decodeCharacters(keepVisibleHtml(html).replaceAll(writtenTags, ' '))
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/**
 * Says whether some words are in a text, as whole words.
 *
 * @param text - the text, as {@link readVisibleText} gives it.
 * @param words - the words, in the same way.
 * @returns whether they are.
 */
export function hasWords(text: string, words: string): boolean {
  return ` ${text} `.includes(` ${words} `);
}

/**
 * Lists the addresses that a reader can open from some HTML, and those of its pictures.
 *
 * @param html - a page, or a part of one.
 * @returns the addresses.
 */
export function listVisibleAddresses(html: string): ReadonlySet<string> {
  const found = keepVisibleHtml(html).matchAll(writtenAddresses);
  return new Set(Array.from(found, ([, address = '']) => decodeCharacters(address)));
}
