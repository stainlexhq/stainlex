import { elementsWithoutEnd } from '../constants/elements-without-end.constant.js';
import { decodeCharacters } from './decode-characters.function.js';
import { isHidingStyle } from './hiding-style.function.js';

/** A tag that begins an element, or ends one. */
interface ITag {
  /** In lower case. */
  name: string;
  isClosing: boolean;
  /** What stands between its name and its end. */
  attributes: string;
  /** Where the text goes on behind it. */
  end: number;
}

/** The longest tag that is taken for one, so that a hostile text of tags without an end costs no more than its length. */
const longestTag = 2_000;

/** The elements that no browser shows, and in which nothing but their own end is a tag. */
const rawTags: ReadonlySet<string> = new Set([
  ...['script', 'style', 'title', 'noscript', 'noembed', 'noframes'],
]);

/** Other elements that no browser shows, or only when what they stand for fails. */
const unseenTags: ReadonlySet<string> = new Set([
  ...['template', 'datalist', 'object', 'audio', 'video', 'canvas', 'svg', 'meter', 'progress'],
  ...['rp', 'area', 'base', 'link', 'meta', 'param', 'source', 'track'],
]);

/** The names of classes that hide something, when nobody knows any. */
const noClasses: ReadonlySet<string> = new Set();

/**
 * What the standard calls a bogus comment: `<?` and `<!`, and `</` before anything but a letter. At the end of the text `</` is text
 * (https://html.spec.whatwg.org/multipage/parsing.html#end-tag-open-state, retrieved 2027-01-01).
 */
const bogusCommentStart = /<(?:[!?]|\/[^a-z])/iy;

/** The attributes of a tag: a name, and a value in quotes of either kind or in none. */
const attributeParts = /([^\s"'=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;

/**
 * Takes out of a text what no reader sees where it is shown as HTML (F50, task 1907): comments, elements that no browser shows, and
 * those with `hidden`, `popover` or a style that hides them ({@link isHidingStyle}). A team writes notes to itself there.
 *
 * @remarks
 * What is hidden and has no end goes to the end of the text, as in a browser: too little is better than a note in public. In code
 * of Markdown a tag is an example, and stays. It reads the text once, from its beginning to its end.
 *
 * @param text - the text as somebody typed it: HTML, Markdown, or both.
 * @param hidingClasses - the names of classes that hide something where the text is shown, in lower case; none when nobody knows them.
 * @returns the text without it; the same one when nothing is hidden.
 */
export function removeHiddenHtml(
  text: string,
  hidingClasses: ReadonlySet<string> = noClasses,
): string {
  const signs = /[<`]/g;
  let [visible, keptFrom] = ['', 0];
  for (let sign = signs.exec(text); sign !== null; sign = signs.exec(text)) {
    const { 0: character, index } = sign;
    if (character === '`') {
      signs.lastIndex = findCodeEnd(text, index);
      continue;
    }
    const end = findHiddenEnd(text, index, hidingClasses);
    if (end === null) continue;
    visible += text.slice(keptFrom, index);
    keptFrom = end;
    signs.lastIndex = end;
  }
  return visible + text.slice(keptFrom);
}

/** @returns where the code ends that begins at a backtick; behind the backtick when none does. */
function findCodeEnd(text: string, start: number): number {
  if (text.startsWith('```', start)) {
    const fenceEnd = text.indexOf('```', start + 3);
    if (fenceEnd !== -1) return fenceEnd + 3;
  }
  const ends = /[`\n]/g;
  ends.lastIndex = start + 1;
  const end = ends.exec(text);
  const isCode = end?.[0] === '`' && end.index > start + 1;
  return isCode ? end.index + 1 : start + 1;
}

/** @returns where the text is seen again, when something hidden begins at a place; `null` when nothing does. */
function findHiddenEnd(
  text: string,
  start: number,
  hidingClasses: ReadonlySet<string>,
): number | null {
  const commentEnd = findCommentEnd(text, start);
  if (commentEnd !== null) return commentEnd;
  const tag = readTag(text, start);
  if (tag === null || tag.isClosing) return null;
  if (rawTags.has(tag.name)) return findRawEnd(text, tag);
  if (!isHidden(tag, hidingClasses)) return null;
  return elementsWithoutEnd.has(tag.name) || isClosedByItself(tag)
    ? tag.end
    : findElementEnd(text, tag);
}

/**
 * `<!-->` is a whole comment, and `--!>` ends one too. A bogus one ends at the next `>`, in quotes or not.
 *
 * @returns where the comment ends that begins at a place; `null` when none does.
 */
function findCommentEnd(text: string, start: number): number | null {
  bogusCommentStart.lastIndex = start;
  if (!bogusCommentStart.test(text)) return null;
  const ends = text.startsWith('<!--', start) ? /--!?>/g : />/g;
  ends.lastIndex = start + 2;
  return ends.exec(text) === null ? text.length : ends.lastIndex;
}

/** @returns whether a script goes on behind an end that it holds: within a comment it may hold another script. */
function isWithinInner(content: string, startsInComment: boolean): boolean {
  let [isInComment, isInner] = [startsInComment, false];
  for (const { 0: mark, index } of content.matchAll(/>|<!--|<script(?=[\s/>])/gi)) {
    if (mark === '<!--') isInComment = true;
    else if (mark !== '>') isInner = isInComment;
    else if (content.endsWith('--', index)) [isInComment, isInner] = [false, false];
  }
  return isInner;
}

/** @returns where a script, a style or another element without tags in it ends. */
function findRawEnd(text: string, { end, name }: ITag): number {
  const closings = /<\//g;
  closings.lastIndex = end;
  let from = end;
  for (let found = closings.exec(text); found !== null; found = closings.exec(text)) {
    const tag = readTag(text, found.index);
    if (tag?.name !== name) continue;
    if (name !== 'script' || !isWithinInner(text.slice(from, found.index), from > end)) {
      return tag.end;
    }
    // It goes on in the comment. Each piece is looked at once.
    from = tag.end;
  }
  return text.length;
}

/** @returns where a hidden element ends, whatever is in it. */
function findElementEnd(text: string, { end, name }: ITag): number {
  const signs = /</g;
  signs.lastIndex = end;
  let depth = 1;
  for (let sign = signs.exec(text); sign !== null; sign = signs.exec(text)) {
    const { index } = sign;
    const tag = readTag(text, index);
    if (!isOfKind(tag, name)) {
      signs.lastIndex = findInnerEnd(text, index, tag, name);
      continue;
    }
    // A paragraph ends where the next one begins.
    if (!tag.isClosing && name === 'p') return index;
    depth += tag.isClosing ? -1 : 1;
    if (depth === 0) return tag.end;
    signs.lastIndex = tag.end;
  }
  return text.length;
}

/** @returns whether a tag begins or ends an element of a name. */
function isOfKind(tag: ITag | null, name: string): tag is ITag {
  return tag?.name === name && !isClosedByItself(tag);
}

/** @returns where to read on in a hidden element: behind a comment, a script, a style or another tag. */
function findInnerEnd(text: string, start: number, tag: ITag | null, within: string): number {
  if (tag === null) return findCommentEnd(text, start) ?? start + 1;
  const isRaw = rawTags.has(tag.name) && !tag.isClosing;
  return isRaw && !(within === 'svg' && endsWithSlash(tag)) ? findRawEnd(text, tag) : tag.end;
}

/** @returns whether an element has no content: only a drawing can say so, and a browser takes `<div/>` for a beginning. */
function isClosedByItself(tag: ITag): boolean {
  return tag.name === 'svg' && !tag.isClosing && endsWithSlash(tag);
}

/** @returns whether a slash ends a tag. In `<svg width=1/>` it belongs to the value. */
function endsWithSlash({ attributes }: ITag): boolean {
  return attributes.endsWith('/') && attributes.replaceAll(attributeParts, '').endsWith('/');
}

/** @returns the tag that begins at a place; `null` when none does, as in `<https://example.com>`, an address of Markdown. */
function readTag(text: string, start: number): ITag | null {
  const names = /<(\/?)([a-z](?:(?!:\/\/)[^\s/<>])*)(?=[\s/>])/iy;
  names.lastIndex = start;
  const [opening = '', slash = '', name = ''] = names.exec(text) ?? [];
  if (opening === '') return null;
  const attributesFrom = start + opening.length;
  const end = findTagEnd(text, attributesFrom);
  if (end === null) return null;
  return {
    ...{ name: name.toLowerCase(), isClosing: slash !== '', end: end + 1 },
    attributes: text.slice(attributesFrom, end),
  };
}

/** @returns where the `>` of a tag is, which is none within the quotes of a value; `null` when the tag has no end. */
function findTagEnd(text: string, start: number): number | null {
  const rest = text.slice(start, start + longestTag);
  const signs = /[<>=]/g;
  for (let sign = signs.exec(rest); sign !== null; sign = signs.exec(rest)) {
    const { 0: character, index } = sign;
    if (character === '>') return start + index;
    if (character === '<') return null;
    signs.lastIndex = findValueEnd(rest, index + 1);
  }
  return null;
}

/** @returns where to read on behind the `=` of an attribute: at the end of a value in quotes, else at once. */
function findValueEnd(rest: string, start: number): number {
  const quotes = /\s*(["'])/y;
  quotes.lastIndex = start;
  const [, quote] = quotes.exec(rest) ?? [];
  const end = quote === undefined ? -1 : rest.indexOf(quote, quotes.lastIndex);
  return end === -1 ? start : end + 1;
}

/** @returns whether nobody sees an element: no browser shows its kind, or it says so of itself. */
function isHidden({ attributes, name }: ITag, hidingClasses: ReadonlySet<string>): boolean {
  const parts = [...attributes.matchAll(attributeParts)];
  const names = parts.map(([, written = '']) => written.toLowerCase());
  return (
    unseenTags.has(name) ||
    names.includes('hidden') ||
    names.includes('popover') ||
    (name === 'dialog' && !names.includes('open')) ||
    parts.some(([, , ...values], place) => {
      const value = values.join('');
      if (names[place] === 'class') return hasClass(value, hidingClasses);
      if (names[place] === 'type') return name === 'input' && isHiddenType(value);
      return names[place] === 'style' && isHidingStyle(value);
    })
  );
}

/** @returns whether an attribute `class` has one of some names. */
function hasClass(written: string, classes: ReadonlySet<string>): boolean {
  const names = decodeCharacters(written).toLowerCase().split(/\s+/);
  return names.some((name) => classes.has(name));
}

/** @returns whether a field is one that no browser shows. */
function isHiddenType(written: string): boolean {
  return decodeCharacters(written).toLowerCase() === 'hidden';
}
