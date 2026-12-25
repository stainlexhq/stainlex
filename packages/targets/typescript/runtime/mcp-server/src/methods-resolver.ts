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
   * Whether a call may run.
   *
   * It judges requests, not names. When two methods send the same request, refusing one of them does not stop that
   * request while the other is allowed.
   *
   * @param matches the methods the call may be: the one a name stands for, or every one that sends the request. A
   *   request that one allowed method sends may run. A call that matches no method may run only when nothing at all
   *   is restricted: no permission is set, and every method is exposed.
   */
  mayRun(matches: readonly McpMethod[]): boolean;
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
  const isNameAllowed = matchAny(allowedMethods ?? []);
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
  return {
    allowedMethods: methods.filter((method) => allowed.has(method)),
    refusedMethods: methods.filter((method) => !allowed.has(method)),
    mayRun: (matches) =>
      matches.length === 0 ? isUnrestricted : matches.some((method) => allowed.has(method)),
  };
}

/**
 * Combines the permissions the server was generated with and those it was started with. What it was started with wins,
 * but its blocked patterns are added: a restriction never undoes another.
 */
export function mergePermissions(configured: MethodPermissions, own: MethodPermissions): MethodPermissions {
  const blockedMethods = [...(configured.blockedMethods ?? []), ...(own.blockedMethods ?? [])];
  return {
    ...configured,
    ...own,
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
      .filter((pattern) => !methods.some(({ name }) => new RegExp(pattern).test(name)))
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
function countEdits(from: string, to: string): number {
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

/** Compiles the patterns once into a test of one name. */
function matchAny(patterns: readonly string[]): (name: string) => boolean {
  const expressions = patterns.map((pattern) => new RegExp(pattern));
  return (name) => expressions.some((expression) => expression.test(name));
}
