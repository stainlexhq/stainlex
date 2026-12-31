import { describe, expect, it } from 'vitest';

import { EndpointTestSkipService } from './endpoint-test-skip.service.js';

/** @returns the comment above a test that is skipped for a reason. */
function writeComment(reason: string): string | undefined {
  return new EndpointTestSkipService().writeSkippedTest('create', reason, null).split('\ntest.')[0];
}

describe('EndpointTestSkipService (F35)', () => {
  it.each([
    ['needs  fixtures', 'needs  fixtures'],
    ['needs \t\r\n\n  fixtures\u2028first\u2029 ', 'needs fixtures first'],
  ])('joins the lines of "%s"', (reason, text) => {
    expect(writeComment(reason)).toBe(`// skipped: ${text}`);
  });

  it('takes no longer for a reason with many blanks', () => {
    const reason = `a${' '.repeat(100_000)}b`;
    const startedAt = performance.now();

    expect(writeComment(reason)).toBe(`// skipped: ${reason}`);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
