/**
 * What the compiled files of a generated MCP server export, as the suites that load them read it. The templates
 * cannot be imported: their packages are installed only beside a generated server (stack decisions v8, S21).
 */

/** One filter of the tools for each method, `ToolFilter` in `runtime/mcp-server/src/endpoint-tools.ts`. */
export interface IMcpToolFilter {
  readonly kind: string;
  readonly isExclusion: boolean;
  readonly values: readonly string[];
  readonly source: string;
}

/** The server's options, `ServerOptions` in `runtime/mcp-server/src/options.ts`. */
export interface IMcpServerOptions {
  readonly tools: readonly string[];
  readonly toolFilters: readonly IMcpToolFilter[];
  readonly transport: string;
  readonly port: number;
  readonly host: string;
  readonly socket: string | undefined;
  readonly publicUrl: string | undefined;
  readonly allowedOrigins: readonly string[];
  readonly maxCodeRuns: number;
  readonly permissions: Readonly<Record<string, boolean | readonly string[]>>;
  readonly docsDir: string | undefined;
  readonly customInstructionsPath: string | undefined;
  readonly areClientHeaderOverridesAllowed: boolean;
  readonly isDebug: boolean;
  readonly logFormat: string;
}

/** `dist/options.js`, and `dist/tool-selection.js`, which reads the query of a request. */
export interface IMcpOptionsModule {
  readCommandLine(args: readonly string[], note?: (text: string) => void): IMcpServerOptions;
  applyQueryOptions(options: IMcpServerOptions, query: URLSearchParams): IMcpServerOptions;
}

/** An entry of the server's method table, `McpMethod` in `runtime/mcp-server/src/methods-resolver.ts`. */
export interface IMcpMethod {
  readonly callName: string;
  readonly name: string;
  readonly httpMethod: string;
  readonly httpPath: string;
  readonly isExposed: boolean;
}

/** `dist/methods-resolver.js`. */
export interface IMcpMethodsResolverModule {
  mergePermissions(
    configured: IMcpServerOptions['permissions'],
    own: IMcpServerOptions['permissions'],
  ): IMcpServerOptions['permissions'];
  createCallPolicy(
    methods: readonly IMcpMethod[],
    permissions: IMcpServerOptions['permissions'],
  ): { readonly allowedMethods: readonly IMcpMethod[] };
}

/** The part of a pino logger the suite calls. */
export interface IMcpLogger {
  info(fields: Readonly<Record<string, object | string>>, message: string): void;
  debug(message: string): void;
  child(bindings: Readonly<Record<string, object | string>>): IMcpLogger;
}

/** `dist/logger.js`. */
export interface IMcpLoggerModule {
  createLogger(
    options: Pick<IMcpServerOptions, 'isDebug' | 'logFormat'> & {
      readonly credentialNames?: readonly string[];
    },
    destination: { write(text: string): void },
  ): IMcpLogger;
}

/** The part of a generated SDK's client the suite reads. */
export interface IMcpApiClient {
  readonly logLevel: string | undefined;
  get(path: string): Promise<object>;
}

/** `dist/api-client.js`. */
export interface IMcpApiClientModule {
  ApiClientSource: new (
    logger: IMcpLogger,
    isDebug: boolean,
  ) => {
    getClient(): IMcpApiClient;
    setLogLevel(level: string): void;
  };
}
