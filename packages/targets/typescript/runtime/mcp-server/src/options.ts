import { isatty } from 'node:tty';

import yargs from 'yargs';

import type { MethodPermissions } from './methods-resolver';

/** The two kinds of tool the server has: running code, and searching the documentation. */
export type ToolKind = 'code' | 'docs';

/** How the server was asked to run. */
export interface ServerOptions {
  /** The tools to offer, in the order they are listed; empty when every one is turned off. */
  tools: readonly ToolKind[];
  /** How clients reach the server. */
  transport: 'stdio' | 'http';
  /** The port the HTTP transport listens on. */
  port: number;
  /** The Unix socket the HTTP transport listens on, in place of the port. */
  socket: string | undefined;
  /** Which SDK methods submitted code may call. A permission no flag sets is left out. */
  permissions: MethodPermissions;
  /** A directory of further documentation to search. */
  docsDir: string | undefined;
  /** A file whose text replaces the server's instructions. */
  customInstructionsPath: string | undefined;
  /** Whether an HTTP client's headers may set environment values and narrow the permissions. */
  areClientHeaderOverridesAllowed: boolean;
  /** Whether debug messages are logged. */
  isDebug: boolean;
  /** How log lines are written. */
  logFormat: 'json' | 'pretty';
}

/** The file descriptor of stderr, where the log is written. */
const standardError = 2;

const toolKinds: readonly ToolKind[] = ['code', 'docs'];

/** The value `--tools` once took to load tools on demand, which the two tools made unnecessary. */
const dynamicTools = 'dynamic';

/**
 * Reads the server's options from its command line and from the environment, where every flag has a variable:
 * `--docs-dir` is `MCP_SERVER_DOCS_DIR`. A flag wins over its variable.
 *
 * Flags and values of older servers are accepted, so an existing client configuration still starts the server; one
 * that no longer has an effect is noted.
 *
 * @param args the arguments after the script's name.
 * @param note receives one line for each argument that has no effect. It must not write to stdout.
 * @throws Error naming the flag whose value cannot be used.
 */
export function readCommandLine(
  args: readonly string[],
  note: (text: string) => void = (text) => console.error(text),
): ServerOptions {
  const flags = parseFlags(args);
  noteLocalOnly(
    'code-execution-mode',
    flags.codeExecutionMode,
    'stainless-sandbox',
    'Code runs locally.',
    note,
  );
  noteLocalOnly(
    'docs-search-mode',
    flags.docsSearchMode,
    'stainless-api',
    'Docs are searched locally.',
    note,
  );
  if (flags.stainlessApiKey !== undefined) {
    note('--stainless-api-key has no effect: the server uses no hosted service.');
  }
  for (const [name, value] of [
    ['client', flags.client],
    ['capability', flags.capability],
  ] as const) {
    if (value !== undefined) {
      note(`--${name} has no effect: the tools are the same for every client.`);
    }
  }
  return {
    tools: selectToolKinds(
      readRequestedTools(flags.tools, note),
      readToolKinds('no-tools', flags.noTools ?? []),
    ),
    transport: flags.transport,
    port: readPort(flags.port),
    socket: flags.socket,
    permissions: {
      ...(flags.codeAllowHttpGets === undefined ? {} : { allowHttpGets: flags.codeAllowHttpGets }),
      ...readPatterns('allowedMethods', 'code-allowed-methods', flags.codeAllowedMethods),
      ...readPatterns('blockedMethods', 'code-blocked-methods', flags.codeBlockedMethods),
    },
    docsDir: flags.docsDir,
    customInstructionsPath: flags.customInstructionsPath,
    areClientHeaderOverridesAllowed: flags.clientHeaderOverrides && !flags.noClientHeaderOverrides,
    isDebug: flags.debug,
    logFormat: flags.logFormat ?? (isatty(standardError) ? 'pretty' : 'json'),
  };
}

/**
 * Applies an HTTP request's `tools` and `no_tools` query parameters to the server's options. A query can only take
 * tools away: one the operator turned off stays off.
 *
 * @throws Error naming the parameter whose value cannot be used.
 */
export function applyQueryOptions(options: ServerOptions, query: URLSearchParams): ServerOptions {
  const requested = query.has('tools') ? readToolKinds('tools', query.getAll('tools')) : toolKinds;
  const selected = selectToolKinds(requested, readToolKinds('no_tools', query.getAll('no_tools')));
  return { ...options, tools: options.tools.filter((kind) => selected.includes(kind)) };
}

/** The flags as yargs gives them, before their values are checked. */
interface ParsedFlags {
  tools?: string[] | undefined;
  noTools?: string[] | undefined;
  transport: ServerOptions['transport'];
  port: number;
  socket?: string | undefined;
  codeAllowHttpGets?: boolean | undefined;
  codeAllowedMethods?: string[] | undefined;
  codeBlockedMethods?: string[] | undefined;
  codeExecutionMode: string;
  docsSearchMode: string;
  docsDir?: string | undefined;
  customInstructionsPath?: string | undefined;
  clientHeaderOverrides: boolean;
  noClientHeaderOverrides: boolean;
  debug: boolean;
  logFormat?: ServerOptions['logFormat'] | undefined;
  stainlessApiKey?: string | undefined;
  client?: string | undefined;
  capability?: string[] | undefined;
}

/** Parses the arguments and the `MCP_SERVER_` variables. Unknown flags are ignored. */
function parseFlags(args: readonly string[]): ParsedFlags {
  return (
    yargs([...args])
      .env('MCP_SERVER')
      // `--no-tools` takes values of its own, so yargs must not read `--no-x` as "x is false".
      .parserConfiguration({ 'boolean-negation': false })
      .option('tools', {
        type: 'string',
        array: true,
        describe: 'The tools to offer: code, docs. Both by default.',
      })
      .option('no-tools', {
        type: 'string',
        array: true,
        describe: 'The tools to leave out: code, docs',
      })
      .option('transport', {
        choices: ['stdio', 'http'] as const,
        default: 'stdio' as const,
        describe: 'How clients reach the server',
      })
      .option('port', {
        type: 'number',
        default: 3000,
        describe: 'The port to listen on, with the http transport',
      })
      .option('socket', {
        type: 'string',
        describe: 'The Unix socket to listen on instead of a port, with the http transport',
      })
      .option('code-allow-http-gets', {
        type: 'boolean',
        describe: 'Let code call every SDK method that sends a GET',
      })
      .option('code-allowed-methods', {
        type: 'string',
        array: true,
        describe: 'Regular expressions of the SDK methods code may call, such as ^users\\.list$',
      })
      .option('code-blocked-methods', {
        type: 'string',
        array: true,
        describe: 'Regular expressions of the SDK methods code may never call',
      })
      .option('code-execution-mode', {
        type: 'string',
        default: 'local',
        describe: 'Where code runs: local',
      })
      .option('docs-search-mode', {
        type: 'string',
        default: 'local',
        describe: 'Where documentation is searched: local',
      })
      .option('docs-dir', {
        type: 'string',
        describe: 'A directory of further documentation to search',
      })
      .option('custom-instructions-path', {
        type: 'string',
        describe: "A file whose text replaces the server's instructions",
      })
      .option('client-header-overrides', {
        type: 'boolean',
        default: true,
        describe: "Let an HTTP client's headers set environment values and narrow the permissions",
      })
      .option('no-client-header-overrides', {
        type: 'boolean',
        default: false,
        describe: 'Ignore those headers. Use it for a server the public can reach.',
      })
      .option('debug', { type: 'boolean', default: false, describe: 'Log debug messages' })
      .option('log-format', {
        choices: ['json', 'pretty'] as const,
        describe: 'How log lines are written. json by default, pretty in a terminal.',
      })
      .option('stainless-api-key', { type: 'string', hidden: true })
      .option('client', { type: 'string', hidden: true })
      .option('capability', { type: 'string', array: true, hidden: true })
      .fail((message, error) => {
        throw error ?? new Error(message);
      })
      .parseSync()
  );
}

/** Notes the one hosted value a mode flag once took, and refuses any other but `local`. */
function noteLocalOnly(
  flag: string,
  mode: string,
  hostedMode: string,
  localBehaviour: string,
  note: (text: string) => void,
): void {
  if (mode === hostedMode) {
    note(`--${flag}=${hostedMode} has no effect: the hosted service is not used. ${localBehaviour}`);
  } else if (mode !== 'local') {
    throw new Error(`--${flag}: "${mode}" is not a mode; use local`);
  }
}

/** Reads `--tools`, noting the retired `dynamic`; both tools when nothing else is asked for. */
function readRequestedTools(
  values: readonly string[] | undefined,
  note: (text: string) => void,
): readonly ToolKind[] {
  const names = splitNames(values ?? []);
  if (names.includes(dynamicTools)) {
    note(`--tools=${dynamicTools} has no effect: the code tool reaches every method.`);
  }
  const requested = names.filter((name) => name !== dynamicTools);
  return requested.length === 0 ? toolKinds : readToolKinds('tools', requested);
}

/** Reads tool names, separate or joined with commas. */
function readToolKinds(source: string, values: readonly string[]): ToolKind[] {
  return splitNames(values).map((name) => {
    const kind = toolKinds.find((candidate) => candidate === name);
    if (kind === undefined) {
      throw new Error(`${source}: "${name}" is not a tool; use ${toolKinds.join(' or ')}`);
    }
    return kind;
  });
}

function splitNames(values: readonly string[]): string[] {
  return values.flatMap((value) => value.split(',')).filter((name) => name !== '');
}

/** Keeps the requested tools that are not left out, in one order whatever order they were asked for in. */
function selectToolKinds(requested: readonly ToolKind[], leftOut: readonly ToolKind[]): readonly ToolKind[] {
  return toolKinds.filter((kind) => requested.includes(kind) && !leftOut.includes(kind));
}

/** Reads a list of method patterns, checking each now rather than at the first tool call. */
function readPatterns(
  permission: 'allowedMethods' | 'blockedMethods',
  flag: string,
  patterns: readonly string[] | undefined,
): MethodPermissions {
  if (patterns === undefined) {
    return {};
  }
  for (const pattern of patterns) {
    try {
      new RegExp(pattern);
    } catch {
      throw new Error(`--${flag}: "${pattern}" is not a regular expression`);
    }
  }
  return { [permission]: patterns };
}

function readPort(port: number): number {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('--port: the port must be a whole number from 0 to 65535');
  }
  return port;
}
