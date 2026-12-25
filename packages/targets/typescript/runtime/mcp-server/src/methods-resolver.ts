/** One method of the SDK. */
export interface McpMethod {
  /** How code calls it, for example `client.users.messages.list`. */
  callName: string;
  /** Its dotted name, which permission patterns match, for example `users.messages.list`. */
  name: string;
  /** The HTTP method it sends, in lower case. */
  httpMethod: string;
  /** The path it sends the request to, with its parameters in braces, for example `/users/{user_id}/messages`. */
  httpPath: string;
  /** Whether submitted code can be let call it. A method that is not exposed is always refused. */
  isExposed: boolean;
}

/** Which SDK methods the code tool may call. Unset, every method may be called. */
export interface MethodPermissions {
  /** `true` allows every method that sends a GET. `false` leaves only the methods an allowed pattern names. */
  allowHttpGets?: boolean | undefined;
  /** Regular expressions; a method whose dotted name one of them matches is allowed. */
  allowedMethods?: readonly string[] | undefined;
  /** Regular expressions; a method whose dotted name one of them matches is never allowed. */
  blockedMethods?: readonly string[] | undefined;
}

/** Decides which calls submitted code may make. Every check asks the same policy, so no two can disagree. */
export interface CallPolicy {
  /** The methods submitted code may call, in the SDK's order. */
  readonly allowedMethods: readonly McpMethod[];
  /** Every other method, in the SDK's order. */
  readonly refusedMethods: readonly McpMethod[];
  /**
   * Whether a request may be sent.
   *
   * It judges requests, not names, because code can send one without naming a method. The path is matched to the
   * methods' templates segment by segment, and only the narrowest template counts: `/users/export` is the method that
   * has it, not `/users/{id}`. Two methods with one template are one request, so refusing one does not stop it while the
   * other is allowed; two different templates of which neither is narrower must both be allowed.
   *
   * A request no template matches may be sent only when nothing at all is restricted: no permission is set, and every
   * method is exposed. A path with a `..` segment, or another part that servers disagree on, is always refused.
   *
   * An encoded slash belongs to its segment, as an ID may hold one. Some servers decode it before they choose a method,
   * so when the path read that way is another method's, that method must be allowed too.
   *
   * @param httpMethod the HTTP method, in any case.
   * @param path the path as it will be sent, still percent-encoded, with its query if it has one.
   */
  mayRun(httpMethod: string, path: string): boolean;
}

/**
 * Creates the policy for the SDK's methods under the given permissions.
 *
 * The permissions allow the GET methods, when those are allowed, and the methods an allowed pattern matches, or every
 * method when neither is set. GETs set to not allowed count as set: with no pattern beside them, no method is allowed.
 * What a blocked pattern matches is then taken away, and a method that is not exposed is refused whatever the
 * permissions say.
 *
 * Patterns are not anchored: `list` matches `users.list` and `lists.create`. Write `^users\.list$` for one method.
 */
export function createCallPolicy(
  methods: readonly McpMethod[],
  { allowHttpGets, allowedMethods, blockedMethods = [] }: MethodPermissions,
): CallPolicy {
  const isEveryMethodAllowed = allowHttpGets === undefined && allowedMethods === undefined;
  const isNameAllowed = matchAny((allowedMethods ?? []).filter(isPattern));
  const isNameBlocked = matchAny(blockedMethods);
  const allowed = new Set(
    methods.filter(
      ({ name, httpMethod, isExposed }) =>
        isExposed &&
        (isEveryMethodAllowed || (allowHttpGets === true && httpMethod === 'get') || isNameAllowed(name)) &&
        !isNameBlocked(name),
    ),
  );
  const isUnrestricted =
    allowHttpGets === undefined &&
    allowedMethods === undefined &&
    blockedMethods.length === 0 &&
    methods.every(({ isExposed }) => isExposed);
  const templates = groupByTemplate(methods, (method) => allowed.has(method));
  return {
    allowedMethods: methods.filter((method) => allowed.has(method)),
    refusedMethods: methods.filter((method) => !allowed.has(method)),
    mayRun: (httpMethod, path): boolean => {
      const segments = readPath(path);
      const candidates = templates.filter((template) => template.httpMethod === httpMethod.toLowerCase());
      const isAllowed = (reading: readonly string[], isAllowedUnmatched: boolean): boolean =>
        // Some servers ignore the case of a path and some do not, so the request must be allowed either way.
        [false, true].every((isCaseIgnored) => {
          const narrowest = findNarrowest(candidates, reading, isCaseIgnored);
          return narrowest === undefined ? isAllowedUnmatched : (
              narrowest.every((template) => template.isAllowed)
            );
        });
      return (
        segments !== undefined &&
        isAllowed(segments, isUnrestricted) &&
        listSlashReadings(segments).every((reading) => isAllowed(reading, true))
      );
    },
  };
}

/**
 * Combines the permissions the server was generated with and those it was started with. What it was started with wins,
 * but its blocked patterns are added: a restriction never undoes another. A key that holds `undefined` is not set.
 *
 * Both are the operator's. Never merge in what a client asks for: an allowed pattern of its own would win too.
 */
export function mergePermissions(configured: MethodPermissions, own: MethodPermissions): MethodPermissions {
  const blockedMethods = [...(configured.blockedMethods ?? []), ...(own.blockedMethods ?? [])];
  return {
    ...configured,
    ...(own.allowHttpGets === undefined ? {} : { allowHttpGets: own.allowHttpGets }),
    ...(own.allowedMethods === undefined ? {} : { allowedMethods: own.allowedMethods }),
    ...(blockedMethods.length === 0 ? {} : { blockedMethods }),
  };
}

/**
 * Describes each pattern that matches no method, one line each. The server should print them when it starts: a
 * blocked pattern with a slip in it blocks nothing, and nothing else would show it.
 */
export function describeUnmatchedPatterns(
  methods: readonly McpMethod[],
  { allowedMethods = [], blockedMethods = [] }: MethodPermissions,
): string[] {
  const describe = (patterns: readonly string[], kind: string, effect: string): string[] =>
    patterns
      .filter((pattern) => !isPattern(pattern) || !methods.some(({ name }) => new RegExp(pattern).test(name)))
      .map((pattern) => {
        const nearest = findNearestName(pattern, methods);
        return [
          `The ${kind} pattern "${pattern}" matches no SDK method, so it ${effect} nothing.`,
          "Patterns are case-sensitive and use the SDK's spelling.",
          ...(pattern.includes(',') ? ['A comma does not separate two patterns; use | instead.'] : []),
          ...(nearest === undefined ? [] : [`The nearest name is "${nearest}".`]),
        ].join(' ');
      });
  return [
    ...describe(allowedMethods, 'allowed-method', 'allows'),
    ...describe(blockedMethods, 'blocked-method', 'blocks'),
  ];
}

/** Finds the method name, or the part of one, that a pattern most likely meant. */
function findNearestName(pattern: string, methods: readonly McpMethod[]): string | undefined {
  const toComparable = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const wanted = toComparable(pattern);
  // Parts come first, so that of two equally near names the shorter is suggested.
  const names = new Set([
    ...methods.flatMap(({ name }) => name.split('.')),
    ...methods.map(({ name }) => name),
  ]);
  let nearest: string | undefined;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const name of names) {
    const distance = countEdits(wanted, toComparable(name));
    if (distance < nearestDistance) {
      nearest = name;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** Counts the letters to add, drop or change to turn one text into another (the Levenshtein distance). */
export function countEdits(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (const [row, fromLetter] of [...from].entries()) {
    const current = [row + 1];
    for (const [column, toLetter] of [...to].entries()) {
      current.push(
        Math.min(
          (previous[column + 1] ?? 0) + 1,
          (current[column] ?? 0) + 1,
          (previous[column] ?? 0) + (fromLetter === toLetter ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[to.length] ?? 0;
}

/** One path template, and whether a method that has it is allowed. */
interface RequestTemplate {
  httpMethod: string;
  segments: readonly TemplateSegment[];
  isAllowed: boolean;
}

/** One part of a path template, between two slashes. */
interface TemplateSegment {
  /** Its text with every parameter as `{}`, so that two names for one parameter are equal. */
  shape: string;
  /** How much it matches: 0 for text, 1 for text with a parameter in it, 2 for a parameter alone. */
  width: number;
}

/** A path parameter in a template. */
const parameterPattern = /\{[^}]*\}/g;

/** What a decoded segment must not hold: servers disagree on where a path with one of these leads. */
const ambiguousTextPattern = /[\\\p{Cc}]|%[0-9a-f]{2}/iu;

/** Gathers the methods that send the same request, under their one template. */
function groupByTemplate(
  methods: readonly McpMethod[],
  isMethodAllowed: (method: McpMethod) => boolean,
): RequestTemplate[] {
  const templates = new Map<string, RequestTemplate>();
  for (const method of methods) {
    const [path = ''] = method.httpPath.split('?');
    const shape = path.replace(parameterPattern, '{}');
    const key = `${method.httpMethod} ${shape}`;
    const isAllowed = isMethodAllowed(method) || templates.get(key)?.isAllowed === true;
    const segments = shape
      .split('/')
      .slice(1)
      .map((text) => ({
        shape: text,
        width:
          text === '{}' ? 2
          : text.includes('{}') ? 1
          : 0,
      }));
    templates.set(key, { httpMethod: method.httpMethod, segments, isAllowed });
  }
  return [...templates.values()];
}

/** Splits a path into its decoded segments, or gives nothing for a path servers could read in more than one way. */
function readPath(path: string): string[] | undefined {
  const [pathname = ''] = path.split('?');
  if (!pathname.startsWith('/') || /[#;]/.test(pathname)) {
    return undefined;
  }
  const encoded = pathname.split('/').slice(1);
  try {
    const segments = encoded.map((segment) => decodeURIComponent(segment));
    const isClear = segments.every(
      (segment, index) =>
        !ambiguousTextPattern.test(segment) &&
        !segment.split('/').some((part) => part === '.' || part === '..') &&
        // Only a final slash may leave a segment empty.
        (segment !== '' || index === segments.length - 1),
    );
    return isClear ? segments : undefined;
  } catch {
    // The path is not valid percent-encoding.
    return undefined;
  }
}

/**
 * Lists how a server that decodes slashes first may read a path: with the empty segments that leaves, and without them.
 * Nothing when no segment holds an encoded slash.
 */
function listSlashReadings(segments: readonly string[]): string[][] {
  if (!segments.some((segment) => segment.includes('/'))) {
    return [];
  }
  const parts = segments.flatMap((segment) => segment.split('/'));
  return [parts, parts.filter((part) => part !== '')];
}

/** Finds the templates that match and that no other match is narrower than; nothing when none matches. */
function findNarrowest(
  templates: readonly RequestTemplate[],
  segments: readonly string[],
  isCaseIgnored: boolean,
): RequestTemplate[] | undefined {
  const matches = templates.filter(
    (template) =>
      template.segments.length === segments.length &&
      template.segments.every(({ shape }, index) =>
        matchSegment(shape, segments[index] ?? '', isCaseIgnored),
      ),
  );
  return matches.length === 0 ?
      undefined
    : matches.filter((match) => !matches.some((other) => isNarrower(other, match)));
}

/** Whether one matching template is narrower than another, judged by the first segment in which they differ. */
function isNarrower(template: RequestTemplate, other: RequestTemplate): boolean {
  const index = template.segments.findIndex(({ shape }, place) => shape !== other.segments[place]?.shape);
  const [segment, otherSegment] = [template.segments[index], other.segments[index]];
  return segment !== undefined && otherSegment !== undefined && segment.width < otherSegment.width;
}

/** Whether a decoded segment fits a template's: every parameter stands for at least one character. */
function matchSegment(shape: string, segment: string, isCaseIgnored: boolean): boolean {
  const source = shape
    .split('{}')
    .map((text) => text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'))
    .join('.+');
  return new RegExp(`^${source}$`, isCaseIgnored ? 'i' : '').test(segment);
}

/** Whether a pattern says anything. An empty one matches every name, which nobody who writes an allow list means. */
function isPattern(pattern: string): boolean {
  return pattern.trim() !== '';
}

/** Compiles the patterns once into a test of one name. */
function matchAny(patterns: readonly string[]): (name: string) => boolean {
  const expressions = patterns.map((pattern) => new RegExp(pattern));
  return (name) => expressions.some((expression) => expression.test(name));
}
