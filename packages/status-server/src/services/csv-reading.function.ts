import { subscriberListWords } from '../constants/subscriber-list-words.constant.js';
import { SubscriberListRefusedException } from '../exceptions/subscriber-list-refused.exception.js';
import type { ICsvRecord } from '../interfaces/i-csv-record.js';

const { file: words } = subscriberListWords;

/** What stands between the cells: a comma, or what Excel writes in much of Europe, or in its "Unicode Text". */
export const csvSeparators = [',', ';', '\t'] as const;

/** One of {@link csvSeparators}. */
export type CsvSeparator = (typeof csvSeparators)[number];

/** What ends a cell without quotation marks, or the rest of one after them. */
const plainCells: Readonly<Record<CsvSeparator, RegExp>> = {
  ',': /[^,\r\n]*/y,
  ';': /[^;\r\n]*/y,
  '\t': /[^\t\r\n]*/y,
};

const lineBreak = /\r\n|\r|\n/g;

/**
 * How a text in UTF-16 begins: with a mark, or with an English letter, of which one half is a zero, since every file has the name of
 * a column first. In hexadecimal digits.
 */
const utf16Starts: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:fffe|(?!00)..00)/, 'utf-16le'],
  [/^(?:feff|00(?!00)..)/, 'utf-16be'],
];

/** @returns the encoding of a text by its first bytes; UTF-8 when they do not say. */
function findEncoding(bytes: Uint8Array): string {
  const start = Array.from(bytes.subarray(0, 2), (byte) => byte.toString(16).padStart(2, '0'));
  return utf16Starts.find(([pattern]) => pattern.test(start.join('')))?.[1] ?? 'utf-8';
}

/**
 * Reads the text of a CSV file, as spreadsheets write them: UTF-8 or UTF-16, with or without a mark at the beginning.
 *
 * @param bytes - the file.
 * @returns the text, without the mark.
 * @throws {SubscriberListRefusedException} for an Excel workbook, for another encoding and for an empty file, with what to do.
 */
export function readCsvText(bytes: Uint8Array): string {
  // An .xlsx is a ZIP file, and an old .xls begins with the mark of Microsoft's compound files.
  const [first, second] = bytes;
  if ((first === 0x50 && second === 0x4b) || (first === 0xd0 && second === 0xcf)) {
    throw new SubscriberListRefusedException(words.workbook);
  }
  const text = decodeText(bytes);
  if (text === null || text.includes('\0')) {
    throw new SubscriberListRefusedException(words.notText);
  }
  if (text.trim() === '') throw new SubscriberListRefusedException(words.empty);
  return text;
}

/** @returns the text; `null` when the bytes are none in that encoding. */
function decodeText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder(findEncoding(bytes), { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Reads the records of a CSV file (RFC 4180) one after the other, so that only one is in memory beside the text. The time it takes
 * grows with the text alone, whatever is in it.
 *
 * @param text - the text.
 * @param separator - what stands between the cells.
 * @throws {SubscriberListRefusedException} for a quotation mark that nobody closes: it would take all the rest for one cell.
 */
export function* readCsvRecords(
  text: string,
  separator: CsvSeparator,
): Generator<ICsvRecord, void, undefined> {
  let place = 0;
  let line = 1;
  while (place < text.length) {
    const { breakCount, cells, end } = readRecord(text, separator, place, line);
    yield { cells, line };
    place = end + (text.startsWith('\r\n', end) ? 2 : 1);
    line += breakCount + 1;
  }
}

/** The cells of a record, and where it ends: before its line break. */
interface ICsvRecordEnd extends Pick<ICsvRecord, 'cells'>, Pick<ICsvCell, 'breakCount' | 'end'> {}

function readRecord(
  text: string,
  separator: CsvSeparator,
  start: number,
  line: number,
): ICsvRecordEnd {
  let cell = readCell(text, separator, start, line);
  let { breakCount } = cell;
  const cells = [cell.text];
  while (text[cell.end] === separator) {
    cell = readCell(text, separator, cell.end + 1, line + breakCount);
    cells.push(cell.text);
    breakCount += cell.breakCount;
  }
  return { cells, breakCount, end: cell.end };
}

/** A cell, and where it ends. */
interface ICsvCell {
  text: string;
  /** Behind its last character. */
  end: number;
  /** How many line breaks are in it. */
  breakCount: number;
}

function readCell(text: string, separator: CsvSeparator, start: number, line: number): ICsvCell {
  if (text[start] !== '"') {
    const plain = readPlain(text, separator, start);
    return { text: plain, end: start + plain.length, breakCount: 0 };
  }
  let end = text.indexOf('"', start + 1);
  while (end !== -1 && text[end + 1] === '"') end = text.indexOf('"', end + 2);
  if (end === -1) throw new SubscriberListRefusedException(words.openQuote(line));
  const quoted = text.slice(start + 1, end);
  // Nothing should follow the closing mark. What does is kept, as spreadsheets do.
  const rest = readPlain(text, separator, end + 1);
  return {
    text: `${quoted.replaceAll('""', '"')}${rest}`,
    end: end + 1 + rest.length,
    breakCount: quoted.match(lineBreak)?.length ?? 0,
  };
}

/** @returns the text up to the end of the cell. */
function readPlain(text: string, separator: CsvSeparator, start: number): string {
  const pattern = plainCells[separator];
  pattern.lastIndex = start;
  return pattern.exec(text)?.[0] ?? '';
}
