/**
 * What the compiled files of a generated MCP server export, as the suites that load them read it. The templates
 * cannot be imported: their packages are installed only beside a generated server (stack decisions v8, S21).
 */

/** The server's options, `ServerOptions` in `runtime/mcp-server/src/options.ts`. */
export interface IMcpServerOptions {
  readonly tools: readonly string[];
  readonly transport: string;
  readonly port: number;
  readonly socket: string | undefined;
  readonly permissions: Readonly<Record<string, boolean | readonly string[]>>;
  readonly docsDir: string | undefined;
  readonly customInstructionsPath: string | undefined;
  readonly areClientHeaderOverridesAllowed: boolean;
  readonly isDebug: boolean;
  readonly logFormat: string;
}

/** `dist/options.js`. */
export interface IMcpOptionsModule {
  readCommandLine(args: readonly string[], note?: (text: string) => void): IMcpServerOptions;
  applyQueryOptions(options: IMcpServerOptions, query: URLSearchParams): IMcpServerOptions;
}

/** The part of a pino logger the suite calls. */
export interface IMcpLogger {
  info(fields: Readonly<Record<string, string>>, message: string): void;
  debug(message: string): void;
}

/** `dist/logger.js`. */
export interface IMcpLoggerModule {
  createLogger(
    options: Pick<IMcpServerOptions, 'isDebug' | 'logFormat'>,
    destination: { write(text: string): void },
  ): IMcpLogger;
}
