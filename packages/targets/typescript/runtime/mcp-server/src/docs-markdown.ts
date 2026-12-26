/** What a code block is marked with, where that is not the language's own name. */
const codeBlockNames: Record<string, string> = { http: 'sh', cli: 'sh' };

/** Fences code with more backticks than the code itself has in a row. */
export function toCodeBlock(code: string, language: string): string {
  const longestRun = (code.match(/`+/gu) ?? []).reduce((longest, run) => Math.max(longest, run.length), 2);
  const fence = '`'.repeat(longestRun + 1);
  return `${fence}${codeBlockNames[language] ?? language}\n${code.trimEnd()}\n${fence}`;
}

/** A heading of a Markdown page, with what follows it up to the next one. */
export interface Section {
  heading: string;
  content: string;
}

/** Every character that some reader takes for the end of a line. */
const lineBreak = /\r\n|[\n\v\f\r\u0085\u2028\u2029]/gu;

/** What every line of quoted text starts with, as in Markdown. */
const quoteMark = '> ';

/** The results of a search, quoted. */
export interface QuotedResults {
  /** One text for each result, or for the part of it the limit leaves. */
  texts: string[];
  /** Whether the limit left something out. */
  isCut: boolean;
}

/**
 * Quotes the results of a search, up to a number of characters in all.
 *
 * What they say was written by the API's authors or came with a folder of pages, so it could pose as the server's own
 * words. Here no line of it can start as one of the server's does.
 */
export function quoteResults(results: readonly string[], characterLimit: number): QuotedResults {
  const texts: string[] = [];
  let left = characterLimit;
  for (const result of results) {
    const text = `${quoteMark}${result.replace(lineBreak, `\n${quoteMark}`)}`;
    if (text.length > left) {
      return { texts: left === 0 ? texts : [...texts, cutText(text, left)], isCut: true };
    }
    texts.push(text);
    left -= text.length;
  }
  return { texts, isCut: false };
}

/** Cuts quoted text at a length, and closes the code block that is open there. */
function cutText(text: string, length: number): string {
  // Cutting between the two halves of a character outside the basic plane would leave a broken one.
  const cut = text.slice(0, length).replace(/[\uD800-\uDBFF]$/u, '');
  const openFence = cut
    .split('\n')
    .reduce<string | undefined>((open, line) => readFence(line.slice(quoteMark.length), open), undefined);
  return openFence === undefined ? cut : `${cut}\n${quoteMark}${openFence}`;
}

/** Gives the fence of the code block that is open after a line, from the one that was open before it. */
function readFence(line: string, openFence: string | undefined): string | undefined {
  const fence = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
  if (openFence === undefined) {
    return fence;
  }
  return fence?.startsWith(openFence) === true ? undefined : openFence;
}

/** Splits a Markdown page at its headings, so that a search returns the part that matches. Front matter is left out. */
export function splitSections(markdown: string): Section[] {
  const sections: Array<{ heading: string; lines: string[] }> = [{ heading: '', lines: [] }];
  let openFence: string | undefined;
  for (const line of dropFrontMatter(markdown.replace(/^\uFEFF/u, '').split(/\r?\n/u))) {
    openFence = readFence(line, openFence);
    // A line that starts with # inside a code block is a comment, not a heading.
    const heading = openFence === undefined ? readHeading(line) : undefined;
    if (heading === undefined) {
      sections.at(-1)?.lines.push(line);
    } else {
      sections.push({ heading, lines: [] });
    }
  }
  return sections
    .map(({ heading, lines }) => ({ heading, content: lines.join('\n').trim() }))
    .filter(({ heading, content }) => heading !== '' || content !== '');
}

/** Drops the settings between two `---` lines that a page can start with. A lone `---` is a rule across the page. */
function dropFrontMatter(lines: string[]): string[] {
  const isFence = (line = ''): boolean => line.trimEnd() === '---';
  const isPresent = isFence(lines[0]) && lines[1]?.trim() !== '';
  const end = isPresent ? lines.findIndex((line, index) => index > 0 && isFence(line)) : -1;
  return end === -1 ? lines : lines.slice(end + 1);
}

/** Gives the text of a heading, without the signs that may close it; nothing for another line. */
function readHeading(line: string): string | undefined {
  const text = /^ {0,3}#{1,6}\s([^]*)$/u.exec(line)?.[1]?.trim();
  if (text === undefined) {
    return undefined;
  }
  let end = text.length;
  while (text[end - 1] === '#') {
    end -= 1;
  }
  // The last sign of `C#` is part of the word.
  return end === 0 || /\s/u.test(text[end - 1] ?? '') ? text.slice(0, end).trimEnd() : text;
}
