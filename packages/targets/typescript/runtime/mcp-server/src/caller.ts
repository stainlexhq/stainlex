import type { IncomingMessage } from 'node:http';
import { Script } from 'node:vm';

import { HttpRefusal } from './http-refusal.js';
import type { MethodPermissions } from './methods-resolver.js';

/** One option of the API client, and what a caller of the HTTP transport can do with it. */
export interface ClientOption {
  /** Its name, as the client's constructor takes it. */
  name: string;
  /** The environment variable the client reads it from, if any. */
  variable: string | null;
  /** The request header a caller gives it in. Only an option that is part of a credential has one. */
  callerHeader: string | null;
  /** The header the client sends it to the API in, if it does. */
  sentHeader: string | null;
  /** Whether it may hold a credential, or is read from a variable that may. */
  isCredential: boolean;
  /** Whether the client needs it. */
  isRequired: boolean;
  /**
   * What happens to a value that a caller gives for its variable. It is `dropped` when it has a say in where requests
   * go, and `refused` when the server cannot put it in place of its own.
   */
  callerVariable: 'taken' | 'refused' | 'dropped';
}

/** Which options an `Authorization` header fills; `null` for a scheme that the API does not have. */
export interface AuthorizationOptions {
  bearer: string | null;
  basic: { username: string; password: string } | null;
}

/** The two headers in which a caller gives settings. */
export interface SettingsHeaders {
  /** A JSON object of environment variables of the API client. */
  environment: string;
  /** A JSON object of the permissions the caller limits itself to. */
  permissions: string;
}

/** What a caller can send, and what of it counts. */
export interface CallerRules {
  options: readonly ClientOption[];
  authorization: AuthorizationOptions;
  settingsHeaders: SettingsHeaders;
  /** Whether the two settings headers count. Otherwise they are not read. */
  areSettingsAllowed: boolean;
  /** The names of the SDK's methods, which the patterns of the permissions match. */
  methodNames: readonly string[];
}

/** What one request says of who calls. It is used for that request only and kept nowhere. */
export interface Caller {
  /** The values of the client's options that the caller gave, by name. */
  options: ReadonlyMap<string, string>;
  /** Whether one of them is a credential. No credential of the server is used then. */
  isSigned: boolean;
  /** What the caller limits itself to, if it does. */
  permissions: MethodPermissions | undefined;
  /** The variables that have no effect, by name. */
  droppedVariables: readonly string[];
}

/** The headers of a request, each with every value it was sent with. */
type RequestHeaders = IncomingMessage['headersDistinct'];

/** How long the patterns of one list may take, in milliseconds. */
const patternLimitMilliseconds = 200;

/** How many patterns a list may have. */
const patternLimit = 50;

/**
 * Reads who calls from the headers of a request.
 *
 * What cannot be read refuses the request. Ignored, a credential would leave the caller with the server's own, and a
 * limit would leave it with more than it asked for.
 *
 * @throws HttpRefusal saying which header to correct, never what it holds.
 */
export function readCaller(headers: RequestHeaders, rules: CallerRules): Caller {
  const { options: known, settingsHeaders, areSettingsAllowed } = rules;
  const options = new Map<string, string>();
  const setOption = (name: string, value: string): void => {
    if ((options.get(name) ?? value) !== value) {
      throw new HttpRefusal(400, `The request gives ${name} twice, with two values. Send it once.`);
    }
    options.set(name, value);
  };
  for (const [name, value] of [...readAuthorization(headers, rules), ...readOptionHeaders(headers, known)]) {
    setOption(name, value);
  }
  const droppedVariables: string[] = [];
  const variables = areSettingsAllowed ? readVariables(headers, settingsHeaders.environment) : [];
  for (const [variable, value] of variables) {
    const taken = selectOptions(variable, known);
    if (taken.length === 0) {
      droppedVariables.push(variable);
    }
    for (const { name } of taken) {
      setOption(name, value);
    }
  }
  return {
    options,
    isSigned: known.some(({ name, isCredential }) => isCredential && options.has(name)),
    permissions:
      areSettingsAllowed ?
        readPermissions(headers, settingsHeaders.permissions, rules.methodNames)
      : undefined,
    droppedVariables,
  };
}

/** Names every way a caller can send a credential, for a message. */
export function describeCredentials({ options, authorization }: CallerRules): string {
  const ways = [
    ...(authorization.bearer === null ? [] : ['Authorization: Bearer']),
    ...(authorization.basic === null ? [] : ['Authorization: Basic']),
    ...options.flatMap(({ callerHeader }) => callerHeader ?? []),
  ];
  return ways.length === 0 ? 'no credential' : ways.join(' or ');
}

/** Gives the one value of a header; nothing when it was not sent. */
function readHeader(headers: RequestHeaders, name: string, status: number): string | undefined {
  const values = headers[name];
  if (values === undefined) {
    return undefined;
  }
  const [value = ''] = values;
  if (values.length !== 1 || value.trim() === '') {
    throw new HttpRefusal(status, `The ${name} header must be sent once and not be empty.`);
  }
  return value.trim();
}

/** Reads the options that have a header of their own. */
function readOptionHeaders(
  headers: RequestHeaders,
  known: readonly ClientOption[],
): ReadonlyArray<readonly [string, string]> {
  return known.flatMap(({ name, callerHeader }) => {
    const value = callerHeader === null ? undefined : readHeader(headers, callerHeader, 401);
    return value === undefined ? [] : [[name, value] as const];
  });
}

/** Reads the options that the `Authorization` header fills. */
function readAuthorization(
  headers: RequestHeaders,
  rules: CallerRules,
): ReadonlyArray<readonly [string, string]> {
  const header = readHeader(headers, 'authorization', 401);
  if (header === undefined) {
    return [];
  }
  const { bearer, basic } = rules.authorization;
  const [, scheme = '', value = ''] = /^(\S+) +(\S+)$/.exec(header) ?? [];
  if (bearer !== null && scheme.toLowerCase() === 'bearer') {
    return [[bearer, value]];
  }
  if (basic !== null && scheme.toLowerCase() === 'basic') {
    const [username, password] = readBasicPair(value);
    return [
      [basic.username, username],
      [basic.password, password],
    ];
  }
  throw new HttpRefusal(
    401,
    `The Authorization header cannot be used. This server takes ${describeCredentials(rules)}.`,
  );
}

/** Splits the value of basic credentials into the user name and the password, one of which may be empty. */
function readBasicPair(value: string): [string, string] {
  const pair = /^[\w+/-]+={0,2}$/.test(value) ? Buffer.from(value, 'base64').toString('utf8') : '';
  const colon = pair.indexOf(':');
  if (colon === -1 || pair === ':') {
    throw new HttpRefusal(
      401,
      'The Authorization header is not valid. After Basic comes the base64 form of a user name, a colon and a password.',
    );
  }
  return [pair.slice(0, colon), pair.slice(colon + 1)];
}

/** Reads a header that holds a JSON object; nothing when it was not sent. */
function readObject(headers: RequestHeaders, name: string): ReadonlyArray<[string, unknown]> | undefined {
  const text = readHeader(headers, name, 400);
  if (text === undefined) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Refused below, without the parser's message, which quotes the text.
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpRefusal(400, `The ${name} header must hold a JSON object.`);
  }
  return Object.entries(value);
}

/** Reads the environment variables a caller gives. */
function readVariables(headers: RequestHeaders, name: string): ReadonlyArray<[string, string]> {
  return (readObject(headers, name) ?? []).map(([variable, value]) => {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new HttpRefusal(400, `The ${name} header must give each variable as text that is not empty.`);
    }
    return [variable, value.trim()];
  });
}

/** Lists the options that a caller's variable sets: none when no option has it, or it is not one to change. */
function selectOptions(variable: string, known: readonly ClientOption[]): readonly ClientOption[] {
  const options = known.filter((option) => option.variable === variable);
  if (options.some(({ callerVariable }) => callerVariable === 'dropped')) {
    return [];
  }
  if (options.some(({ callerVariable }) => callerVariable === 'refused')) {
    throw new HttpRefusal(
      400,
      `${variable} cannot be set for one request, because it becomes part of the path or the body of a call. Leave it out, and give it in the code.`,
    );
  }
  return options;
}

/** The keys of the permissions header, spelled as in the configuration the server is generated with. */
const permissionKeys = ['allow_http_gets', 'allowed_methods', 'blocked_methods'];

/** Reads what a caller limits itself to. Its patterns become the names they match. */
function readPermissions(
  headers: RequestHeaders,
  header: string,
  methodNames: readonly string[],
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
  const readNames = (key: string): readonly string[][] | undefined =>
    given.has(key) ? matchPatterns(given.get(key), methodNames, `${key} in the ${header} header`) : undefined;
  const allowedMethods = readNames('allowed_methods');
  const blockedMethods = readNames('blocked_methods');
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

/** Lists the names each pattern matches. It runs in a context of its own, because only there can it be stopped. */
const matchScript = new Script(`{
  const { patterns, names } = JSON.parse(input);
  JSON.stringify(patterns.map((pattern) => {
    const expression = new RegExp(pattern);
    return names.filter((name) => expression.test(name));
  }));
}`);

/**
 * Gives the names that each pattern of a caller matches. A pattern can be written so that it takes for ever, which would
 * stop the server for everyone, so the time is limited.
 */
function matchPatterns(patterns: unknown, names: readonly string[], source: string): string[][] {
  if (
    !Array.isArray(patterns) ||
    patterns.length > patternLimit ||
    patterns.some((pattern) => typeof pattern !== 'string' || pattern.trim() === '')
  ) {
    throw new HttpRefusal(
      400,
      `${source} must be a list of at most ${patternLimit} regular expressions, none of them empty.`,
    );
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
      `${source} has a value that is not a regular expression, or one that takes too long. Write simple ones, such as ^users\\.list$.`,
    );
  }
}

/** Writes the pattern that matches one name and no other. */
function toExactPattern(name: string): string {
  return `^${name.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}$`;
}
