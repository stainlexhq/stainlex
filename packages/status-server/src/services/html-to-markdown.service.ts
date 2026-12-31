import { isSafeLink } from '@stainlex/status';

/** Stands where a paragraph ends, while a text is turned. Both are characters that Unicode gives no meaning. */
const paragraphMark = '\uE000';

/** Stands where a line ends within a paragraph. */
const breakMark = '\uE001';

/** An element that is open. */
interface IOpenElement {
  tag: string;
  /** The tag as it was typed. */
  opening: string;
  /** What is in it so far, in Markdown. */
  text: string;
  /** The items of a list. */
  items: string[];
}

/**
 * Code of Markdown, in which a tag is an example, or a tag. Neither part looks beyond the next tag or backtick, so a hostile text
 * costs no more than its length.
 */
const pieces = /```[^]*?```|`[^`\n]+`|<\/?([a-z][a-z0-9]*)([\s/][^<>]*)?>/gi;

/** The signs around a text that stands out. */
const emphasisSigns: ReadonlyMap<string, string> = new Map([
  ['b', '**'],
  ['strong', '**'],
  ['i', '*'],
  ['em', '*'],
]);

/** The elements that end by themselves where the next one of their kind begins, or the text does. */
const looseTags: ReadonlySet<string> = new Set(['p', 'li', 'ul', 'ol']);

const codeTags: ReadonlySet<string> = new Set(['tt', 'code']);

const listTags: ReadonlySet<string> = new Set(['ul', 'ol']);

/** The elements with something in them. */
const pairedTags: ReadonlySet<string> = new Set([
  ...[...looseTags, ...emphasisSigns.keys(), ...codeTags, 'a', 'big', 'small'],
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
]);

const headingTag = /^h\d$/;

/** The elements that are only a tag. */
const singleTags: ReadonlySet<string> = new Set(['br', 'hr', 'img']);

const knownTags: ReadonlySet<string> = new Set([...pairedTags, ...singleTags]);

/** How many elements may be open in each other. More are nobody's text. */
const maximumDepth = 30;

/** The characters that would end an address in Markdown. */
const unsafeInAddress = /[<>\s\\]/g;

/** The characters that code in Markdown takes as they are, and HTML does not. */
const characterNames: ReadonlyArray<readonly [string, string]> = [
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&amp;', '&'],
];

/**
 * Turns the few HTML tags that Statuspage takes in a message into Markdown (F50, design part 3 §13).
 *
 * @remarks
 * Statuspage's list of them is in raw 15 §3.1; paragraphs, lists and `code` are added, since people type them too. **Everything else
 * is text and stays as it was typed,** a `<script>` too: whatever draws the Markdown writes it as text. A text without any of
 * these tags is not touched, since it may be Markdown already.
 */
export class HtmlToMarkdownService {
  /**
   * @param text - the text as somebody typed it: HTML, Markdown, or both.
   * @returns the text in Markdown.
   */
  convert(text: string): string {
    const source = text.replaceAll(paragraphMark, '').replaceAll(breakMark, '');
    const root = createElement('', '');
    const open = [root];
    let end = 0;
    for (const { 0: piece, 1: name = '', index } of source.matchAll(pieces)) {
      const tag = name.toLowerCase();
      if (!knownTags.has(tag)) continue;
      addText(open, source.slice(end, index));
      applyTag(open, tag, piece);
      end = index + piece.length;
    }
    if (end === 0) return text;
    addText(open, source.slice(end));
    while (open.length > 1) endElement(open, false);
    return toParagraphs(root.text);
  }
}

function createElement(tag: string, opening: string): IOpenElement {
  return { tag, opening, text: '', items: [] };
}

/** Does what a tag says. */
function applyTag(open: IOpenElement[], tag: string, piece: string): void {
  if (singleTags.has(tag)) addText(open, drawSingleTag(tag, piece));
  else if (piece.startsWith('</')) closeElement(open, tag, piece);
  else openElement(open, tag, piece);
}

/** Puts a text behind what is in the innermost element. */
function addText(open: readonly IOpenElement[], text: string): void {
  const innermost = open.at(-1);
  if (innermost !== undefined) innermost.text += text;
}

/** Opens an element. One that is nested too deeply is text. */
function openElement(open: IOpenElement[], tag: string, opening: string): void {
  if (looseTags.has(tag) && !listTags.has(tag) && open.at(-1)?.tag === tag) {
    endElement(open, true);
  }
  if (open.length > maximumDepth) addText(open, opening);
  else open.push(createElement(tag, opening));
}

/** Closes an element, and those that were left open in it. An end without a beginning is text. */
function closeElement(open: IOpenElement[], tag: string, closing: string): void {
  if (!open.some((element) => element.tag === tag)) {
    addText(open, tag === 'p' ? paragraphMark : closing);
    return;
  }
  while (open.at(-1)?.tag !== tag) endElement(open, false);
  endElement(open, true);
}

/** Ends the innermost element. One without its end stays as it was typed, unless it needs none. */
function endElement(open: IOpenElement[], isClosed: boolean): void {
  const element = open.pop();
  const parent = open.at(-1);
  if (element === undefined || parent === undefined) return;
  if (!isClosed && !looseTags.has(element.tag)) parent.text += element.opening + element.text;
  else if (element.tag === 'li' && listTags.has(parent.tag)) {
    parent.items.push(toParagraphs(element.text));
  } else parent.text += drawElement(element);
}

/** @returns an element in Markdown. */
function drawElement({ items, opening, tag, text }: IOpenElement): string {
  const sign = emphasisSigns.get(tag);
  if (sign !== undefined) return drawEmphasis(text, sign);
  if (tag === 'a') return drawLink(text, opening);
  if (codeTags.has(tag)) return drawCode(text);
  if (headingTag.test(tag)) return toBlock(`${'#'.repeat(Number(tag[1]))} ${toOneLine(text)}`);
  // Markdown has no smaller or bigger text.
  return looseTags.has(tag) ? drawBlock(tag, text, items) : text;
}

/** @returns a paragraph, a list, or an item that stands in none. */
function drawBlock(tag: string, text: string, items: readonly string[]): string {
  if (tag === 'li') return toBlock(drawList([toParagraphs(text)], false));
  return toBlock(text) + toBlock(drawList(items, tag === 'ol'));
}

/** @returns a line break, a line, or an image, which the page never loads, as a link to it. */
function drawSingleTag(tag: string, piece: string): string {
  if (tag === 'br') return breakMark;
  if (tag === 'hr') return toBlock('---');
  const address = readAttribute(piece, 'src');
  if (!isUsable(address)) return piece;
  return toLink(toOneLine(readAttribute(piece, 'alt')), address);
}

/** @returns a text between signs, the white space at its ends outside of them; several paragraphs cannot stand out together. */
function drawEmphasis(text: string, sign: string): string {
  const isEdge = (character = ''): boolean =>
    character === breakMark || (character !== '' && character.trim() === '');
  let [start, end] = [0, text.length];
  while (isEdge(text[start])) start += 1;
  while (end > start && isEdge(text[end - 1])) end -= 1;
  const words = text.slice(start, end);
  if (words === '' || words.includes(paragraphMark)) return text;
  return `${text.slice(0, start)}${sign}${words}${sign}${text.slice(end)}`;
}

/** @returns a link; the text as it was typed when a reader could not open the address. */
function drawLink(text: string, opening: string): string {
  const address = readAttribute(opening, 'href');
  if (!isUsable(address)) return `${opening}${text}</a>`;
  const words = toOneLine(text);
  // An image has become a link, and there is none within another.
  if (words.includes('](<')) return `${words} ${toLink(address, address)}`;
  return toLink(words, address);
}

/** @returns a link; one without words has its address for them. */
function toLink(words: string, address: string): string {
  const quotedWords = (words === '' ? address : words).replaceAll(/\\?[[\]]/g, (sign) =>
    sign.length > 1 ? sign : `\\${sign}`,
  );
  return `[${quotedWords}](<${address.replaceAll(unsafeInAddress, encodeURIComponent)}>)`;
}

/** @returns whether a reader can open an address, as whatever draws the Markdown asks too. */
function isUsable(address: string): boolean {
  return isSafeLink(address.replaceAll('&amp;', '&'));
}

/** @returns the value of an attribute as it was typed; empty without it. */
function readAttribute(piece: string, name: 'href' | 'src' | 'alt'): string {
  const values = /[\s"'/](href|src|alt)=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
  const match = [...piece.matchAll(values)].find(([, found]) => found?.toLowerCase() === name);
  return (match?.[2] ?? match?.[3] ?? match?.[4] ?? '').trim();
}

function drawCode(text: string): string {
  const words = characterNames.reduce(
    (code, [name, character]) => code.replaceAll(name, character),
    toOneLine(text),
  );
  return words === '' || words.includes('`') ? text : `\`${words}\``;
}

/** @returns the items under each other, the later lines of each below its first. */
function drawList(items: readonly string[], isNumbered: boolean): string {
  return items
    .filter((item) => item !== '')
    .map((item, place) => {
      const sign = isNumbered ? `${String(place + 1)}. ` : '- ';
      return sign + item.replaceAll(/\n(?=[^\n])/g, `\n${' '.repeat(sign.length)}`);
    })
    .join('\n');
}

/** @returns a text as a paragraph of its own. */
function toBlock(text: string): string {
  return `${paragraphMark}${text}${paragraphMark}`;
}

/** @returns a text without its ends of lines and paragraphs. */
function toOneLine(text: string): string {
  return text
    .split(/[\s\uE000\uE001]+/)
    .filter(Boolean)
    .join(' ');
}

/** @returns the text with an empty line between its paragraphs. White space around them goes: four spaces would make them code. */
function toParagraphs(text: string): string {
  return text
    .split(paragraphMark)
    .flatMap((part) => joinLines(part.split(breakMark)))
    .filter((paragraph) => paragraph !== '')
    .join('\n\n');
}

/** @returns the paragraphs that lines make: two breaks after each other end one. */
function joinLines([first = '', ...others]: readonly string[]): string[] {
  const paragraphs = [first.trim()];
  for (const line of others.map((other) => other.trim())) {
    const last = paragraphs.at(-1) ?? '';
    if (line === '' || last === '') paragraphs.push(line);
    else paragraphs[paragraphs.length - 1] = `${last}  \n${line}`;
  }
  return paragraphs;
}
