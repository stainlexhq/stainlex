import type { LoggingLevel } from '@modelcontextprotocol/sdk/types.js';
import type { Logger } from 'pino';

import {
  ApiClient,
  clientHeaders,
  clientVariables,
  requiredVariables,
  unsuppliedOptions,
} from './server-settings';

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
   */
  constructor(
    private readonly logger: Logger,
    isDebug: boolean,
  ) {
    this.logLevel = isDebug ? 'debug' : undefined;
  }

  /**
   * Gives the client, the same one every time. Its options come from the environment.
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
    checkEnvironment();
    // The client decides what it logs, so this logger lets every line through.
    const logger = this.logger.child({}, { level: 'debug' });
    try {
      return new ApiClient({
        defaultHeaders: clientHeaders,
        logLevel: this.logLevel,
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

/** Refuses an environment without what the client needs, before the client does so in terms of its own code. */
function checkEnvironment(): void {
  const missing = requiredVariables.filter((name) => (process.env[name] ?? '').trim() === '');
  if (missing.length > 0) {
    throw new ApiClientError(
      `The API client needs ${missing.join(' and ')}, which this server's environment does not set. Set it where the server is configured, usually under "env" in the MCP client's settings, then restart the server.`,
    );
  }
  if (unsuppliedOptions.length > 0) {
    throw new ApiClientError(
      `The API client needs ${unsuppliedOptions.join(' and ')}, which this server has no environment variable for. Ask the maker of this server to add one, or use the SDK itself.`,
    );
  }
}
