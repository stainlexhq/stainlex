import { d1SummaryChunkMaxBytes } from '../constants/d1-statements.constant.js';

const encoder = new TextEncoder();

/** Whether a UTF-16 code unit is the first half of a surrogate pair, which a cut must not separate from its second. */
function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd8_00 && codeUnit <= 0xdb_ff;
}

/**
 * Splits a summary's text into pieces of at most `d1SummaryChunkMaxBytes` UTF-8 bytes, never cutting a character, so
 * the pieces joined in order are the text exactly.
 *
 * @param text - the summary as compact JSON.
 * @returns the pieces, at least one.
 */
export function splitSummaryText(text: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  do {
    let end = Math.min(text.length, start + d1SummaryChunkMaxBytes);
    for (
      let bytes = encoder.encode(text.slice(start, end)).length;
      bytes > d1SummaryChunkMaxBytes;
      bytes = encoder.encode(text.slice(start, end)).length
    ) {
      // A UTF-16 unit is at most 3 bytes in UTF-8, so a third of the excess in units never cuts more than the excess.
      end -= Math.max(1, Math.floor((bytes - d1SummaryChunkMaxBytes) / 3));
    }
    if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) {
      end -= 1;
    }
    chunks.push(text.slice(start, end));
    start = end;
  } while (start < text.length);
  return chunks;
}
