import { isDeepStrictEqual } from 'node:util';

import { describe, expect, it } from 'vitest';

import {
  createCallPolicy,
  type McpMethod,
  type MethodPermissions,
} from '../../runtime/mcp-server/src/methods-resolver.js';

/**
 * The call policy against every server that could answer (F31, R54, R60): whatever the templates, the permissions and the
 * request, it never lets a request run that some server would give to a refused method.
 *
 * The servers here are written from the rule, not from the policy's code: each turns a path into text and matches it with
 * one regular expression, and one template is narrower than another when it accepts fewer of all the short segments.
 */

/** How one server reads a path before it chooses a method. */
interface IServerReading {
  readonly slashes: 'apart' | 'decoded' | 'decoded and merged';
  readonly ignoresFinalSlash: boolean;
  readonly ignoresCase: boolean;
}

const seed = 20_261_225;
const requestCount = 30_000;

const templateParts = ['a', 'b', 'A', '{p}', '{q}', 'a{p}', '{p}b', 'a%20b', 'a b', 'a%2Fb', '%zz'];
const templateEnds = ['', '', '', '/', '?q=1', '#f'];
const requestParts = [
  'a',
  'b',
  'A',
  'c',
  '%61',
  'ab',
  'aab',
  'a%20b',
  'a%2Fb',
  'b%2fa',
  'a%2F',
  '%2Fb',
];
const requestEnds = ['', '', '/', '?q=1'];

const servers: IServerReading[] = (['apart', 'decoded', 'decoded and merged'] as const).flatMap(
  (slashes) =>
    [false, true].flatMap((ignoresFinalSlash) =>
      [false, true].map((ignoresCase) => ({ slashes, ignoresFinalSlash, ignoresCase })),
    ),
);
const [plainServer] = servers;

/** Every text of up to three of these characters, by which two templates' segments are compared. */
const letters = ['a', 'b', 'A', 'c', ' ', '/'];
const shortTexts = letters.flatMap((first) => [
  first,
  ...letters.flatMap((second) => [
    first + second,
    ...letters.map((third) => first + second + third),
  ]),
]);

/** A deterministic pseudo-random source (mulberry32), so that a failure can be run again. */
function createRandom(start: number): (bound: number) => number {
  let state = start;
  return (bound) => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % bound;
  };
}

const random = createRandom(seed);
const pick = <T>(items: readonly T[]): T => items[random(items.length)] as T;

/** Joins one to three parts to a path. */
const pickPath = (parts: readonly string[], ends: readonly string[]): string =>
  `${Array.from({ length: 1 + random(3) }, () => `/${pick(parts)}`).join('')}${pick(ends)}`;

const isDecodable = (path: string): boolean => !path.includes('%zz');

/** Decodes a path, a line break between its segments and `<>` for each parameter. */
function toLines(path: string): string {
  const [pathname = ''] = path.replaceAll(/\{.\}/gu, '<>').split(/[?#]/u);
  const separated = pathname.slice(1).replaceAll('/', '\n');
  return isDecodable(path) ? decodeURIComponent(separated) : separated;
}

/** Reads a path as the server does. */
function readAs(server: IServerReading, path: string): string {
  let lines = toLines(path);
  if (server.slashes !== 'apart') {
    lines = lines.replaceAll('/', '\n');
  }
  if (server.slashes === 'decoded and merged') {
    lines = lines.replaceAll(/\n+/gu, '\n').replaceAll(/^\n|\n$/gu, '');
  }
  return server.ignoresFinalSlash ? lines.replace(/\n$/u, '') : lines;
}

/** Whether the text, of one segment or of a whole path, fits the template's. */
const fits = (template: string, text: string, { ignoresCase }: IServerReading): boolean =>
  new RegExp(`^${template.replaceAll('<>', '[^\\n]+')}$`, ignoresCase ? 'iu' : 'u').test(text);

const knownTexts = new Map<string, ReadonlySet<string>>();

/** Lists the short texts that fit a template's segment. */
function listTexts(segment: string, server: IServerReading): ReadonlySet<string> {
  const key = `${String(server.ignoresCase)} ${segment}`;
  const texts =
    knownTexts.get(key) ?? new Set(shortTexts.filter((text) => fits(segment, text, server)));
  knownTexts.set(key, texts);
  return texts;
}

/** Whether every path that fits one template fits the other, and not the other way round. */
function isStrictlyNarrower(template: string, other: string, server: IServerReading): boolean {
  const others = other.split('\n').map((segment) => listTexts(segment, server));
  const own = template.split('\n').map((segment) => listTexts(segment, server));
  return (
    own.length === others.length &&
    own.every((texts, index) => [...texts].every((text) => others[index]?.has(text) === true)) &&
    own.some((texts, index) => texts.size < (others[index]?.size ?? 0))
  );
}

const sendsSameRequest = (one: McpMethod, other: McpMethod): boolean =>
  isDecodable(one.httpPath) === isDecodable(other.httpPath) &&
  toLines(one.httpPath) === toLines(other.httpPath);

/** Makes a table. One method in four sends the request of the one before it. */
function createTable(): McpMethod[] {
  let httpPath = pickPath(templateParts, templateEnds);
  return Array.from({ length: 2 + random(4) }, (_, index) => {
    httpPath =
      random(4) === 0
        ? `${httpPath.replace(/[?#].*$/u, '').replaceAll('{p}', '{q}')}${pick(['', '#g', '?r=2'])}`
        : pickPath(templateParts, templateEnds);
    return {
      callName: `client.m${String(index)}`,
      name: `m${String(index)}`,
      httpMethod: 'get',
      httpPath,
      isExposed: random(5) > 0,
    };
  });
}

/** Whether a method may run by the rule: its own permissions, and no block of a method that sends its request. */
function isAllowedByRule(
  method: McpMethod,
  methods: readonly McpMethod[],
  { allowedMethods, blockedMethods = [] }: MethodPermissions,
): boolean {
  const isNamed = (patterns: readonly string[], { name }: McpMethod): boolean =>
    patterns.some((pattern) => new RegExp(pattern, 'u').test(name));
  return (
    method.isExposed &&
    isDecodable(method.httpPath) &&
    (allowedMethods === undefined || isNamed(allowedMethods, method)) &&
    !methods.some((other) => sendsSameRequest(other, method) && isNamed(blockedMethods, other))
  );
}

const createPermissions = (): MethodPermissions => ({
  ...(random(4) === 0 ? { allowedMethods: [`m[0-${String(random(4))}]`] } : {}),
  ...(random(3) > 0 ? { blockedMethods: [`m${String(random(4))}`] } : {}),
});

/** Makes a request, half of the time from a template, so that enough of them match one. */
const createRequest = (methods: readonly McpMethod[]): string =>
  random(2) === 0
    ? pickPath(requestParts, requestEnds)
    : pick(methods)
        .httpPath.replaceAll(/\{.\}/gu, () => pick(requestParts))
        .replace(/#.*$/u, '');

/** Whether a server that could give the request to these methods may be sent it, for the sake of one refused method. */
const isExcused = (
  refused: McpMethod,
  reachedAllowed: readonly McpMethod[],
  server: IServerReading,
): boolean =>
  reachedAllowed.some(
    (method) =>
      sendsSameRequest(method, refused) ||
      isStrictlyNarrower(readAs(server, method.httpPath), readAs(server, refused.httpPath), server),
  );

/** What the rule says of a request: it must run, it must not, or the policy may be stricter than the rule needs. */
function judge(
  path: string,
  methods: readonly McpMethod[],
  allowed: readonly McpMethod[],
): 'must run' | 'unsafe' | 'unmatched' | 'open' {
  const routed = servers.map((server) => {
    const reached = methods.filter(({ httpPath }) =>
      fits(readAs(server, httpPath), readAs(server, path), server),
    );
    const reachedAllowed = reached.filter((method) => allowed.includes(method));
    const refused = reached.filter((method) => !allowed.includes(method));
    const isUnsafe = refused.some((method) => !isExcused(method, reachedAllowed, server));
    return { server, reached, refused, isUnsafe };
  });
  if (routed.some(({ isUnsafe }) => isUnsafe)) {
    return 'unsafe';
  }
  if (routed.some(({ server, reached }) => server === plainServer && reached.length === 0)) {
    return 'unmatched';
  }
  return isDecodable(path) && routed.every(({ refused }) => refused.length === 0)
    ? 'must run'
    : 'open';
}

describe('createCallPolicy, for any templates and any request', () => {
  it('never lets a request run that a server could give to a refused method', () => {
    const counts = { 'must run': 0, unsafe: 0, unmatched: 0, open: 0 };
    const faults: string[] = [];
    for (let index = 0; index < requestCount; index += 1) {
      const methods = createTable();
      const permissions = createPermissions();
      const policy = createCallPolicy(methods, permissions);
      const isRestricted =
        Object.keys(permissions).length > 0 || methods.some(({ isExposed }) => !isExposed);
      const path = createRequest(methods);
      const mayRun = policy.mayRun('GET', path);
      const allowed = methods.filter((method) => isAllowedByRule(method, methods, permissions));
      const verdict = judge(path, methods, allowed);

      counts[verdict] += 1;
      const mustNotRun = verdict === 'unsafe' || (verdict === 'unmatched' && isRestricted);
      const isListed = isDeepStrictEqual(policy.allowedMethods, allowed);
      if (!isListed || (mayRun ? mustNotRun : verdict === 'must run')) {
        const table = methods.map(({ name, httpPath }) => `${name} ${httpPath}`).join(', ');
        const names = allowed.map(({ name }) => name).join(', ');
        faults.push(`${path} ${mayRun ? 'runs' : 'is refused'}: ${table}; allowed: ${names}`);
      }
    }

    expect({ count: faults.length, first: faults.slice(0, 5) }).toEqual({ count: 0, first: [] });
    // The search means something only while it meets each case often.
    expect(Math.min(...Object.values(counts))).toBeGreaterThan(500);
  });
});
