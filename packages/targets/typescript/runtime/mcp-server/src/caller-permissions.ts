import { Script } from 'node:vm';

import { type CallerRules, readObject, type RequestHeaders } from './caller.js';
import { HttpRefusal } from './http-refusal.js';
import type { MethodPermissions } from './methods-resolver.js';

/** How long all patterns of one request may take, in milliseconds. */
const patternLimitMilliseconds = 20;

/** How many patterns a list may have. */
const patternLimit = 50;

/** The keys of the permissions header, spelled as in the configuration the server is generated with. */
const permissionKeys = ['allow_http_gets', 'allowed_methods', 'blocked_methods'];

/**
 * Reads what a caller limits itself to, if it does. Its patterns become the names they match.
 *
 * This runs the caller's regular expressions, so ask it only once the caller is let in.
 *
 * @throws HttpRefusal saying what to correct. Ignored, a limit would leave the caller with more than it asked for.
 */
export function readPermissions(
  headers: RequestHeaders,
  { settingsHeaders: { permissions: header }, methodNames }: CallerRules,
): MethodPermissions | undefined {
  const entries = readObject(headers, header);
  if (entries === undefined) {
    return undefined;
  }
  if (entries.some(([key]) => !permissionKeys.includes(key))) {
    throw new HttpRefusal(400, `The ${header} header may only have ${permissionKeys.join(', ')}.`);
  }
  const given = new Map(entries);
  const allowHttpGets = given.get('allow_http_gets');
  if (allowHttpGets !== undefined && typeof allowHttpGets !== 'boolean') {
    throw new HttpRefusal(400, `allow_http_gets in the ${header} header must be true or false.`);
  }
  const readList = (key: string): readonly string[] | undefined =>
    given.has(key) ? readPatterns(given.get(key), `${key} in the ${header} header`) : undefined;
  const allowed = readList('allowed_methods');
  const blocked = readList('blocked_methods');
  const matched = matchPatterns([...(allowed ?? []), ...(blocked ?? [])], methodNames, header);
  const allowedMethods = allowed && matched.slice(0, allowed.length);
  const blockedMethods = blocked && matched.slice(allowed?.length ?? 0);
  const unmatched = blockedMethods?.findIndex((names) => names.length === 0) ?? -1;
  if (unmatched !== -1) {
    throw new HttpRefusal(
      400,
      `Value ${unmatched + 1} of blocked_methods in the ${header} header matches no method, so it would block nothing. Patterns are case-sensitive and use the SDK's names, such as ${methodNames[0] ?? 'users.list'}.`,
    );
  }
  return {
    allowHttpGets,
    allowedMethods: allowedMethods?.flat().map(toExactPattern),
    blockedMethods: blockedMethods?.flat().map(toExactPattern),
  };
}

/** One part of a pattern: an escape with what it escapes, a class in brackets, or any other character. */
const patternPartPattern = /\\[^]|\[(?:\\[^]|[^\]\\])*\]?|[^]/g;

/**
 * Whether a pattern can take a time out of all proportion to the text: it repeats a group, or refers back to one. No
 * name of a method needs either.
 */
function isSlowPattern(pattern: string): boolean {
  const parts = pattern.match(patternPartPattern) ?? [];
  return parts.some(
    (part, index) => /^\\[1-9k]/.test(part) || (part === ')' && /^[*+{]$/.test(parts[index + 1] ?? '')),
  );
}

/** Reads a list of patterns, and refuses one that can be slow before anything runs it. */
function readPatterns(value: unknown, source: string): readonly string[] {
  if (
    !Array.isArray(value) ||
    value.length > patternLimit ||
    value.some((pattern) => typeof pattern !== 'string' || pattern.trim() === '')
  ) {
    throw new HttpRefusal(
      400,
      `${source} must be a list of at most ${patternLimit} regular expressions, none of them empty.`,
    );
  }
  const patterns = value as readonly string[];
  const slow = patterns.findIndex(isSlowPattern);
  if (slow !== -1) {
    throw new HttpRefusal(
      400,
      `Value ${slow + 1} of ${source} can take too long, because it repeats a group or refers back to one. Write a simple one, such as ^users\\.list$.`,
    );
  }
  return patterns;
}

/** Lists the names each pattern matches. It runs in a context of its own, because only there can it be stopped. */
const matchScript = new Script(`{
  const { patterns, names } = JSON.parse(input);
  JSON.stringify(patterns.map((pattern) => {
    const expression = new RegExp(pattern);
    return names.filter((name) => expression.test(name));
  }));
}`);

/**
 * Gives the names that each pattern of a caller matches. While it runs, the server answers nobody else, so all patterns
 * of a request share one short time.
 */
function matchPatterns(patterns: readonly string[], names: readonly string[], header: string): string[][] {
  if (patterns.length === 0) {
    return [];
  }
  try {
    const matched: unknown = matchScript.runInNewContext(
      { input: JSON.stringify({ patterns, names }) },
      { timeout: patternLimitMilliseconds },
    );
    return JSON.parse(String(matched)) as string[][];
  } catch {
    throw new HttpRefusal(
      400,
      `The ${header} header has a value that is not a regular expression, or its patterns take too long. Write simple ones, such as ^users\\.list$.`,
    );
  }
}

/** Writes the pattern that matches one name and no other. */
function toExactPattern(name: string): string {
  return `^${name.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}$`;
}
