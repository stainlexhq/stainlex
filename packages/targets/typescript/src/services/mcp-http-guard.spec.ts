import { describe, expect, it } from 'vitest';

import { checkHost, checkOrigin, isLoopback } from '../../runtime/mcp-server/src/http-guard.js';
import { HttpRefusal } from '../../runtime/mcp-server/src/http-refusal.js';

/** How the generated MCP server keeps pages in a browser out, read from the template (F31, M9 task 751). */

const ownNames = ['mcp.acme.example'];

/** Gives the status a check refuses with; `null` when it lets the request through. */
function readStatus(check: () => string | undefined | void): number | null {
  try {
    check();
    return null;
  } catch (error) {
    return error instanceof HttpRefusal ? error.status : 500;
  }
}

describe("the MCP server's check of Host", () => {
  it.each([
    'localhost',
    'localhost:3000',
    'LOCALHOST',
    '127.0.0.1:3000',
    '10.0.0.7',
    '[::1]:3000',
    'mcp.acme.example',
    'MCP.acme.example:8443',
  ])('takes %s', (host) => {
    expect(readStatus(() => checkHost([host], ownNames))).toBeNull();
  });

  it.each([
    'evil.example',
    'evil.example:3000',
    'localhost.evil.example',
    'mcp.acme.example.evil.example',
    '127.0.0.1.evil.example',
    'localhost@evil.example',
    'evil.example#localhost',
    '',
  ])('refuses "%s"', (host) => {
    expect(readStatus(() => checkHost([host], ownNames))).toBe(403);
  });

  it('refuses a request without a host, or with two', () => {
    for (const hosts of [undefined, [], ['localhost', 'localhost']]) {
      expect(readStatus(() => checkHost(hosts, ownNames))).toBe(403);
    }
  });
});

describe("the MCP server's check of Origin", () => {
  const allowed = ['https://app.acme.example'];

  it('lets programs through, and pages of an allowed origin', () => {
    expect(checkOrigin(undefined, allowed)).toBeUndefined();
    expect(checkOrigin(['https://app.acme.example'], allowed)).toBe('https://app.acme.example');
  });

  it.each([
    'https://evil.example',
    'http://app.acme.example',
    'https://app.acme.example.evil.example',
    'http://localhost:3000',
    'null',
    '',
  ])('refuses the origin "%s"', (origin) => {
    expect(readStatus(() => checkOrigin([origin], allowed))).toBe(403);
    expect(readStatus(() => checkOrigin([origin], []))).toBe(403);
  });

  it('refuses two origins', () => {
    expect(readStatus(() => checkOrigin([...allowed, ...allowed], allowed))).toBe(403);
  });
});

describe('isLoopback', () => {
  it('knows the addresses only this machine reaches', () => {
    expect(['127.0.0.1', '127.8.0.1', '::1', '::ffff:127.0.0.1'].every(isLoopback)).toBe(true);
    expect(['0.0.0.0', '::', '10.0.0.7', '', '::ffff:10.0.0.7'].some(isLoopback)).toBe(false);
  });
});
