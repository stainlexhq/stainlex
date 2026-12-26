import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { HttpRefusal } from './http-refusal.js';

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
  /** Whether the two settings headers count. Otherwise a request with either is refused. */
  areSettingsAllowed: boolean;
  /** The names of the SDK's methods, which the patterns of the permissions match. */
  methodNames: readonly string[];
}

/** What one request says of who calls. It is used for that request only and kept nowhere. */
export interface Caller {
  /** The values of the client's options that the caller gave, by name. */
  options: ReadonlyMap<string, string>;
  /** Whether one of them may be a credential. No credential of the server is used then. */
  isSigned: boolean;
  /** Whether one of them is a credential of the API, so that the caller counts as signed in. */
  isSignedIn: boolean;
  /**
   * Tells callers apart while their calls run: those with other credentials, and those without any by their address. It
   * is a keyed hash, so no credential can be read from it.
   */
  identity: string;
  /** The variables that have no effect, by name. */
  droppedVariables: readonly string[];
}

/** The headers of a request, each with every value it was sent with. */
export type RequestHeaders = IncomingMessage['headersDistinct'];

/** What the name of a variable says when it holds a credential. */
const credentialNamePattern = /key|token|secret|passw|credential|auth|signature|private/i;

/** The key of the hashes that tell callers apart. It ends with the process, as they do. */
const identityKey = randomBytes(32);

/**
 * Reads who calls from the headers of a request.
 *
 * What cannot be read refuses the request. Ignored, a credential would leave the caller with the server's own, and a
 * limit would leave it with more than it asked for.
 *
 * @param address where the request comes from.
 * @throws HttpRefusal saying which header to correct, never what it holds.
 */
export function readCaller(headers: RequestHeaders, rules: CallerRules, address = ''): Caller {
  const { options: known } = rules;
  const options = new Map<string, string>();
  const setOption = (name: string, value: string): void => {
    if ((options.get(name) ?? value) !== value) {
      throw new HttpRefusal(400, `The request gives ${name} twice, with two values. Send it once.`);
    }
    options.set(name, value);
  };
  refuseSettings(headers, rules);
  for (const [name, value] of [...readAuthorization(headers, rules), ...readOptionHeaders(headers, known)]) {
    setOption(name, value);
  }
  const droppedVariables: string[] = [];
  for (const [variable, value] of readVariables(headers, rules.settingsHeaders.environment)) {
    const taken = selectOptions(variable, known);
    if (taken.length === 0) {
      droppedVariables.push(variable);
    }
    for (const { name } of taken) {
      setOption(name, value);
    }
  }
  const credentials = known.filter(({ name, isCredential }) => isCredential && options.has(name));
  if (credentials.length === 0 && droppedVariables.some((name) => credentialNamePattern.test(name))) {
    throw new HttpRefusal(
      401,
      `The ${rules.settingsHeaders.environment} header has a variable that looks like a credential, and no caller can set it, so the call would be made without it. This server takes ${describeCredentials(rules)}.`,
    );
  }
  return {
    options,
    isSigned: credentials.length > 0,
    isSignedIn: credentials.some(({ callerHeader }) => callerHeader !== null),
    identity: toIdentity(
      credentials.map(({ name }) => [name, options.get(name) ?? '']),
      address,
    ),
    droppedVariables,
  };
}

/** Makes what tells one caller from another, of its credentials or else of its address. */
function toIdentity(credentials: ReadonlyArray<readonly [string, string]>, address: string): string {
  return createHmac('sha256', identityKey)
    .update(JSON.stringify(credentials.length === 0 ? address : credentials))
    .digest('hex');
}

/** Refuses the two settings headers when they are turned off. Ignored, a call would run without what they ask for. */
function refuseSettings(
  headers: RequestHeaders,
  { areSettingsAllowed, settingsHeaders: { environment, permissions } }: CallerRules,
): void {
  const sent = [environment, permissions].filter((name) => headers[name] !== undefined);
  if (!areSettingsAllowed && sent.length > 0) {
    throw new HttpRefusal(
      400,
      `This server does not take the ${sent.join(' and ')} header. Leave it out, and send a credential in a header of its own.`,
    );
  }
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

/** A text in JSON, and the colon after it when it is a name. */
const jsonTextPattern = /"(?:[^"\\]|\\.)*"(\s*:)?/g;

/**
 * Reads a header that holds a JSON object without further objects in it; nothing when it was not sent. An object that has
 * a name twice is refused, because JSON keeps only the last of the two, and the first may be a limit.
 */
export function readObject(
  headers: RequestHeaders,
  name: string,
): ReadonlyArray<[string, unknown]> | undefined {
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
  const entries = Object.entries(value);
  const names = [...text.matchAll(jsonTextPattern)].filter(([, colon]) => colon !== undefined);
  if (names.length !== entries.length) {
    throw new HttpRefusal(400, `The ${name} header must have each name once, and no object in another.`);
  }
  return entries;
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
