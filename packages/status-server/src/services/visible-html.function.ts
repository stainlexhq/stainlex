import { isSafeLink } from '@stainlex/status';

import { elementsWithoutEnd } from '../constants/elements-without-end.constant.js';
import { decodeCharacters } from './decode-characters.function.js';
import { removeHiddenHtml } from './remove-hidden-html.function.js';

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

/** Names of classes that hide something in the usual style sheets, and in the one of Instatus's page. */
const hidingClasses: ReadonlySet<string> = new Set([
  ...['hidden', 'invisible', 'd-none', 'sr-only', 'visually-hidden'],
]);

/** Stands for a backtick, which is code to Markdown and a mere sign to HTML, while the hidden parts are taken out. */
const backtickMark = '\uE00F';

/** The longest tag that `removeHiddenHtml` looks at. */
const longestTag = 2_000;

/** @returns the attributes of a tag, each with its characters as a reader of the page has them. The first of a name counts. */
function readAttributes(text: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const [, name = '', double, single, bare] of text.matchAll(attributes)) {
    const key = name.toLowerCase();
    if (!found.has(key)) found.set(key, decodeCharacters(double ?? single ?? bare ?? ''));
  }
  return found;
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

  /** How many elements of a name are open, so that an end without a beginning costs no look at all that is open. */
  private readonly openCounts = new Map<string, number>();

  /** @returns what stands for the beginning of an element. */
  begin(name: string, values: ReadonlyMap<string, string>): string {
    if (name === 'a') return this.beginLink(toAddress(values.get('href')));
    if (name === 'img') return drawPicture(toAddress(values.get('src')));
    const single = singleTags.get(name);
    if (single !== undefined) return single;
    const written = blockTags.has(name) ? 'p' : name;
    if (!plainTags.has(written)) return '';
    this.push({ name, isWritten: true });
    return `<${written}>`;
  }

  /** @returns the ends of an element and of those that are open in it; nothing for one that is not open. */
  end(name: string): string {
    if ((this.openCounts.get(name) ?? 0) === 0) return '';
    return this.endFrom(this.open.findLastIndex((one) => one.name === name));
  }

  /** @returns the ends of all that is open. */
  endAll(): string {
    return this.endFrom(0);
  }

  private beginLink(address: string | null): string {
    this.push({ name: 'a', isWritten: address !== null });
    return address === null ? '' : `<a href="${address}">`;
  }

  private push(tag: IOpenTag): void {
    this.open.push(tag);
    this.openCounts.set(tag.name, (this.openCounts.get(tag.name) ?? 0) + 1);
  }

  private endFrom(place: number): string {
    const ended = this.open.splice(place);
    for (const { name } of ended) {
      this.openCounts.set(name, (this.openCounts.get(name) ?? 0) - 1);
    }
    return ended
      .toReversed()
      .filter(({ isWritten }) => isWritten)
      .map(({ name }) => `</${blockTags.has(name) ? 'p' : name}>`)
      .join('');
  }
}

/**
 * @returns whether nobody has looked at a tag: `removeHiddenHtml` takes none that is very long or has another `<` in it. It may be hidden,
 *   with all that is in it.
 */
function isUnknown(piece: string, attributesText: string): boolean {
  const unquoted = attributesText.replaceAll(/"[^"]*"|'[^']*'/g, '');
  return piece.length > longestTag || unquoted.includes('<');
}

/** @returns where a frame ends; the end of the text for one without an end. */
function findFrameEnd(html: string, from: number): number {
  const ends = /<\/iframe(?=[\s/>])[^>]*(?:>|$)/gi;
  ends.lastIndex = from;
  return ends.exec(html) === null ? html.length : ends.lastIndex;
}

/** @returns what is kept of a comment or a tag, and where the text goes on. */
function readToken(html: string, token: RegExpExecArray, writer: VisibleTagWriter): IReadToken {
  const [piece, slash, written = '', rest = ''] = token;
  const endsAt = token.index + piece.length;
  const name = written.toLowerCase();
  // A comment has no name.
  if (name === '') return { markup: '', endsAt };
  if (slash === '/') return { markup: writer.end(name), endsAt };
  // What is in a frame is seen only by a browser that knows none.
  if (name === 'iframe') return { markup: '', endsAt: findFrameEnd(html, endsAt) };
  // In an element without an end nothing can be hidden: every page of Instatus has such a long one in its head (raw 23 §4).
  if (!elementsWithoutEnd.has(name) && isUnknown(piece, rest)) {
    return { markup: '', endsAt: html.length };
  }
  return { markup: writer.begin(name, readAttributes(rest)), endsAt };
}

/**
 * Keeps of some HTML only what a reader sees, or can open (F50, task 1908).
 *
 * @remarks
 * **Here everything that is not known markup is text that readers see,** a comment and an attribute too, while a browser shows
 * neither. So nothing of a text from another service is staged that has not gone through this. It writes the few known tags anew, with
 * no attribute but the address of a link or a picture; what is hidden `removeHiddenHtml` takes out before. What it does not understand it leaves out: rather a word too few than one that was
 * hidden. A style sheet of the page is not known here, but for the usual names of classes.
 *
 * @param html - a text, or a whole page.
 * @returns the HTML, for `HtmlToMarkdownService`.
 */
export function keepVisibleHtml(html: string): string {
  const marked = html.replaceAll('`', backtickMark);
  return writeKnownTags(removeHiddenHtml(marked, hidingClasses)).replaceAll(backtickMark, '`');
}

/** @returns the HTML with its known tags written anew, and without the others. */
function writeKnownTags(html: string): string {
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
