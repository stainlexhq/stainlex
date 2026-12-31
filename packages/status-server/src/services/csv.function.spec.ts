import { describe, expect, it } from 'vitest';

import { readCsvCell, writeCsv } from './csv.function.js';

/** Real addresses among them: each of these signs may begin one (RFC 5322). */
const texts = [
  ...['+a@example.com', "'+a@example.com", "''a@example.com", "o'neil@example.com"],
  ...['=1+1', '-a@example.com', '@handle', '\tindented', 'ada@example.com', '', "'"],
];

describe('writeCsv (F50, task 1794)', () => {
  it('gives back every text as it was, whatever sign it begins with', () => {
    const cells = writeCsv(
      ['email'],
      texts.map((text) => [text]),
    )
      .split('\n')
      .slice(1, -1);

    expect(cells.map(readCsvCell)).toEqual(texts);
    expect(new Set(cells)).toHaveLength(texts.length);
    expect(cells.filter((cell) => /^[=+\-@\t\r]/.test(cell))).toEqual([]);
  });

  it('leaves the cells of other programs as they are', () => {
    for (const cell of ["'a@example.com", 'ada@example.com']) expect(readCsvCell(cell)).toBe(cell);
  });
});
