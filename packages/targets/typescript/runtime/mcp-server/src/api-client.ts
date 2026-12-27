import type { LoggingLevel } from '@modelcontextprotocol/sdk/types.js';
import type { Logger } from 'pino';

import type { ClientOption } from './caller';
import {
  ApiClient,
  clientHeaders,
  clientOptions,
  clientVariables,
  requiredVariables,
  unsuppliedOptions,
} from './server-settings';
import type { TokenWatch } from './token-watch';

/** How much the SDK's client logs. */
type ClientLogLevel = NonNullable<ApiClient['logLevel']>;

/**
 * The client's level for each MCP one. The client has fewer, so `notice`, which leaves out `info`, is its next one up,
 * and everything above `error` is `error`.
 */
const clientLogLevels: Record<LoggingLevel, ClientLogLevel> = {
  debug: 'debug',
  info: 'info',
  notice: 'warn',
  warning: 'warn',
  error: 'error',
  critical: 'error',
  alert: 'error',
  emergency: 'error',
};

/** Where an HTTP caller gives its credentials: in the headers of each request, or on the page of a sign-in. */
export type CredentialPlace = 'headers' | 'page';

/** Says that the API client cannot be created, and what to do about it. Its message never holds a variable's value. */
export class ApiClientError extends Error {}

/** How a user of the page fills in what was left empty there. The assistant asks for a sign-in only when it adds the server. */
const signInRemedy =
  'Remove this server from your assistant, add it again, and fill that in when you sign in again.';

/** Creates the API client when it is first needed, so that the server starts without any credential. */
export class ApiClientSource {
  private client: ApiClient | undefined;
  private logLevel: ClientLogLevel | undefined;

  /**
   * @param logger the server's logger, which the client's log lines go to.
   * @param isDebug whether the client logs everything. Otherwise its own environment variable or default decides.
   * @param given the options an HTTP caller gave, by name. They go to this client and nowhere else.
   * @param tokenWatch told how the API answers, when that caller sent a token of its own.
   * @param credentialPlace where that caller gives its credentials.
   */
  constructor(
    private readonly logger: Logger,
    isDebug: boolean,
    private readonly given?: ReadonlyMap<string, string>,
    readonly tokenWatch?: TokenWatch,
    private readonly credentialPlace: CredentialPlace = 'headers',
  ) {
    this.logLevel = isDebug ? 'debug' : undefined;
  }

  /** The options an HTTP caller gave. */
  get callerOptions(): readonly ClientOption[] {
    return clientOptions.filter(({ name }) => this.given?.has(name) === true);
  }

  /**
   * Gives the client, the same one every time. Its options come from the environment, except what an HTTP caller gave.
   * When that is any credential, the environment gives none.
   *
   * @throws ApiClientError when the environment lacks something the client needs.
   */
  getClient(): ApiClient {
    this.client ??= this.createClient();
    return this.client;
  }

  /**
   * Says what the user of a page left empty at the sign-in, for a call that the client could not send: some methods need a
   * credential that others do not. The client's own words name its options, which that user cannot set.
   */
  get signInAdvice(): string | undefined {
    if (this.given === undefined || this.credentialPlace !== 'page') {
      return undefined;
    }
    const empty = clientOptions
      .filter(
        ({ name, isCredential, callerHeader }) =>
          isCredential && callerHeader !== null && !this.given?.has(name),
      )
      .map(({ name }) => name);
    return empty.length === 0 ?
        undefined
      : `At the sign-in, ${empty.join(' and ')} was left empty. If this call needs it: ${signInRemedy}`;
  }

  /** Sets how much the client logs, from now on. */
  setLogLevel(level: LoggingLevel): void {
    this.logLevel = clientLogLevels[level];
    if (this.client !== undefined) {
      this.client.logLevel = this.logLevel;
    }
  }

  private createClient(): ApiClient {
    const given = this.given ?? new Map<string, string>();
    const isSigned = clientOptions.some(({ name, isCredential }) => isCredential && given.has(name));
    const withheld = clientOptions.filter(
      // One that the environment does not set keeps its default, which is no secret of whoever runs the server.
      ({ name, isCredential, variable }) =>
        isSigned && isCredential && !given.has(name) && variable !== null && isSet(variable),
    );
    const place = this.given === undefined ? 'environment' : this.credentialPlace;
    checkOptions({ given, withheld, place });
    // The client decides what it logs, so this logger lets every line through.
    const logger = this.logger.child({}, { level: 'debug' });
    try {
      return new ApiClient({
        // Not left out, or the client would read them from the environment.
        ...Object.fromEntries(withheld.map(({ name }) => [name, null])),
        ...Object.fromEntries(given),
        defaultHeaders: clientHeaders,
        logLevel: this.logLevel,
        ...(this.tokenWatch === undefined ? {} : { fetch: this.tokenWatch.fetch }),
        // Not the default, `console`: some of its methods write to stdout, which carries the protocol.
        logger: {
          error: (message, ...details) => logger.error({ details }, message),
          warn: (message, ...details) => logger.warn({ details }, message),
          info: (message, ...details) => logger.info({ details }, message),
          debug: (message, ...details) => logger.debug({ details }, message),
        },
      });
    } catch {
      // The cause is not repeated, because its message may quote a value.
      throw new ApiClientError(
        `The API client cannot be created from this server's environment. Check the values of ${clientVariables.join(', ')}, then restart the server.`,
      );
    }
  }
}

/** Whether the environment has a value for a variable. */
function isSet(variable: string): boolean {
  return (process.env[variable] ?? '').trim() !== '';
}

/** Where the options of a client come from. */
interface OptionSources {
  /** The options an HTTP caller gave. */
  given: ReadonlyMap<string, string>;
  /** The credentials it did not give, which are not taken from the environment either. */
  withheld: readonly ClientOption[];
  /** Where whoever calls gives its credentials. */
  place: CredentialPlace | 'environment';
}

/** Refuses options that lack what the client needs, before the client does so in terms of its own code. */
function checkOptions({ given, withheld, place }: OptionSources): void {
  if (place === 'page') {
    checkSignIn(given);
  }
  const ungiven = withheld.flatMap(({ callerHeader, isRequired }) =>
    isRequired ? (callerHeader ?? []) : [],
  );
  if (ungiven.length > 0) {
    throw new ApiClientError(
      `The API client also needs ${ungiven.join(' and ')}. A request with a credential of its own must bring every one, because none of the server's is used then.`,
    );
  }
  const isSettled = (name: string): boolean =>
    given.has(name) || withheld.some((option) => option.name === name);
  const missing = requiredVariables.filter((variable) => {
    const readers = clientOptions.filter((option) => option.variable === variable);
    const isGiven = readers.length > 0 && readers.every(({ name }) => isSettled(name));
    return !isGiven && !isSet(variable);
  });
  if (missing.length > 0) {
    throw new ApiClientError(
      `The API client needs ${missing.join(' and ')}, which this server's environment does not set. ${describeRemedy(missing, place)}`,
    );
  }
  const unsupplied = unsuppliedOptions.filter((name) => !isSettled(name));
  if (unsupplied.length > 0) {
    throw new ApiClientError(
      `The API client needs ${unsupplied.join(' and ')}, which this server has no environment variable for. Ask the maker of this server to add one, or use the SDK itself.`,
    );
  }
}

/** Refuses a sign-in without a credential that the client needs. One that the server's environment has is not used for it. */
function checkSignIn(given: ReadonlyMap<string, string>): void {
  const missing = clientOptions
    .filter(({ name, variable, callerHeader, isRequired }) => {
      const isNeeded =
        variable === null ?
          unsuppliedOptions.includes(name)
          // One with a default is needed only when the environment sets it, because that value is withheld.
        : requiredVariables.includes(variable) || isSet(variable);
      return isRequired && callerHeader !== null && isNeeded && !given.has(name);
    })
    .map(({ name }) => name);
  if (missing.length > 0) {
    throw new ApiClientError(
      `The API client needs ${missing.join(' and ')}, which was not given at the sign-in. ${signInRemedy}`,
    );
  }
}

/** Says how the variables that are missing can be given. */
function describeRemedy(missing: readonly string[], place: OptionSources['place']): string {
  if (place === 'page') {
    return 'Ask whoever runs the server to set it.';
  }
  const headers = clientOptions.flatMap(({ variable, callerHeader }) =>
    variable !== null && missing.includes(variable) ? (callerHeader ?? []) : [],
  );
  if (place === 'environment') {
    return 'Set it where the server is configured, usually under "env" in the MCP client\'s settings, then restart the server.';
  }
  return headers.length === 0 ?
      'Ask whoever runs the server to set it.'
    : `Send ${headers.join(' and ')} with each request, or ask whoever runs the server to set it.`;
}
