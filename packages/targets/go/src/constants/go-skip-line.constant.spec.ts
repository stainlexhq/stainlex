import { describe, expect, it } from 'vitest';

import { renderGoSkipLine } from './go-skip-line.constant.js';

describe('renderGoSkipLine', () => {
  it.each([
    ['', 'skipped'],
    ['needs  fixtures', 'skipped: needs  fixtures'],
    ['needs \t\r\n\n  fixtures\rfirst ', 'skipped: needs fixtures first'],
  ])('joins the lines of "%s"', (reason, text) => {
    expect(renderGoSkipLine(reason)).toBe(`\tt.Skip("${text}")`);
  });

  it('takes no longer for a reason with many blanks', () => {
    const reason = `a${' '.repeat(100_000)}b`;
    const startedAt = performance.now();

    expect(renderGoSkipLine(reason)).toBe(`\tt.Skip("skipped: ${reason}")`);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
