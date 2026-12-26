import { describe, expect, it } from 'vitest';

import { createLineReader } from '../../runtime/mcp-server/src/log-redaction.js';

/** What the generated MCP server takes out of its log lines (F31, M9 task 745), read from its template. */

const readLine = createLineReader(['pin', 'x.api']);

/** Gives a text as the log holds it. */
const clean = (text: string): string =>
  readLine(JSON.stringify({ time: 0, level: 20, msg: text })).msg ?? '';

const size = 100_000;

/** More than a slow machine needs, and far less than anything that grows with the square of the length. */
const timeLimitMs = 2000;

describe("the MCP server's log redaction", () => {
  it.each([
    ['a word', 'a'.repeat(size)],
    ['a base64url value', 'Zm9v-_'.repeat(size / 5)],
    ['a repeated credential word', 'key'.repeat(size / 3)],
    ['a repeated credential word before a value', `${'key'.repeat(size / 3)}=secret-value`],
    ['names without a value', 'key '.repeat(size / 4)],
    ['names with nothing but a sign', 'key='.repeat(size / 4)],
    ['spaces after a name', `key${' '.repeat(size)}x`],
    ['spaces after a sign', `key=${' '.repeat(size)};`],
    ['spaces after a scheme', `key=Bearer${' '.repeat(size)};`],
    ['quotes that never close', 'key="\\"'.repeat(size / 7)],
    ['backslashes in a quoted text', `key="${'\\'.repeat(size)}`],
    ['one long quoted text', `key="${'a'.repeat(size)}`],
    ['slashes', '/'.repeat(size)],
    ['a URL without an end', `https://${'a'.repeat(size)}`],
    ['brackets', '['.repeat(size)],
    ['nested JSON', `${'['.repeat(size / 2)}${']'.repeat(size / 2)}`],
    ['line breaks', 'cookie:\n'.repeat(size / 8)],
  ])('takes no more than linear time for %s', (_case, text) => {
    const start = performance.now();
    const cleaned = clean(text);

    expect(performance.now() - start).toBeLessThan(timeLimitMs);
    expect(cleaned).not.toContain('secret-value');
  });

  it.each([
    ['Authorization: Token abc', 'Authorization: [redacted]'],
    ['Authorization: Digest username="u", response="abc"', 'Authorization: [redacted]'],
    ['Cookie: a=b; sid=abc', 'Cookie: [redacted]'],
    [
      'set-cookie: a=b; Path=/; sid=abc\nAccept: text/plain',
      'set-cookie: [redacted]\nAccept: text/plain',
    ],
    ['authorization=Bearer abc, page 2', 'authorization=[redacted]'],
    ['x-api-key: abc, page 2', 'x-api-key: [redacted], page 2'],
    [
      'x-stainless-mcp-client-permissions: abc, page 2',
      'x-stainless-mcp-client-permissions: [redacted], page 2',
    ],
    ['token: Bearer abc, page 2', 'token: [redacted], page 2'],
    ["password='a b' page=2", 'password=[redacted] page=2'],
    ['{"password":"a \\"b', '{"password":[redacted]'],
    ['x.api=abc&page=2', 'x.api=[redacted]&page=2'],
    ['/mcp?page=2&api_key=abc&pin=abc', '/mcp?page=2&api_key=[redacted]&pin=[redacted]'],
    [
      'see url=https://a.test/?access_token=abc now',
      'see url=https://a.test/?access_token=[redacted] now',
    ],
    ['https://me:abc@a.test/b', 'https://[redacted]@a.test/b'],
    ['page=2; count: 3', 'page=2; count: 3'],
  ])('reads %j as %j', (text, cleaned) => {
    expect(clean(text)).toBe(cleaned);
  });
});
