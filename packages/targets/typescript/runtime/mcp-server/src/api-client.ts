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

/** Says that the API client cannot be created, and what to do about it. Its message never holds a variable's value. */
export class ApiClientError extends Error {}

/** Creates the API client when it is first needed, so that the server starts without any credential. */
export class ApiClientSource {
  private client: ApiClient | undefined;
  private logLevel: ClientLogLevel | undefined;

  /**
   * @param logger the server's logger, which the client's log lines go to.
   * @param isDebug whether the client logs everything. Otherwise its own environment variable or default decides.
   * @param given the options an HTTP caller gave, by name. They go to this client and nowhere else.
   * @param tokenWatch told how the API answers, when that caller sent a token of its own.
   */
  constructor(
    private readonly logger: Logger,
    isDebug: boolean,
    private readonly given?: ReadonlyMap<string, string>,
    readonly tokenWatch?: TokenWatch,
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
    checkOptions({ given, withheld, isOverHttp: this.given !== undefined });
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
  isOverHttp: boolean;
}

/** Refuses options that lack what the client needs, before the client does so in terms of its own code. */
function checkOptions({ given, withheld, isOverHttp }: OptionSources): void {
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
      `The API client needs ${missing.join(' and ')}, which this server's environment does not set. ${describeRemedy(missing, isOverHttp)}`,
    );
  }
  const unsupplied = unsuppliedOptions.filter((name) => !isSettled(name));
  if (unsupplied.length > 0) {
    throw new ApiClientError(
      `The API client needs ${unsupplied.join(' and ')}, which this server has no environment variable for. Ask the maker of this server to add one, or use the SDK itself.`,
    );
  }
}

/** Says how the variables that are missing can be given. */
function describeRemedy(missing: readonly string[], isOverHttp: boolean): string {
  const headers = clientOptions.flatMap(({ variable, callerHeader }) =>
    variable !== null && missing.includes(variable) ? (callerHeader ?? []) : [],
  );
  if (!isOverHttp) {
    return 'Set it where the server is configured, usually under "env" in the MCP client\'s settings, then restart the server.';
  }
  return headers.length === 0 ?
      'Ask whoever runs the server to set it.'
    : `Send ${headers.join(' and ')} with each request, or ask whoever runs the server to set it.`;
}
