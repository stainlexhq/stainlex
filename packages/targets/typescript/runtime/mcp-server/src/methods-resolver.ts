import { createRequestJudge, groupByTemplate, isReadableTemplate, readPath } from './request-templates.js';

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
   * methods' templates segment by segment, both decoded. A template counts unless another that matches is narrower, which
   * is narrower in some segment and wider in none: `/users/export` is the method that has it, not `/users/{id}`. Every
   * template that counts must be allowed, because servers disagree on which of them they choose: `/users/me/delete` is
   * both `/users/{id}/delete` and `/users/me/{action}`. Two methods with one template are one request: a block of either
   * stops it, but a method that is only hidden or left out does not stop it while the other is allowed.
   *
   * A request no template matches may be sent only when nothing at all is restricted: no permission is set, and every
   * method is exposed. A path with a `..` segment, or another part that servers disagree on, is always refused.
   *
   * The path must match as it is sent, where an encoded slash belongs to its segment, as an ID may hold one. Some servers
   * decode it before they choose a method, and some ignore a final slash or the case, so when the path read in one of
   * those ways is another method's, that method must be allowed too.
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
 * What a blocked pattern matches is then taken away, with every method that sends the same request, and a method that is not exposed is refused whatever the
 * permissions say. So is one whose path template no request can be matched to, such as one that is not valid
 * percent-encoding.
 *
 * Patterns are not anchored: `list` matches `users.list` and `lists.create`. Write `^users\.list$` for one method.
 */
export function createCallPolicy(methods: readonly McpMethod[], permissions: MethodPermissions): CallPolicy {
  const { allowHttpGets, allowedMethods, blockedMethods = [] } = permissions;
  const permitted = new Set(listPermittedMethods(methods, permissions));
  const isNameBlocked = matchAny(blockedMethods);
  const templates = groupByTemplate(methods);
  const allowed = new Set(
    templates
      .filter(({ methods: senders }) => !senders.some(({ name }) => isNameBlocked(name)))
      .flatMap(({ methods: senders }) => senders.filter((method) => permitted.has(method))),
  );
  const isUnrestricted =
    allowHttpGets === undefined &&
    allowedMethods === undefined &&
    blockedMethods.length === 0 &&
    methods.every(({ isExposed }) => isExposed);
  const judge = createRequestJudge(templates, (template) =>
    template.methods.some((method) => allowed.has(method)),
  );
  return {
    allowedMethods: methods.filter((method) => allowed.has(method)),
    refusedMethods: methods.filter((method) => !allowed.has(method)),
    mayRun: (httpMethod, path): boolean => {
      const segments = readPath(path);
      return segments !== undefined && (isUnrestricted || judge(httpMethod, segments) === 'allowed');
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
 * Limits a policy to what one caller asks for. A call must be allowed by both, so whatever the caller asks for, it never
 * gets more than the policy allows.
 */
export function narrowPolicy(
  policy: CallPolicy,
  methods: readonly McpMethod[],
  asked: MethodPermissions,
): CallPolicy {
  const own = createCallPolicy(methods, asked);
  const ownAllowed = new Set(own.allowedMethods);
  const allowed = new Set(policy.allowedMethods.filter((method) => ownAllowed.has(method)));
  return {
    allowedMethods: methods.filter((method) => allowed.has(method)),
    refusedMethods: methods.filter((method) => !allowed.has(method)),
    mayRun: (httpMethod, path): boolean => policy.mayRun(httpMethod, path) && own.mayRun(httpMethod, path),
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

/**
 * Describes, in one line, each method that is refused only because a blocked one sends the same request; nothing when
 * there is none. The server should print it when it starts, as no pattern names those methods.
 */
export function describeSharedRequests(
  methods: readonly McpMethod[],
  permissions: MethodPermissions,
): string[] {
  const permitted = new Set(listPermittedMethods(methods, permissions));
  const isNameBlocked = matchAny(permissions.blockedMethods ?? []);
  const stopped = groupByTemplate(methods).flatMap(({ methods: senders }) => {
    const blocked = senders.map(({ name }) => name).filter(isNameBlocked);
    return blocked.length === 0 ?
        []
      : senders
          .filter((method) => permitted.has(method))
          .map(({ name }) => `${name} (as ${blocked.join(' and ')})`);
  });
  return stopped.length === 0 ?
      []
    : [
        `Code cannot call these methods, because each sends the same request as a blocked one: ${stopped.join(', ')}. Add them to the blocked methods too, or change the patterns of --code-blocked-methods or of the configuration so that they match neither method.`,
      ];
}

/**
 * Describes, in one line, each method that the permissions allow and the policy never lets through; nothing when there is
 * none. Its request, read as some servers read it, is the request of a method that is refused: `/users/export` beside
 * `/users/export/`. The server should print it when it starts, as nothing else says why every call fails.
 */
export function describeUncallableMethods(policy: CallPolicy): string[] {
  const uncallable = policy.allowedMethods
    .filter((method) => !isCallable(policy, method))
    .map(({ name }) => name);
  return uncallable.length === 0 ?
      []
    : [
        `Code cannot call these methods although the permissions allow them, because some servers read the request of each as that of a method that is not allowed: ${uncallable.join(', ')}. Allow both methods, or block both.`,
      ];
}

/** Whether the policy lets a request of the method through, with ordinary values in its path. */
export function isCallable(policy: CallPolicy, { httpMethod, httpPath }: McpMethod): boolean {
  return policy.mayRun(httpMethod, httpPath.replace(/\{[^}]*\}/g, 'any-value'));
}

/** Lists the methods that the permissions allow by their own names, whatever other methods send the same request. */
function listPermittedMethods(
  methods: readonly McpMethod[],
  { allowHttpGets, allowedMethods, blockedMethods = [] }: MethodPermissions,
): McpMethod[] {
  const isEveryMethodAllowed = allowHttpGets === undefined && allowedMethods === undefined;
  const isNameAllowed = matchAny((allowedMethods ?? []).filter(isPattern));
  const isNameBlocked = matchAny(blockedMethods);
  return methods.filter(
    ({ name, httpMethod, httpPath, isExposed }) =>
      isExposed &&
      isReadableTemplate(httpPath) &&
      (isEveryMethodAllowed || (allowHttpGets === true && httpMethod === 'get') || isNameAllowed(name)) &&
      !isNameBlocked(name),
  );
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

/** Whether a pattern says anything. An empty one matches every name, which nobody who writes an allow list means. */
function isPattern(pattern: string): boolean {
  return pattern.trim() !== '';
}

/** Compiles the patterns once into a test of one name. */
function matchAny(patterns: readonly string[]): (name: string) => boolean {
  const expressions = patterns.map((pattern) => new RegExp(pattern));
  return (name) => expressions.some((expression) => expression.test(name));
}
