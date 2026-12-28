import { PythonDocstringBlockKind } from '../enums/python-docstring-block-kind.enum.js';
import type { IPythonDocstringBlock } from '../interfaces/i-python-docstring-block.js';

/**
 * The model and params docstrings: the schema's `description`, laid out as A, I and O lay it out
 * (`wiki/03-stainless-reference/python-output-observed-v1-4.md`, the docstring layout; A =
 * anthropic-sdk-python `@40155da`, I = isaacus-python `@12b6674`, O = OneBusAway python-sdk
 * `@b90fe1f`). The rules reproduce every class and field docstring of I's `types/` from I's
 * hash-verified spec, and of O's and A's from their cached specs, but for 17 of A's whose text the
 * cached spec does not hold. Each docstring is returned unindented, an empty line for a blank one.
 */

/** The text columns a field docstring wraps at, after its indent (`O types/vehicles_for_agency_list_response.py:63-67@b90fe1f`). */
const wrapWidth = 80;
/**
 * The longest text written as `"""…"""` on one line: 79 characters (`A types/model_capabilities.py:37@40155da`),
 * where 80 takes three lines (`I types/extractions/qa/answer_extraction_response.py:30-32@12b6674`).
 */
export const singleLineLimit = 79;
/**
 * The longest first paragraph, or split-off first sentence, written on the opening line: 81
 * (`O types/trip_for_vehicle_retrieve_params.py:26-30@b90fe1f`), where 82 opens on its own line
 * (`I types/ilgs/v1/document.py:113-119@12b6674`).
 */
const openingLineLimit = 81;
/** A list item's marker, the only one observed (`A types/message_create_params.py:216-220@40155da`). */
const listItemMarker = '- ';
/** The marker of a fenced code block (`A types/beta/beta_message.py:39-41@40155da`). */
const fenceMarker = '```';
/** A word wrapping never starts a line with, as it would read as a numbered item (`I types/ilgs/v1/segment.py:87-88@12b6674`). */
const numberedItemWord = /^\d+\.$/;
/** A Markdown link, which wrapping never splits, with what follows it up to a space (`I types/reranking_create_params.py:42-44@12b6674`). */
const wrapWordPattern = /\[[^\]]*\]\([^)]*\)\S*|\S+/g;
/** A paragraph's first sentence and the rest (`O types/trip_for_vehicle_retrieve_params.py:26-30@b90fe1f`). */
const firstSentencePattern = /^(.*?\.)\s+(\S.*)$/;

/**
 * Lays out a field's docstring, of a model or a params type: the description in blocks split at
 * blank lines, each paragraph's whitespace collapsed and wrapped at 80 columns, a `- ` item under a
 * two-space hanging indent, a fenced block kept as written (A reformats the code inside a fence:
 * stainlex keeps it, UNCONFIRMED). A first paragraph too long for one line loses its first
 * sentence to a summary when that sentence fits the opening line.
 *
 * @param description - the property's or param's description, or `null`.
 * @returns the docstring's lines, or none for no description or a blank one.
 */
export function renderFieldDocstring(description: string | null): readonly string[] {
  if (description === null || description.trim() === '') {
    return [];
  }
  return layOut(splitSummary(readFieldBlocks(description)));
}

/**
 * Lays out a class's docstring: the description in paragraphs split at blank lines, each kept line
 * for line and never wrapped (`I types/extractions/qa/answer_extraction_response.py:60-62@12b6674`,
 * `A types/beta/beta_container_upload_block_param.py:14-17@40155da`), with the field docstring's
 * opening-line rules. No summary is split off: no pinned class shows one (UNCONFIRMED).
 *
 * @param description - the model's or inline object's description, or `null`.
 * @returns the docstring's lines, or none for no description or a blank one.
 */
export function renderClassDocstring(description: string | null): readonly string[] {
  if (description === null || description.trim() === '') {
    return [];
  }
  const blocks = normaliseText(description)
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => ({
      kind: PythonDocstringBlockKind.paragraph,
      text: paragraph,
      lines: paragraph.split('\n').map((line) => line.trimEnd()),
    }));
  return layOut(blocks);
}

/**
 * The docstring of the blocks: `"""…"""` for one paragraph of one line within 79 characters; else
 * the blocks one blank line apart (none between two list items), with the first on the opening
 * line when it is a paragraph within 81 characters and more blocks follow, and the closing `"""`
 * on a line of its own (`I types/reranking_create_params.py:15-35@12b6674`).
 */
function layOut(blocks: readonly IPythonDocstringBlock[]): readonly string[] {
  const [first, ...rest] = blocks;
  if (first === undefined) {
    return [];
  }
  const singleLine = toSingleLine(first, rest.length);
  if (singleLine !== null) {
    return [singleLine];
  }
  const [opening = '', ...afterOpening] = joinBlockLines(blocks).map((line) => escapeLine(line));
  const isOnOpeningLine =
    rest.length > 0 &&
    first.kind === PythonDocstringBlockKind.paragraph &&
    first.text.length <= openingLineLimit;
  return isOnOpeningLine
    ? [`"""${opening}`, ...afterOpening, '"""']
    : ['"""', opening, ...afterOpening, '"""'];
}

/**
 * The lines of the blocks, unescaped: one blank line between two blocks, none between two list
 * items (`A types/message_create_params.py:216-220@40155da`).
 *
 * @param blocks - the blocks, as `readFieldBlocks` reads them.
 * @returns their lines, an empty line for a blank one.
 */
export function joinBlockLines(blocks: readonly IPythonDocstringBlock[]): string[] {
  const [first, ...rest] = blocks;
  if (first === undefined) {
    return [];
  }
  const body: string[] = [...first.lines];
  rest.reduce((previous, block) => {
    const isItemAfterItem =
      previous.kind === PythonDocstringBlockKind.listItem &&
      block.kind === PythonDocstringBlockKind.listItem;
    body.push(...(isItemAfterItem ? [] : ['']), ...block.lines);
    return block;
  }, first);
  return body;
}

/** The one-line `"""…"""` of a lone paragraph of one line within 79 characters, else `null`. */
function toSingleLine(first: IPythonDocstringBlock, restCount: number): string | null {
  const [line, ...moreLines] = first.lines;
  const isOneLine =
    restCount === 0 &&
    first.kind === PythonDocstringBlockKind.paragraph &&
    line !== undefined &&
    moreLines.length === 0;
  return isOneLine && first.text.length <= singleLineLimit
    ? `"""${escapeSingleLine(line)}"""`
    : null;
}

/**
 * Reads a field description's blocks: a fence up to its closing fence, a `- ` item, or a paragraph,
 * each ended by a blank line or the next block; a line that starts no block joins the one before.
 * A paragraph's or item's whitespace is collapsed and its text wrapped at 80 columns.
 *
 * @param description - the description.
 * @returns the blocks, each with its laid-out lines.
 */
export function readFieldBlocks(description: string): readonly IPythonDocstringBlock[] {
  const lines = normaliseText(description).split('\n');
  const read: IPythonDocstringBlock[] = [];
  let open: IPythonDocstringBlock | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = (lines[index] ?? '').trim();
    if (line.startsWith(fenceMarker)) {
      const end = findFenceEnd(lines, index);
      read.push(toFence(lines.slice(index, end + 1)));
      index = end;
      open = null;
    } else if (line === '') {
      open = null;
    } else if (open !== null && !line.startsWith(listItemMarker)) {
      open.text += ` ${line}`;
    } else {
      open = toOpenedBlock(line);
      read.push(open);
    }
  }
  return read.map((block) => toWrappedBlock(block));
}

/** A fence block of the lines from its opening marker to its closing one, as written. */
function toFence(lines: readonly string[]): IPythonDocstringBlock {
  return {
    kind: PythonDocstringBlockKind.fence,
    text: '',
    lines: lines.map((line) => line.trimEnd()),
  };
}

/** The block a line opens: a list item when it starts with `- `, else a paragraph. */
function toOpenedBlock(line: string): IPythonDocstringBlock {
  const kind = line.startsWith(listItemMarker)
    ? PythonDocstringBlockKind.listItem
    : PythonDocstringBlockKind.paragraph;
  return { kind, text: line, lines: [] };
}

/** The line of a fence's closing marker, or the last line when the fence is never closed. */
function findFenceEnd(lines: readonly string[], start: number): number {
  const end = lines.findIndex(
    (line, index) => index > start && line.trim().startsWith(fenceMarker),
  );
  return end === -1 ? lines.length - 1 : end;
}

/**
 * A read block with its lines: a fence as read; a paragraph's or item's text collapsed and
 * wrapped.
 */
function toWrappedBlock(block: IPythonDocstringBlock): IPythonDocstringBlock {
  const { kind } = block;
  if (kind === PythonDocstringBlockKind.fence) {
    return block;
  }
  const text = block.text.replace(/\s+/g, ' ');
  if (kind === PythonDocstringBlockKind.paragraph) {
    return { kind, text, lines: wrapWords(text, wrapWidth) };
  }
  const itemLines = wrapWords(text.slice(listItemMarker.length), wrapWidth - 2);
  return {
    kind,
    text,
    lines: itemLines.map((line, index) => `${index === 0 ? listItemMarker : '  '}${line}`),
  };
}

/**
 * Splits off a too-long first paragraph's first sentence as its own paragraph when the sentence
 * fits the opening line (`O types/trip_for_vehicle_retrieve_params.py:26-30@b90fe1f`,
 * `A types/messages/message_batch.py:65-71@40155da`). O's and A's specs cannot be tied to their SHAs,
 * but I's hash-verified spec never contradicts it, and O splits every such sentence of 81 characters
 * or fewer and none of 83 or more. What ends a sentence beyond `. ` is UNCONFIRMED.
 */
function splitSummary(blocks: readonly IPythonDocstringBlock[]): readonly IPythonDocstringBlock[] {
  const [first, ...rest] = blocks;
  const summary = first === undefined ? null : toSummaryBlocks(first);
  return summary === null ? blocks : [...summary, ...rest];
}

/** The summary and the rest of a first block that `splitSummary` splits, else `null`. */
function toSummaryBlocks(first: IPythonDocstringBlock): readonly IPythonDocstringBlock[] | null {
  if (first.kind !== PythonDocstringBlockKind.paragraph || first.text.length <= singleLineLimit) {
    return null;
  }
  const [, summary = '', remainder = ''] = firstSentencePattern.exec(first.text) ?? [];
  if (summary === '' || summary.length > openingLineLimit) {
    return null;
  }
  return [
    toWrappedBlock({ kind: PythonDocstringBlockKind.paragraph, text: summary, lines: [] }),
    toWrappedBlock({ kind: PythonDocstringBlockKind.paragraph, text: remainder, lines: [] }),
  ];
}

/**
 * Wraps words greedily at a width; a word longer than the width overflows its own line, and a
 * numbered-item word never starts a line, taking the word before it down with it.
 */
function wrapWords(text: string, width: number): readonly string[] {
  const lines: string[] = [];
  let line: string[] = [];
  for (const word of text.match(wrapWordPattern) ?? []) {
    if (line.length === 0 || [...line, word].join(' ').length <= width) {
      line.push(word);
    } else if (numberedItemWord.test(word) && line.length > 1) {
      const carried = line.pop() ?? '';
      lines.push(line.join(' '));
      line = [carried, word];
    } else {
      lines.push(line.join(' '));
      line = [word];
    }
  }
  return [...lines, line.join(' ')];
}

/**
 * The description with `\r\n` and `\r` read as `\n`, and a NUL, which no Python source can hold, as
 * U+FFFD, the character CommonMark reads it as (spec 0.31.2, §2.3).
 */
function normaliseText(description: string): string {
  return description.replace(/\r\n?/g, '\n').replaceAll('\0', '\uFFFD');
}

/**
 * The tokens of a body line, read left to right in one pass: a backslash with the Python escape it
 * starts (kept whole), any other backslash, or a `"` another `"` follows. `\N` is never kept: a
 * character name cannot be checked without Python's table.
 */
const bodyTokenPattern =
  /\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[\\'"abfnrtv0-7])|\\|"(?=")/g;

/** The tokens of a one-line docstring's text: a body line's, and a `"` that ends the text. */
const singleLineTokenPattern =
  /\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[\\'"abfnrtv0-7])|\\|"(?=")|"$/g;

/**
 * Escapes a docstring line in one pass, so the module always parses: a backslash that starts a
 * Python escape is written as the spec has it, as A writes `\n` (`A types/beta/beta_message.py:74@40155da`);
 * any other backslash, `\N` included, is doubled (Python rejects `\x`, `\u`, `\U` and `\N` with too
 * little after them, and warns of the rest, which the generated `pytest` settings make an error);
 * and a `"` that another `"` follows is escaped, so no run of three can close the docstring. On the
 * one-line form a `"` that ends the text is escaped too, as the closing quotes follow it. No pinned
 * docstring holds any of these, so the escapes are UNCONFIRMED.
 *
 * @param line - the line's text.
 * @param pattern - `bodyTokenPattern`, or `singleLineTokenPattern` for the one-line form.
 * @returns the escaped text.
 */
export function escapeLine(line: string, pattern: RegExp = bodyTokenPattern): string {
  return line.replace(pattern, (token) => {
    if (token === '\\') {
      return '\\\\';
    }
    return token === '"' ? '\\"' : token;
  });
}

/**
 * A one-line docstring's text, escaped as `escapeLine` escapes it on the one-line form.
 *
 * @param text - the text.
 * @returns the escaped text.
 */
export function escapeSingleLine(text: string): string {
  return escapeLine(text, singleLineTokenPattern);
}
