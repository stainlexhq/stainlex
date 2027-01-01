import { isSafeLink } from '@stainlex/status';

import { removeHiddenHtml } from './remove-hidden-html.function.js';

/** Stands where a paragraph ends, while a text is turned. All marks here are characters that Unicode gives no meaning. */
const paragraphMark = '\uE000';

/** Stands where a line ends within a paragraph. */
const breakMark = '\uE001';

/** Stand where a text begins and ends to be bold, until all that is beside them is known. */
const strongMarks: readonly [string, string] = ['\uE002', '\uE003'];

/** The same of slanted text. */
const slantedMarks: readonly [string, string] = ['\uE004', '\uE005'];

/** Every mark of ours. */
const marks = /[\uE000-\uE005]/g;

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
const emphasisSigns: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['b', strongMarks],
  ['strong', strongMarks],
  ['i', slantedMarks],
  ['em', slantedMarks],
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
 * is text and stays as it was typed:** whatever draws the Markdown writes it as text. Only what no reader saw there is left out
 * ({@link removeHiddenHtml}). A text without any of these tags is not touched, since it may be Markdown already.
 */
export class HtmlToMarkdownService {
  /**
   * @param typed - the text as somebody typed it: HTML, Markdown, or both.
   * @returns the text in Markdown.
   */
  convert(typed: string): string {
    const text = removeHiddenHtml(typed);
    const source = text.replaceAll(marks, '');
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
    return drawSigns(toParagraphs(root.text));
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
  if (headingTag.test(tag)) return drawHeading(text, Number(tag[1]));
  // Markdown has no smaller or bigger text.
  return looseTags.has(tag) ? drawBlock(tag, text, items) : text;
}

function drawHeading(text: string, level: number): string {
  const words = toOneLine(text);
  return toBlock(words === '' ? '' : `${'#'.repeat(level)} ${words}`);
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

/** @returns a text between marks, the white space at its ends outside of them; several paragraphs cannot stand out together. */
function drawEmphasis(text: string, [begin, finish]: readonly [string, string]): string {
  const isEdge = (character = ''): boolean =>
    character === breakMark || (character !== '' && character.trim() === '');
  let [start, end] = [0, text.length];
  while (isEdge(text[start])) start += 1;
  while (end > start && isEdge(text[end - 1])) end -= 1;
  // What stands out in the same way already does not stand out twice.
  const words = text.slice(start, end).replaceAll(begin, '').replaceAll(finish, '');
  if (words === '' || words.includes(paragraphMark)) return text;
  return `${text.slice(0, start)}${begin}${words}${finish}${text.slice(end)}`;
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

/** The sign of each mark, whether it begins, and a text that stands out. */
interface IEmphasis {
  sign: string;
  /** Where its first mark is. */
  start: number;
  /** The character that is not a mark before it; empty at the beginning. */
  before: string;
  /** The first one in it; empty while there is none. */
  first: string;
}

const signs: ReadonlyMap<string, string> = new Map([
  [strongMarks[0], '**'],
  [slantedMarks[0], '*'],
]);

/**
 * Puts the signs of Markdown where the marks are.
 *
 * @remarks
 * In Markdown a sign counts only when the text at its inner side touches it, and a punctuation mark there has no letter at the outer
 * side (https://spec.commonmark.org/0.31.2/#left-flanking-delimiter-run, retrieved 2026-12-31): readers would see the stars of
 * `**Note:**We`. So such a mark goes out of the bold text, and where that does not do, the text does not stand out.
 */
function drawSigns(text: string): string {
  const characters = Array.from(
    text
      // Two bold texts that touch are one.
      .replaceAll(/\uE003\uE002|\uE005\uE004/g, '')
      .replaceAll(/([.,:;!?…]{1,3})([\uE003\uE005]+)(?=[\uE002-\uE005]*[\p{L}\p{N}])/gu, '$2$1'),
  );
  const drawn = [...characters];
  const open: IEmphasis[] = [];
  let last = '';
  characters.forEach((character, place) => {
    if (!isSignMark(character)) {
      for (const one of open.filter(({ first }) => first === '')) one.first = character;
      last = character;
      return;
    }
    drawn[place] = '';
    const sign = signs.get(character);
    if (sign !== undefined) {
      open.push({ sign, start: place, before: last, first: '' });
      return;
    }
    const emphasis = open.pop();
    const after = characters.slice(place, place + maximumDepth * 2).find((one) => !isSignMark(one));
    if (emphasis === undefined || !isDrawable(emphasis, last, after ?? '')) return;
    drawn[emphasis.start] = emphasis.sign;
    drawn[place] = emphasis.sign;
  });
  return drawn.join('');
}

function isSignMark(character: string): boolean {
  return character >= '\uE002' && character <= '\uE005';
}

/** @returns whether Markdown takes both signs of a text for what they are. */
function isDrawable({ before, first }: IEmphasis, last: string, after: string): boolean {
  return first !== '' && isTouching(before, first) && isTouching(after, last);
}

/** @returns whether a sign between two characters belongs to the inner one. */
function isTouching(outer: string, inner: string): boolean {
  const isLoose = /^$|[\s\p{P}\p{S}]/u.test(outer);
  return !/\s/.test(inner) && (isLoose || !/[\p{P}\p{S}]/u.test(inner));
}

function drawCode(text: string): string {
  const words = characterNames.reduce(
    (code, [name, character]) => code.replaceAll(name, character),
    toOneLine(text.replaceAll(/[\uE002-\uE005]/g, '')),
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
