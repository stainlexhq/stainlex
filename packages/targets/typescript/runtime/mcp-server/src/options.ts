import { availableParallelism } from 'node:os';
import { isatty } from 'node:tty';

import yargs from 'yargs';

import type { ToolFilter } from './endpoint-tools';
import { isLoopback } from './http-guard';
import type { MethodPermissions } from './methods-resolver';

/** The kinds of tool the server has: running code, searching the documentation, and one tool for each method. */
export type ToolKind = 'code' | 'docs' | 'endpoints';

/** How the server was asked to run. */
export interface ServerOptions {
  /** The tools to offer, in the order they are listed; empty when every one is turned off. */
  tools: readonly ToolKind[];
  /** Which of the tools for each method to offer. Each filter must let a tool through. */
  toolFilters: readonly ToolFilter[];
  /** How clients reach the server. */
  transport: 'stdio' | 'http';
  /** The port the HTTP transport listens on. */
  port: number;
  /** The name or address the HTTP transport listens on. */
  host: string;
  /** The Unix socket the HTTP transport listens on, in place of the port. */
  socket: string | undefined;
  /** The URL clients reach the HTTP transport at, without a slash at its end. */
  publicUrl: string | undefined;
  /** The origins whose pages may use the HTTP transport from a browser. */
  allowedOrigins: readonly string[];
  /** How many programs of submitted code run at once. */
  maxCodeRuns: number;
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

const toolKinds: readonly ToolKind[] = ['code', 'docs', 'endpoints'];

/** The tools that are offered unless the options say otherwise. */
const defaultTools: readonly ToolKind[] = ['code', 'docs'];

/** The value that names every kind of tool. It is the only one that brings the tools for each method. */
const allTools = 'all';

/** The value `--tools` once took to load tools on demand, which the two tools made unnecessary. */
const dynamicTools = 'dynamic';

/** The start of the environment variable every flag has: `--docs-dir` is `MCP_SERVER_DOCS_DIR`. */
const variablePrefix = 'MCP_SERVER_';

/** How a flag's value is read: `switch` is true or false, and `list` is one or more values. */
interface FlagDefinition {
  kind: 'switch' | 'text' | 'list';
  /** A second name for the flag and its variable. */
  alias?: string;
  /** The flag's line in `--help`. A flag without one is of an older server: accepted, noted and not shown. */
  describe?: string;
}

const flagDefinitions = {
  tools: {
    kind: 'list',
    describe: 'The tools to offer: code, docs. Both by default. With all, also one tool for each API method.',
  },
  'no-tools': { kind: 'list', describe: 'The tools to leave out: code, docs' },
  resource: {
    kind: 'list',
    describe: 'With --tools=all: only the methods of these resources, such as users',
  },
  'no-resource': { kind: 'list', describe: 'With --tools=all: no method of these resources' },
  operation: {
    kind: 'list',
    describe: 'With --tools=all: only the methods that read, or only those that write',
  },
  'no-operation': { kind: 'list', describe: 'With --tools=all: no method that reads, or none that writes' },
  tag: { kind: 'list', describe: 'With --tools=all: only the methods with one of these tags' },
  'no-tag': { kind: 'list', describe: 'With --tools=all: no method with one of these tags' },
  tool: { kind: 'list', describe: 'With --tools=all: only the methods whose tools have these names' },
  'no-tool': { kind: 'list', describe: 'With --tools=all: no method whose tool has one of these names' },
  transport: { kind: 'text', describe: 'How clients reach the server: stdio (default) or http' },
  port: { kind: 'text', describe: 'The port to listen on, with the http transport. 3000 by default.' },
  host: {
    kind: 'text',
    describe:
      'The address to listen on, with the http transport. 127.0.0.1 by default, which only this machine can reach.',
  },
  socket: {
    kind: 'text',
    describe: 'The Unix socket to listen on instead of a port, with the http transport',
  },
  'public-url': {
    kind: 'text',
    describe:
      'The URL clients reach the http transport at, such as https://mcp.example.com. Needed when it has a name other than localhost.',
  },
  'allowed-origins': {
    kind: 'list',
    describe:
      'The origins of web pages that may use the http transport, such as https://app.example.com. None by default.',
  },
  'code-allow-http-gets': {
    kind: 'switch',
    alias: 'allow-http-gets',
    describe: 'Let code call every SDK method that sends a GET; false leaves only the allowed methods',
  },
  'code-allowed-methods': {
    kind: 'list',
    alias: 'allowed-methods',
    describe:
      'Regular expressions of the SDK methods code may call, such as ^users\\.list$, besides every GET when those are allowed, here or in the configuration this server was generated with. Add --code-allow-http-gets=false to allow these methods alone.',
  },
  'code-blocked-methods': {
    kind: 'list',
    alias: 'blocked-methods',
    describe: 'Regular expressions of further SDK methods code may never call',
  },
  'code-execution-mode': { kind: 'text', describe: 'Where code runs: local' },
  'max-code-runs': {
    kind: 'text',
    describe:
      'How many programs of submitted code run at once. By default as many as the machine has processors, 8 at most.',
  },
  'docs-search-mode': { kind: 'text', describe: 'Where documentation is searched: local' },
  'docs-dir': {
    kind: 'text',
    describe:
      'A directory of further documentation to search. Folders named node_modules or starting with a dot are left out.',
  },
  'custom-instructions-path': {
    kind: 'text',
    describe: "A file whose text replaces the server's instructions",
  },
  'client-header-overrides': {
    kind: 'switch',
    describe: "Let an HTTP client's headers set environment values and narrow the permissions",
  },
  'no-client-header-overrides': {
    kind: 'switch',
    describe: 'Refuse requests with those headers. Use it for a server the public can reach.',
  },
  debug: { kind: 'switch', describe: 'Log debug messages' },
  'log-format': {
    kind: 'text',
    describe: 'How log lines are written: json (default) or pretty (default in a terminal)',
  },
  'stainless-api-key': { kind: 'text' },
  client: { kind: 'text' },
  capability: { kind: 'list' },
} as const satisfies Record<string, FlagDefinition>;

type FlagName = keyof typeof flagDefinitions;

const flagNames = Object.keys(flagDefinitions) as FlagName[];

/** The flags yargs adds, and the names it keeps for itself. */
const parserNames = ['help', 'version', '_', '$0'];

/** What the tools for each method are filtered by. Each has a flag, and a `--no-` one that leaves tools out. */
const filterKinds = ['resource', 'operation', 'tag', 'tool'] as const;

/** The values one flag was given in one place, and what to call that place in a message. */
interface GivenValues {
  source: string;
  values: readonly string[];
}

/** The flags that were given, each on the command line, in the environment, or both. */
interface GivenFlags {
  commandLine: ReadonlyMap<FlagName, GivenValues>;
  environment: ReadonlyMap<FlagName, GivenValues>;
}

/**
 * Reads the server's options from its command line and from the environment, where every flag has a variable:
 * `--docs-dir` is `MCP_SERVER_DOCS_DIR`. A flag wins over its variable, but what either blocks or leaves out stays so.
 * An empty variable is one that is not set.
 *
 * Flags and values of older servers are accepted, so an existing client configuration still starts the server; one
 * that no longer has an effect is noted.
 *
 * @param args the arguments after the script's name.
 * @param note receives one line for each argument that has no effect. It must not write to stdout.
 * @throws Error naming the flag or variable whose value cannot be used.
 */
export function readCommandLine(
  args: readonly string[],
  note: (text: string) => void = (text) => console.error(text),
): ServerOptions {
  const flags: GivenFlags = { commandLine: readArguments(args, note), environment: readEnvironment() };
  noteUnknownVariables(note);
  noteRetiredFlags(flags, note);
  noteLocalOnly(flags, 'code-execution-mode', 'stainless-sandbox', 'Code runs locally.', note);
  noteLocalOnly(flags, 'docs-search-mode', 'stainless-api', 'Docs are searched locally.', note);
  const transport = readChoice(flags, 'transport', ['stdio', 'http']) ?? 'stdio';
  if (transport === 'http') {
    refuseTwoPlaces(flags);
  }
  const selected = selectToolKinds(
    readRequestedTools(flags, note),
    readEverywhere(flags, 'no-tools').flatMap(readToolKinds),
  );
  const filters = readFilters(flags);
  const tools = leaveCodeOut(selected, filters, readFirst(flags, 'tools')?.values);
  noteFilters(filters, selected, tools, note);
  return {
    tools,
    toolFilters: tools.includes('endpoints') ? filters : [],
    transport,
    port: readPort(flags),
    host: readText(flags, 'host') ?? '127.0.0.1',
    socket: readText(flags, 'socket'),
    publicUrl: readPublicUrl(flags),
    allowedOrigins: readOrigins(flags),
    maxCodeRuns: readMaxCodeRuns(flags),
    permissions: readPermissions(flags),
    docsDir: readText(flags, 'docs-dir'),
    customInstructionsPath: readText(flags, 'custom-instructions-path'),
    areClientHeaderOverridesAllowed:
      (readSwitch(flags, 'client-header-overrides') ?? true) &&
      !(readSwitch(flags, 'no-client-header-overrides') ?? false),
    isDebug: readSwitch(flags, 'debug') ?? false,
    logFormat:
      readChoice(flags, 'log-format', ['json', 'pretty']) ?? (isatty(standardError) ? 'pretty' : 'json'),
  };
}

/**
 * Applies an HTTP request's query to the server's options: `tools`, `no_tools` and the filters, such as `resource` and
 * `no_resource`. A query can only take tools away: one the operator turned off or filtered out stays so. A filter is
 * refused when there is nothing to filter, because the client would then reach more than it asked for. For the same
 * reason one leaves the code tool out, unless `tools` names it.
 *
 * @throws Error naming the parameter whose value cannot be used.
 */
export function applyQueryOptions(options: ServerOptions, query: URLSearchParams): ServerOptions {
  const readValues = (source: string): GivenValues => ({
    source,
    values: requireValues(source, query.getAll(source)),
  });
  const readParameter = (source: string): ToolKind[] => readToolKinds(readValues(source));
  const requested = query.has('tools') ? readParameter('tools') : toolKinds;
  const leftOut = query.has('no_tools') ? readParameter('no_tools') : [];
  const selected = selectToolKinds(requested, leftOut);
  const tools = options.tools.filter((kind) => selected.includes(kind));
  const filters = filterKinds.flatMap((kind) =>
    [kind, `no_${kind}`]
      .filter((name) => query.has(name))
      .map((name) => toFilter(kind, name !== kind, readValues(name))),
  );
  const [unused] = filters;
  if (unused !== undefined && !tools.includes('endpoints')) {
    throw new Error(
      `${unused.source}: this server cannot filter by it, as it has no tool for each method here; use tools or no_tools`,
    );
  }
  return {
    ...options,
    tools: leaveCodeOut(tools, filters, query.getAll('tools')),
    toolFilters: [...options.toolFilters, ...filters],
  };
}

/**
 * Leaves the code tool out when tools are filtered and it was not asked for by its own name. Code can call any method, so
 * who filters some out must not find that the model can still reach them.
 */
function leaveCodeOut(
  tools: readonly ToolKind[],
  filters: readonly ToolFilter[],
  requested: readonly string[] = [],
): readonly ToolKind[] {
  const isKept = filters.length === 0 || splitNames(requested).includes('code');
  return isKept ? tools : tools.filter((kind) => kind !== 'code');
}

/** Parses the command line, noting what it does not know and leaving every value as the text it was given as. */
function readArguments(args: readonly string[], note: (text: string) => void): Map<FlagName, GivenValues> {
  const parser = yargs([...args]).parserConfiguration({
    // `--no-tools` takes values of its own, so yargs must not read `--no-x` as "x is false".
    'boolean-negation': false,
    'camel-case-expansion': false,
    'dot-notation': false,
    'short-option-groups': false,
    'strip-aliased': true,
  });
  for (const name of flagNames) {
    const { kind, alias, describe }: FlagDefinition = flagDefinitions[name];
    parser.option(name, {
      type: 'string',
      array: kind === 'list',
      alias: alias ?? [],
      describe,
      hidden: describe === undefined,
    });
  }
  const parsed = parser
    .fail((message, error) => {
      throw error ?? new Error(message);
    })
    .parseSync() as Record<string, unknown>;
  noteUnknownFlags(parsed, note);
  const given = new Map<FlagName, GivenValues>();
  for (const name of flagNames) {
    const value = parsed[name];
    if (value !== undefined) {
      const values = (Array.isArray(value) ? value : [value]).map(String);
      const source = `--${name}`;
      const { kind, describe }: FlagDefinition = flagDefinitions[name];
      // A switch alone, `--debug`, turns it on.
      const isSwitchAlone =
        kind === 'switch' && !hasEmptyValue(args, name) && values.every((text) => text === '');
      // A flag of an older server has no effect, with a value or without.
      const isRetired = describe === undefined;
      // Two answers to one question are refused where the answer is read.
      const isRepeated = kind !== 'list' && values.length > 1;
      const checked =
        isRetired || isRepeated ? values
        : isSwitchAlone ? ['true']
        : requireValues(source, values);
      given.set(name, { source, values: checked });
    }
  }
  return given;
}

/** Reads each flag's variable. One that is empty or blank is not set, as `${NAME:-}` leaves it in a Compose file. */
function readEnvironment(): Map<FlagName, GivenValues> {
  const given = new Map<FlagName, GivenValues>();
  for (const name of flagNames) {
    const set = toVariableNames(name).flatMap((source) => {
      const value = process.env[source];
      return value === undefined || value.trim() === '' ? [] : [{ source, value }];
    });
    if (set.length > 0) {
      given.set(name, {
        source: set.map(({ source }) => source).join(' and '),
        values: set.map(({ value }) => value),
      });
    }
  }
  return given;
}

/** Notes every flag the server does not have, and values that follow none. A value may be a secret: only names are said. */
function noteUnknownFlags(parsed: Readonly<Record<string, unknown>>, note: (text: string) => void): void {
  const known: readonly string[] = [...flagNames, ...parserNames];
  for (const text of Object.keys(parsed).filter((candidate) => !known.includes(candidate))) {
    // `--api-key:value` is one name to the parser, so only what can be a name is said.
    const name = /^[\w-]{0,40}/.exec(text)?.[0] ?? '';
    note(describeUnknown(`${name.length === 1 ? '-' : '--'}${name}`));
  }
  if (Array.isArray(parsed['_']) && parsed['_'].length > 0) {
    note('The command line has a value that belongs to no flag; it has no effect.');
  }
}

/** Notes every variable that looks like one of the server's and is not. */
function noteUnknownVariables(note: (text: string) => void): void {
  const known = flagNames.flatMap(toVariableNames);
  for (const variable of Object.keys(process.env).sort()) {
    if (variable.startsWith(variablePrefix) && !known.includes(variable)) {
      note(describeUnknown(variable));
    }
  }
}

function describeUnknown(source: string): string {
  return `${source} has no effect: the server has no such option.`;
}

/** Reads the filters of the tools for each method. */
function readFilters(flags: GivenFlags): readonly ToolFilter[] {
  return filterKinds.flatMap((kind) => {
    const included = readFirst(flags, kind);
    return [
      ...(included === undefined ? [] : [toFilter(kind, false, included)]),
      ...readEverywhere(flags, `no-${kind}`).map((given) => toFilter(kind, true, given)),
    ];
  });
}

/** Notes what the filters do to the code tool, and those that have nothing to choose from. */
function noteFilters(
  filters: readonly ToolFilter[],
  selected: readonly ToolKind[],
  tools: readonly ToolKind[],
  note: (text: string) => void,
): void {
  if (!tools.includes('endpoints')) {
    for (const { source } of filters) {
      note(`${source} has nothing to choose from without --tools=all.`);
    }
  }
  const limits =
    'To block methods for good, use --code-allow-http-gets, --code-allowed-methods and --code-blocked-methods.';
  if (selected.includes('code') && !tools.includes('code')) {
    note(
      `The execute tool is left out, because code could still call the methods that the filters leave out. Name it to have both, as in --tools=all,code. ${limits}`,
    );
  } else if (filters.length > 0 && tools.includes('code')) {
    note(`The execute tool can still call the methods that the filters leave out. ${limits}`);
  }
}

function toFilter(
  kind: ToolFilter['kind'],
  isExclusion: boolean,
  { source, values }: GivenValues,
): ToolFilter {
  const names = splitNames(values);
  if (names.length === 0) {
    throw new Error(`${source}: the option needs a value`);
  }
  if (kind === 'operation' && names.some((name) => name !== 'read' && name !== 'write')) {
    throw new Error(`${source}: use read or write`);
  }
  return { kind, isExclusion, values: names, source };
}

/** Lists a flag's variables: that of its name, and that of its second name. */
function toVariableNames(flag: FlagName): string[] {
  const { alias }: FlagDefinition = flagDefinitions[flag];
  return [flag, ...(alias === undefined ? [] : [alias])].map(toVariableName);
}

function toVariableName(flag: string): string {
  return `${variablePrefix}${flag.toUpperCase().replaceAll('-', '_')}`;
}

/** Refuses values that came out empty: what was meant, perhaps a restriction, cannot be known. */
function requireValues(source: string, values: readonly string[]): readonly string[] {
  if (values.length === 0 || values.some((value) => value.trim() === '')) {
    throw new Error(`${source}: the option needs a value`);
  }
  return values;
}

/** Whether a flag was written with `=` and nothing after it, which yargs reads as the flag alone. */
function hasEmptyValue(args: readonly string[], name: FlagName): boolean {
  const { alias }: FlagDefinition = flagDefinitions[name];
  return args.some((arg) => arg.trimEnd() === `--${name}=` || arg.trimEnd() === `--${alias ?? name}=`);
}

/** Gives a flag's values from the command line, or else from its variable. */
function readFirst({ commandLine, environment }: GivenFlags, name: FlagName): GivenValues | undefined {
  return commandLine.get(name) ?? environment.get(name);
}

/** Gives a restricting flag's values from both places, so that neither undoes the other. */
function readEverywhere({ commandLine, environment }: GivenFlags, name: FlagName): GivenValues[] {
  return [environment.get(name), commandLine.get(name)].filter((given) => given !== undefined);
}

function readText(flags: GivenFlags, name: FlagName): string | undefined {
  const given = readFirst(flags, name);
  if (given !== undefined && given.values.length > 1) {
    throw new Error(`${given.source}: it takes one value`);
  }
  return given?.values[0];
}

/** Reads a switch. Any other word is refused: guessing could turn a restriction off. */
function readSwitch(flags: GivenFlags, name: FlagName): boolean | undefined {
  const text = readText(flags, name)?.trim().toLowerCase();
  if (text === undefined || text === 'true' || text === 'false') {
    return text === undefined ? undefined : text === 'true';
  }
  throw new Error(`${sourceOf(flags, name)}: use true or false`);
}

function readChoice<Choice extends string>(
  flags: GivenFlags,
  name: FlagName,
  choices: readonly Choice[],
): Choice | undefined {
  const text = readText(flags, name);
  const choice = choices.find((candidate) => candidate === text);
  if (text !== undefined && choice === undefined) {
    throw new Error(`${sourceOf(flags, name)}: use ${choices.join(' or ')}`);
  }
  return choice;
}

function readPort(flags: GivenFlags): number {
  const text = readText(flags, 'port') ?? '3000';
  const port = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (Number.isNaN(port) || port > 65535) {
    const cause =
      text.startsWith('tcp://') ?
        '. Kubernetes sets this variable for a Service named mcp-server: rename the Service, set enableServiceLinks: false on the pod, or pass --port'
      : '';
    throw new Error(`${sourceOf(flags, 'port')}: the port must be a whole number from 0 to 65535${cause}`);
  }
  return port;
}

/** Refuses a port or an address beside a socket: the server listens in one place, so the other would have no effect. */
function refuseTwoPlaces(flags: GivenFlags): void {
  const given = (['port', 'host'] as const).filter((name) => readFirst(flags, name) !== undefined);
  if (given.length > 0 && readFirst(flags, 'socket') !== undefined) {
    throw new Error(
      `${sourceOf(flags, 'socket')}: the server listens on the socket alone, so leave out ${given.map((name) => sourceOf(flags, name)).join(' and ')}`,
    );
  }
}

/** Reads how many programs run at once: as many as there are processors, unless the operator says otherwise. */
function readMaxCodeRuns(flags: GivenFlags): number {
  const text = readText(flags, 'max-code-runs');
  if (text !== undefined && !/^[1-9]\d{0,3}$/.test(text)) {
    throw new Error(`${sourceOf(flags, 'max-code-runs')}: use a whole number from 1 to 9999`);
  }
  return text === undefined ? Math.min(Math.max(availableParallelism(), 1), 8) : Number(text);
}

/** Reads the server's own address. What it is sent there are credentials, so it must be https beyond this machine. */
function readPublicUrl(flags: GivenFlags): string | undefined {
  const text = readText(flags, 'public-url');
  if (text === undefined) {
    return undefined;
  }
  const url = readPlainUrl(text);
  const isLocal = url?.hostname === 'localhost' || isLoopback(url?.hostname.replace(/^\[|\]$/g, '') ?? '');
  if (url === undefined || (url.protocol === 'http:' && !isLocal)) {
    throw new Error(
      `${sourceOf(flags, 'public-url')}: use an https URL without a user, a query or a fragment, such as https://mcp.example.com. Only localhost may have http.`,
    );
  }
  return url.href.replace(/\/+$/, '');
}

/** Reads the allowed origins, each written as a browser sends it. */
function readOrigins(flags: GivenFlags): readonly string[] {
  return splitNames(readFirst(flags, 'allowed-origins')?.values ?? []).map((text) => {
    const url = readPlainUrl(text);
    if (url?.pathname !== '/') {
      throw new Error(
        `${sourceOf(flags, 'allowed-origins')}: use origins without a path, such as https://app.example.com`,
      );
    }
    return url.origin;
  });
}

/** Reads a URL of the web that names a place and nothing else. */
function readPlainUrl(text: string): URL | undefined {
  const url = URL.canParse(text) ? new URL(text) : undefined;
  const isPlain =
    url !== undefined &&
    /^https?:$/.test(url.protocol) &&
    `${url.username}${url.password}${url.search}${url.hash}` === '';
  return isPlain ? url : undefined;
}

function sourceOf(flags: GivenFlags, name: FlagName): string {
  return readFirst(flags, name)?.source ?? `--${name}`;
}

/** Reads what submitted code may call, each permission left out when nothing sets it. */
function readPermissions(flags: GivenFlags): MethodPermissions {
  const allowHttpGets = readSwitch(flags, 'code-allow-http-gets');
  const allowed = readFirst(flags, 'code-allowed-methods');
  const blocked = readEverywhere(flags, 'code-blocked-methods').flatMap(readPatterns);
  return {
    ...(allowHttpGets === undefined ? {} : { allowHttpGets }),
    ...(allowed === undefined ? {} : { allowedMethods: readPatterns(allowed) }),
    ...(blocked.length === 0 ? {} : { blockedMethods: blocked }),
  };
}

/** Reads a list of method patterns, checking each now rather than at the first tool call. */
function readPatterns({ source, values }: GivenValues): readonly string[] {
  for (const [index, pattern] of values.entries()) {
    try {
      new RegExp(pattern);
    } catch {
      throw new Error(`${source}: value ${index + 1} is not a regular expression`);
    }
  }
  return values;
}

/** Notes the flags of older servers that no longer do anything, never repeating a value: one of them is a secret. */
function noteRetiredFlags(flags: GivenFlags, note: (text: string) => void): void {
  for (const [name, reason] of [
    ['stainless-api-key', 'the server uses no hosted service.'],
    ['client', 'the tools are the same for every client.'],
    ['capability', 'the tools are the same for every client.'],
  ] as const) {
    if (readFirst(flags, name) !== undefined) {
      note(`${sourceOf(flags, name)} has no effect: ${reason}`);
    }
  }
}

/** Notes the one hosted value a mode flag once took, and refuses any other but `local`. */
function noteLocalOnly(
  flags: GivenFlags,
  name: FlagName,
  hostedMode: string,
  localBehaviour: string,
  note: (text: string) => void,
): void {
  const mode = readText(flags, name) ?? 'local';
  if (mode === hostedMode) {
    note(
      `${sourceOf(flags, name)}=${hostedMode} has no effect: the hosted service is not used. ${localBehaviour}`,
    );
  } else if (mode !== 'local') {
    throw new Error(`${sourceOf(flags, name)}: use local`);
  }
}

/** Reads the tools asked for, noting the retired `dynamic`; the default ones when nothing else is asked for. */
function readRequestedTools(flags: GivenFlags, note: (text: string) => void): readonly ToolKind[] {
  const given = readFirst(flags, 'tools');
  if (given === undefined) {
    return defaultTools;
  }
  const names = splitNames(given.values);
  if (names.includes(dynamicTools)) {
    note(`${given.source}=${dynamicTools} has no effect: the code tool reaches every method.`);
  }
  const requested = names.filter((name) => name !== dynamicTools);
  return requested.length === 0 ? defaultTools : readToolKinds({ source: given.source, values: requested });
}

/** Reads names of kinds of tools, separate or joined with commas. */
function readToolKinds({ source, values }: GivenValues): ToolKind[] {
  return splitNames(values).flatMap((name) => {
    const kinds = name === allTools ? toolKinds : defaultTools.filter((kind) => kind === name);
    if (kinds.length === 0) {
      throw new Error(`${source}: use ${allTools}, ${defaultTools.join(' or ')}`);
    }
    return kinds;
  });
}

function splitNames(values: readonly string[]): string[] {
  return values
    .flatMap((value) => value.split(','))
    .map((name) => name.trim())
    .filter((name) => name !== '');
}

/** Keeps the requested tools that are not left out, in one order whatever order they were asked for in. */
function selectToolKinds(requested: readonly ToolKind[], leftOut: readonly ToolKind[]): readonly ToolKind[] {
  return toolKinds.filter((kind) => requested.includes(kind) && !leftOut.includes(kind));
}
