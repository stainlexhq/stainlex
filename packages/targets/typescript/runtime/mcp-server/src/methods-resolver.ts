/** One SDK method that code run by the code tool may call. */
export interface SdkMethod {
  /** How code calls it, for example `client.users.messages.list`. */
  callName: string;
  /** Its dotted name, which permission patterns match, for example `users.messages.list`. */
  name: string;
  /** The HTTP method it sends, in lower case. */
  httpMethod: string;
  /** The path it sends the request to, with its parameters in braces, for example `/users/{user_id}/messages`. */
  httpPath: string;
}

/** Which SDK methods the code tool may call. Unset, every method may be called. */
export interface MethodPermissions {
  /** Allow every method that sends a GET. */
  allowHttpGets?: boolean | undefined;
  /** Regular expressions; a method whose dotted name one of them matches is allowed. */
  allowedMethods?: readonly string[] | undefined;
  /** Regular expressions; a method whose dotted name one of them matches is never allowed. */
  blockedMethods?: readonly string[] | undefined;
}

/**
 * Lists the methods the permissions allow: the GET methods when they are allowed, and those an allowed pattern
 * matches, or every method when neither is set; then less those a blocked pattern matches.
 *
 * Patterns are not anchored: `list` matches `users.list` and `lists.create`. Write `^users\.list$` for one method.
 */
export function allowedMethodsForCodeTool(
  methods: readonly SdkMethod[],
  { allowHttpGets = false, allowedMethods, blockedMethods = [] }: MethodPermissions,
): SdkMethod[] {
  const isEveryMethodAllowed = !allowHttpGets && allowedMethods === undefined;
  const isAllowed = matchAny(allowedMethods ?? []);
  const isBlocked = matchAny(blockedMethods);
  return methods.filter(
    (method) =>
      (isEveryMethodAllowed || (allowHttpGets && method.httpMethod === 'get') || isAllowed(method.name)) &&
      !isBlocked(method.name),
  );
}

/** Lists the methods the permissions do not allow, in the same order. */
export function blockedMethodsForCodeTool(
  methods: readonly SdkMethod[],
  permissions: MethodPermissions,
): SdkMethod[] {
  const allowed = new Set(allowedMethodsForCodeTool(methods, permissions));
  return methods.filter((method) => !allowed.has(method));
}

/** Compiles the patterns once into a test of one name. */
function matchAny(patterns: readonly string[]): (name: string) => boolean {
  const expressions = patterns.map((pattern) => new RegExp(pattern));
  return (name) => expressions.some((expression) => expression.test(name));
}
