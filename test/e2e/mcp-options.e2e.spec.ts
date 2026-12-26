import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';
import { isatty } from 'node:tty';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { repositoryRoot, resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type {
  IMcpLoggerModule,
  IMcpMethod,
  IMcpMethodsResolverModule,
  IMcpOptionsModule,
  IMcpServerOptions,
} from './interfaces/i-mcp-server-modules.js';
import { listFiles } from '../support/tree-manifest.mts';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  isMcpInstallSkipped,
  mcpSdkOutputPath,
  mcpServerPath,
} from './mcp-server-support.js';

/**
 * The generated MCP server's flags, environment variables, query options and logger (F31, D193, M9 task 744), run from
 * the compiled package: the files import yargs and pino, which are installed only beside a generated server.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-options');
const serverDirectory = join(scratchRoot, mcpSdkOutputPath, mcpServerPath);

/** The flags of Stainless's latest generated server (M9 design appendix E-5, E-6), each with a value it accepts. */
const stainlessFlags: ReadonlyArray<readonly [string, string, Partial<IMcpServerOptions>]> = [
  ['code-allow-http-gets', 'true', { permissions: { allowHttpGets: true } }],
  ['code-allowed-methods', '^users\\.', { permissions: { allowedMethods: ['^users\\.'] } }],
  ['code-blocked-methods', 'delete', { permissions: { blockedMethods: ['delete'] } }],
  ['code-execution-mode', 'local', {}],
  ['custom-instructions-path', 'a.md', { customInstructionsPath: 'a.md' }],
  ['debug', 'true', { isDebug: true }],
  ['docs-dir', 'docs', { docsDir: 'docs' }],
  ['docs-search-mode', 'local', {}],
  ['log-format', 'pretty', { logFormat: 'pretty' }],
  ['no-tools', 'docs', { tools: ['code'] }],
  ['port', '8080', { port: 8080 }],
  ['socket', '/tmp/mcp.sock', { socket: '/tmp/mcp.sock' }],
  ['tools', 'docs', { tools: ['docs'] }],
  ['transport', 'http', { transport: 'http' }],
  ['client-header-overrides', 'false', { areClientHeaderOverridesAllowed: false }],
];

/** The tests of `--tools=all` and its filters. The module is loaded once the package is installed. */
function describeEndpointTools(loadModule: () => IMcpOptionsModule): void {
  /** Reads a command line, and gives what the server noted beside the options. */
  const readNoted = (...args: string[]): readonly [IMcpServerOptions, readonly string[]] => {
    const notices: string[] = [];
    return [loadModule().readCommandLine(args, (text) => notices.push(text)), notices];
  };
  const read = (...args: string[]): IMcpServerOptions => readNoted(...args)[0];

  it('offers a tool for each method with --tools=all alone, and reads the filters', () => {
    const [options, notices] = readNoted(
      '--tools=all',
      '--no-tools=code',
      '--resource=a,b',
      '--no-tag',
      'x',
      'y',
    );

    expect(options.tools).toEqual(['docs', 'endpoints']);
    expect(options.toolFilters).toEqual([
      { kind: 'resource', isExclusion: false, values: ['a', 'b'], source: '--resource' },
      { kind: 'tag', isExclusion: true, values: ['x', 'y'], source: '--no-tag' },
    ]);
    expect(notices).toEqual([]);
    expect(() => read('--tools=all', '--operation=secret-value')).toThrow(
      /^--operation: use read or write$/u,
    );
  });

  it('keeps an exclusion of the environment beside the one of the command line', () => {
    vi.stubEnv('MCP_SERVER_NO_TOOL', 'a');
    const { toolFilters } = read('--tools=all', '--no-tools=code', '--no-tool=b');

    expect(toolFilters.map(({ source, values }) => [source, ...values])).toEqual([
      ['MCP_SERVER_NO_TOOL', 'a'],
      ['--no-tool', 'b'],
    ]);
  });

  it('leaves the code tool out when a filter is given, and says so (R83)', () => {
    const [options, notices] = readNoted('--tools=all', '--no-tag=admin');

    expect(options.tools).toEqual(['docs', 'endpoints']);
    expect(notices).toEqual([
      expect.stringMatching(/execute tool is left out.*--tools=all,code.*--code-blocked-methods/u),
    ]);
  });

  it.each([['--tools=all,code'], ['--tools=all', '--tools=code']])(
    'keeps the code tool beside a filter when it is named, and says what it can reach: %s %s (R83)',
    (...args) => {
      const [options, notices] = readNoted(...args, '--no-tag=admin');

      expect(options.tools).toEqual(['code', 'docs', 'endpoints']);
      expect(notices).toEqual([expect.stringMatching(/execute tool can still call/u)]);
    },
  );

  it('leaves the code tool out for a filter of the environment, and for one with nothing to filter (R83)', () => {
    vi.stubEnv('MCP_SERVER_NO_RESOURCE', 'admin');

    expect(read('--tools=all').tools).toEqual(['docs', 'endpoints']);
    expect(read()).toMatchObject({ tools: ['docs'], toolFilters: [] });
    vi.stubEnv('MCP_SERVER_TOOLS', 'all,code');
    expect(read().tools).toEqual(['code', 'docs', 'endpoints']);
  });

  it('leaves the code tool out when a query filters, unless the query names it (R83)', () => {
    const narrow = (query: string): readonly string[] =>
      loadModule().applyQueryOptions(read('--tools=all'), new URLSearchParams(query)).tools;

    expect(narrow('')).toEqual(['code', 'docs', 'endpoints']);
    expect(narrow('no_resource=users')).toEqual(['docs', 'endpoints']);
    expect(narrow('tools=all&no_resource=users')).toEqual(['docs', 'endpoints']);
    expect(narrow('tools=all,code&no_resource=users')).toEqual(['code', 'docs', 'endpoints']);
  });

  it('adds the filters of a query to those of the operator', () => {
    const options = loadModule().applyQueryOptions(
      read('--tools=all', '--no-tools=code', '--no-tag=admin'),
      new URLSearchParams('resource=a&no_operation=write'),
    );

    expect(options.toolFilters.map(({ source }) => source)).toEqual([
      '--no-tag',
      'resource',
      'no_operation',
    ]);
    expect(() =>
      loadModule().applyQueryOptions(
        read('--tools=all'),
        new URLSearchParams('tools=code&resource=a'),
      ),
    ).toThrow(/^resource: /u);
  });
}

/** The tests of the server's log. The module is loaded once the package is installed, so it is asked for late. */
function describeLog(loadModule: () => IMcpLoggerModule): void {
  it('logs JSON lines, or readable ones, and debug lines only when asked', () => {
    const write = (isDebug: boolean, logFormat: string): string[] => {
      const lines: string[] = [];
      const destination = { write: (text: string): void => void lines.push(text) };
      const logger = loadModule().createLogger({ isDebug, logFormat }, destination);
      logger.info({ transport: 'stdio' }, 'ready');
      logger.debug('detail');
      return lines;
    };

    const [json, ...none] = write(false, 'json');
    expect(none).toEqual([]);
    expect(JSON.parse(json ?? '')).toMatchObject({ level: 30, msg: 'ready', transport: 'stdio' });
    const [pretty, detail] = write(true, 'pretty');
    expect(pretty).toMatch(/^\S+Z INFO ready \{"transport":"stdio"\}\n$/u);
    expect(detail).toMatch(/^\S+Z DEBUG detail\n$/u);
  });

  it.each(['json', 'pretty'])(
    'never logs a credential, wherever it sits in a %s line',
    (logFormat) => {
      const lines: string[] = [];
      const destination = { write: (text: string): void => void lines.push(text) };
      const logger = loadModule().createLogger({ isDebug: true, logFormat }, destination);
      const headers = {
        authorization: 'Bearer secret-value',
        cookie: 'secret-value',
        'x-acme-api-key': 'secret-value',
        'x-stainless-mcp-client-envs': '{"ACME_API_KEY":"secret-value"}',
        accept: 'text/plain',
      };
      logger.info({ req: { headers }, clientOptions: { apiKey: 'secret-value' } }, 'request');
      logger.child({ access_token: 'secret-value', password: ['secret-value'] }).debug('child');

      expect(lines).toHaveLength(2);
      expect(lines.join('')).not.toContain('secret-value');
      expect(lines[0]).toContain('text/plain');
      expect(lines[0]).toContain('[redacted]');
    },
  );

  it.each([
    ['a query', { url: '/mcp?api_key=secret-value&page=2' }, 'page=2'],
    ['a user in a URL', { url: 'https://me:secret-value@api.acme.example/a' }, 'api.acme.example'],
    [
      'raw headers',
      { rawHeaders: ['X-Acme-Token', 'secret-value', 'Accept', 'text/plain'] },
      'plain',
    ],
    ['a JSON body', { body: '{"password": "the secret-value", "page": 2}' }, '\\"page\\":2'],
    [
      'a body with a nested credential',
      { body: '{"token":{"value":"secret-value"},"page":2}' },
      'page',
    ],
    ['a body cut short', { body: '{"password":"secret-value","pa' }, 'pa'],
    ['a form body', { body: 'client_secret=secret-value&page=2' }, 'page=2'],
    ['an authorization line', { text: 'page 2\nAuthorization: Token secret-value' }, 'page 2'],
    ['a cookie line', { text: 'Cookie: a=b; sid=secret-value\npage 2' }, 'page 2'],
    ['a name of the API', { body: '{"pin":"secret-value","page":2}', pin: 'secret-value' }, 'page'],
  ])('hides the credential in %s', (_case, fields, kept) => {
    const lines: string[] = [];
    const destination = { write: (text: string): void => void lines.push(text) };
    const options = { isDebug: false, logFormat: 'json', credentialNames: ['pin'] };
    loadModule().createLogger(options, destination).info(fields, 'request');

    expect(lines.join('')).not.toContain('secret-value');
    expect(lines.join('')).toContain(kept);
  });

  it('hides a credential an error message or a log message names', () => {
    const lines: string[] = [];
    const destination = { write: (text: string): void => void lines.push(text) };
    const logger = loadModule().createLogger({ isDebug: false, logFormat: 'json' }, destination);
    const err = new Error('GET https://api.acme.example/a?access_token=secret-value failed: 401');
    logger.info({ err }, 'sent with api_key=secret-value');

    expect(lines.join('')).not.toContain('secret-value');
    expect(lines.join('')).toContain('failed: 401');
  });

  it('writes its log to stderr, never to stdout', async () => {
    const path = join(serverDirectory, 'log-once.cjs');
    writeFileSync(
      path,
      "require('./dist/logger.js').createLogger({ isDebug: false, logFormat: 'json' }).info('ready');",
    );
    const run = await runTool(process.execPath, [path], repositoryRoot);

    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('"msg":"ready"');
  });
}

/** Loads what reads the command line, and what reads the query of a request. */
function loadOptions(load: NodeJS.Require): IMcpOptionsModule {
  return {
    ...(load('./options.js') as IMcpOptionsModule),
    ...(load('./tool-selection.js') as Pick<IMcpOptionsModule, 'applyQueryOptions'>),
  };
}

/** The tests of what a query may ask of an HTTP server. The module is loaded once the package is installed. */
function describeQueries(loadModule: () => IMcpOptionsModule): void {
  const read = (...args: string[]): IMcpServerOptions =>
    loadModule().readCommandLine(args, () => undefined);

  it.each(['tools=', 'no_tools=', 'tools=code&tools='])(
    'refuses the query %s for lack of a value',
    (query) => {
      expect(() => loadModule().applyQueryOptions(read(), new URLSearchParams(query))).toThrow(
        /tools: .*needs a value/u,
      );
    },
  );

  it.each(['operation', 'resource', 'tag', 'tool'].flatMap((name) => [name, `no_${name}`]))(
    'refuses the filter %s in a query when there is nothing to filter, so the client gets no more than it asked for',
    (name) => {
      const apply = (): IMcpServerOptions =>
        loadModule().applyQueryOptions(read(), new URLSearchParams({ [name]: 'read' }));

      expect(apply).toThrow(new RegExp(`^${name}: .*tools`, 'u'));
      expect(apply).not.toThrow(/"read"/u);
    },
  );

  it('lets a query narrow the tools, never add one the operator turned off', () => {
    const narrow = (options: IMcpServerOptions, query: string): readonly string[] =>
      loadModule().applyQueryOptions(options, new URLSearchParams(query)).tools;

    expect(narrow(read(), '')).toEqual(['code', 'docs']);
    expect(narrow(read(), 'tools=docs')).toEqual(['docs']);
    expect(narrow(read(), 'tools=code&tools=docs&no_tools=docs')).toEqual(['code']);
    expect(narrow(read('--no-tools=code'), 'tools=code,docs')).toEqual(['docs']);
    expect(() => narrow(read(), 'tools=everything')).toThrow(/^tools: use all, code or docs$/u);
    // Only the operator can add the tools for each method.
    expect(narrow(read(), 'tools=all')).toEqual(['code', 'docs']);
  });
}

describe.skipIf(isMcpInstallSkipped)('the generated MCP server options (M9 task 744)', () => {
  let optionsModule: IMcpOptionsModule;
  let loggerModule: IMcpLoggerModule;
  let resolverModule: IMcpMethodsResolverModule;
  const notices: string[] = [];

  const read = (...args: string[]): IMcpServerOptions =>
    optionsModule.readCommandLine(args, (text) => notices.push(text));

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    await buildMcpFixtureSdk(scratchRoot, ', options: { mcp_server: true }');
    await installMcpServer(serverDirectory);
    const load = createRequire(join(serverDirectory, 'dist/index.js'));
    optionsModule = loadOptions(load);
    loggerModule = load('./logger.js') as IMcpLoggerModule;
    resolverModule = load('./methods-resolver.js') as IMcpMethodsResolverModule;
  }, testTimeoutMs);

  afterEach(() => {
    vi.unstubAllEnvs();
    notices.length = 0;
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }, testTimeoutMs);

  it('serves both tools over stdio by default, with no permission set', () => {
    expect(read()).toEqual({
      tools: ['code', 'docs'],
      toolFilters: [],
      transport: 'stdio',
      port: 3000,
      host: '127.0.0.1',
      socket: undefined,
      publicUrl: undefined,
      allowedOrigins: [],
      maxCodeRuns: Math.min(availableParallelism(), 8),
      permissions: {},
      docsDir: undefined,
      customInstructionsPath: undefined,
      areClientHeaderOverridesAllowed: true,
      isDebug: false,
      logFormat: isatty(2) ? 'pretty' : 'json',
    });
  });

  it.each(stainlessFlags)(
    'keeps every Stainless flag and env name: --%s',
    (flag, value, expected) => {
      expect(read(`--${flag}=${value}`)).toMatchObject(expected);

      vi.stubEnv(`MCP_SERVER_${flag.toUpperCase().replaceAll('-', '_')}`, value);
      expect(read()).toMatchObject(expected);
      expect(notices).toEqual([]);
    },
  );

  it.each<[string, string, Partial<IMcpServerOptions>]>([
    ['host', '0.0.0.0', { host: '0.0.0.0' }],
    ['public-url', 'https://mcp.acme.example/', { publicUrl: 'https://mcp.acme.example' }],
    ['public-url', 'http://localhost:3000', { publicUrl: 'http://localhost:3000' }],
    ['public-url', 'http://[::1]:3000', { publicUrl: 'http://[::1]:3000' }],
    [
      'allowed-origins',
      'https://a.example, HTTPS://b.example:443/',
      { allowedOrigins: ['https://a.example', 'https://b.example'] },
    ],
    ['max-code-runs', '12', { maxCodeRuns: 12 }],
  ])('reads --%s=%s, also from its variable', (flag, value, expected) => {
    expect(read(`--${flag}=${value}`)).toMatchObject(expected);

    vi.stubEnv(`MCP_SERVER_${flag.toUpperCase().replaceAll('-', '_')}`, value);
    expect(read()).toMatchObject(expected);
  });

  it.each([
    ['public-url', 'mcp.acme.example'],
    ['public-url', 'http://mcp.acme.example'],
    ['public-url', 'https://user:zzz@mcp.acme.example'],
    ['public-url', 'https://mcp.acme.example/?a=zzz'],
    ['public-url', 'https://mcp.acme.example/#zzz'],
    ['allowed-origins', '*'],
    ['allowed-origins', 'null'],
    ['allowed-origins', 'https://a.example/zzz'],
  ])('refuses --%s=%s, without repeating it', (flag, value) => {
    expect(() => read(`--${flag}=${value}`)).toThrow(new RegExp(`^--${flag}: (?!.*zzz)`, 'u'));
  });

  it('reads MCP_SERVER_PORT', () => {
    vi.stubEnv('MCP_SERVER_PORT', '4100');

    expect(read().port).toBe(4100);
    expect(read('--port', '4200').port).toBe(4200);
  });

  it('says why the port is wrong in a Kubernetes pod beside a Service named mcp-server', () => {
    vi.stubEnv('MCP_SERVER_PORT', 'tcp://10.0.0.1:3000');

    expect(() => read()).toThrow(/MCP_SERVER_PORT.*Kubernetes.*enableServiceLinks/u);
    expect(read('--port=3000').port).toBe(3000);
  });

  it('takes lists as separate values, and tool names with commas', () => {
    expect(read('--no-tools', 'docs').tools).toEqual(['code']);
    expect(read('--tools', 'docs', 'code').tools).toEqual(['code', 'docs']);
    expect(read('--tools=code,docs', '--no-tools=code').tools).toEqual(['docs']);
    expect(read('--no-tools=code,docs').tools).toEqual([]);
    expect(read('--code-allowed-methods', '^a{1,2}$', 'b').permissions).toEqual({
      allowedMethods: ['^a{1,2}$', 'b'],
    });
  });

  it.each(stainlessFlags.map(([flag]) => flag))(
    'reads an empty or blank variable as unset: %s',
    (flag) => {
      const name = `MCP_SERVER_${flag.toUpperCase().replaceAll('-', '_')}`;
      const defaults = read();

      for (const blank of ['', '   ']) {
        vi.stubEnv(name, blank);
        expect(read()).toEqual(defaults);
      }
    },
  );

  describe('the methods code may call, over what the config allows', () => {
    const everyName = ['users.list', 'users.create', 'accountHolders.delete'];
    const methods: IMcpMethod[] = [
      ['users.list', 'get', true] as const,
      ['users.create', 'post', true] as const,
      ['accountHolders.delete', 'delete', true] as const,
      ['secrets.rotate', 'get', false] as const,
    ].map(([name, httpMethod, isExposed]) => ({
      callName: `client.${name}`,
      name,
      httpMethod,
      httpPath: `/${name}`,
      isExposed,
    }));
    const open: IMcpServerOptions['permissions'] = {};
    const getsOnly: IMcpServerOptions['permissions'] = { allowHttpGets: true };
    const noDelete: IMcpServerOptions['permissions'] = { blockedMethods: ['delete'] };

    /** What each environment, command line and query leaves callable over a config. */
    const cases: ReadonlyArray<{
      configured: IMcpServerOptions['permissions'];
      variables?: Readonly<Record<string, string>>;
      flags?: readonly string[];
      query?: string;
      expected: readonly string[];
    }> = [
      { configured: open, expected: everyName },
      { configured: getsOnly, expected: ['users.list'] },
      // Blank variables, as Compose's `${VAR:-}` writes them, change nothing.
      {
        configured: getsOnly,
        variables: { ALLOW_HTTP_GETS: '', ALLOWED_METHODS: '', BLOCKED_METHODS: ' ' },
        expected: ['users.list'],
      },
      { configured: open, variables: { BLOCKED_METHODS: '' }, expected: everyName },
      // An explicit false stops GETs being allowed as a group: only methods named are left, and with none named, none.
      { configured: getsOnly, flags: ['--code-allow-http-gets=false'], expected: [] },
      { configured: getsOnly, variables: { ALLOW_HTTP_GETS: 'false' }, expected: [] },
      { configured: open, flags: ['--code-allow-http-gets=false'], expected: [] },
      {
        configured: open,
        flags: ['--code-allow-http-gets=false', '--code-allowed-methods=users'],
        expected: ['users.list', 'users.create'],
      },
      {
        configured: { allowedMethods: ['list'] },
        variables: { ALLOW_HTTP_GETS: 'false' },
        expected: ['users.list'],
      },
      {
        configured: { allowHttpGets: false, allowedMethods: ['users'] },
        flags: ['--code-blocked-methods=list'],
        expected: ['users.create'],
      },
      // A flag wins over its variable, and either over the config.
      {
        configured: open,
        variables: { ALLOW_HTTP_GETS: 'false' },
        flags: ['--code-allow-http-gets'],
        expected: ['users.list'],
      },
      {
        configured: getsOnly,
        variables: { ALLOWED_METHODS: 'delete' },
        flags: ['--code-allowed-methods=create'],
        expected: ['users.list', 'users.create'],
      },
      // Blocked methods add up wherever they are set.
      {
        configured: noDelete,
        variables: { BLOCKED_METHODS: 'list' },
        flags: ['--code-blocked-methods=create'],
        expected: [],
      },
      { configured: noDelete, flags: ['--code-blocked-methods=list'], expected: ['users.create'] },
      {
        configured: noDelete,
        variables: { ALLOWED_METHODS: '.' },
        expected: everyName.slice(0, 2),
      },
      // A hidden method stays hidden, and a query has no say.
      { configured: open, flags: ['--code-allowed-methods=rotate'], expected: [] },
      {
        configured: getsOnly,
        query: 'code_allowed_methods=.&allow_http_gets=true&no_tools=docs',
        expected: ['users.list'],
      },
    ];

    it.each(cases)(
      'config $configured, environment $variables, flags $flags, query $query',
      ({ configured, variables = {}, flags = [], query = '', expected }) => {
        for (const [name, value] of Object.entries(variables)) {
          vi.stubEnv(`MCP_SERVER_CODE_${name}`, value);
        }
        const { permissions } = optionsModule.applyQueryOptions(
          read(...flags),
          new URLSearchParams(query),
        );
        const { allowedMethods } = resolverModule.createCallPolicy(
          methods,
          resolverModule.mergePermissions(configured, permissions),
        );

        expect(allowedMethods.map(({ name }) => name)).toEqual(expected);
      },
    );
  });

  it('adds up the tools left out by the variable and by the flag', () => {
    vi.stubEnv('MCP_SERVER_NO_TOOLS', 'docs');

    expect(read('--no-tools=code').tools).toEqual([]);
    expect(read('--tools=code,docs').tools).toEqual(['code']);
  });

  it.each([
    'code-allow-http-gets',
    'client-header-overrides',
    'no-client-header-overrides',
    'debug',
  ])('refuses a value of --%s that is neither true nor false, from either source', (flag) => {
    expect(() => read(`--${flag}=1`)).toThrow(new RegExp(`--${flag}.*true or false`, 'u'));
    const name = `MCP_SERVER_${flag.toUpperCase().replaceAll('-', '_')}`;
    vi.stubEnv(name, 'yes');
    expect(() => read()).toThrow(new RegExp(`${name}.*true or false`, 'u'));
  });

  it.each([
    ['allow-http-gets', 'true', { allowHttpGets: true }],
    ['allowed-methods', 'list', { allowedMethods: ['list'] }],
    ['blocked-methods', 'delete', { blockedMethods: ['delete'] }],
  ])("reads the name Stainless's documentation gives: --%s", (flag, value, permissions) => {
    expect(read(`--${flag}=${value}`).permissions).toEqual(permissions);

    vi.stubEnv(`MCP_SERVER_${flag.toUpperCase().replaceAll('-', '_')}`, value);
    expect(read().permissions).toEqual(permissions);
    expect(notices).toEqual([]);
  });

  it('adds up what both names of a flag block, and refuses two answers to one question', () => {
    expect(read('--blocked-methods=a', '--code-blocked-methods=b').permissions).toEqual({
      blockedMethods: ['a', 'b'],
    });
    expect(() => read('--allow-http-gets=false', '--code-allow-http-gets')).toThrow(/one value/u);

    vi.stubEnv('MCP_SERVER_ALLOW_HTTP_GETS', 'false');
    vi.stubEnv('MCP_SERVER_CODE_ALLOW_HTTP_GETS', 'true');
    expect(() => read()).toThrow(/MCP_SERVER_ALLOW_HTTP_GETS.*one value/u);
  });

  it('names an unknown flag or variable, never its value, and still starts', () => {
    vi.stubEnv('MCP_SERVER_CODE_BLOCKED_METHOD', 'secret-value');

    expect(
      read('--code-blocked-method=secret-value', '--oauth-client-secret', 'secret-value', '-x'),
    ).toEqual(read());
    expect(notices.slice(0, 4).sort()).toEqual([
      expect.stringMatching(/^--code-blocked-method .*no effect/u),
      expect.stringMatching(/^--oauth-client-secret .*no effect/u),
      expect.stringMatching(/^-x .*no effect/u),
      expect.stringMatching(/^MCP_SERVER_CODE_BLOCKED_METHOD .*no effect/u),
    ]);
    // The second run, with no flags, notes the variable again.
    expect(notices).toHaveLength(5);
    expect(notices.join('')).not.toContain('secret-value');
  });

  it.each([
    ['--stainless-api-key:secret-value', '--stainless-api-key '],
    ['--api_key:secret-value', '--api_key '],
    ['-k:secret-value', '-k '],
    ['--token/secret-value=1', '--token '],
    [`--${'a'.repeat(200)}`, `--${'a'.repeat(40)} `],
  ])('says only the name in %s', (flag, name) => {
    read(flag);

    expect(notices).toHaveLength(1);
    expect(notices[0]?.startsWith(name)).toBe(true);
    expect(notices[0]).not.toContain('secret-value');
  });

  it('notes a value that belongs to no flag, without repeating it', () => {
    read('--debug=true', 'secret-value');

    expect(notices).toEqual([expect.stringContaining('belongs to no flag')]);
    expect(notices.join('')).not.toContain('secret-value');
  });

  it.each(['operation', 'resource', 'tag', 'tool'].flatMap((name) => [name, `no-${name}`]))(
    'says that the filter --%s has nothing to choose from without --tools=all',
    (name) => {
      read(`--${name}=read`);
      vi.stubEnv(`MCP_SERVER_${name.toUpperCase().replaceAll('-', '_')}`, 'read');
      read();

      expect(notices).toEqual([
        expect.stringMatching(new RegExp(`^--${name} .*without --tools=all`, 'u')),
        expect.stringMatching(/execute tool is left out/u),
        expect.stringMatching(/^MCP_SERVER_.*without --tools=all/u),
        expect.stringMatching(/execute tool is left out/u),
      ]);
    },
  );

  it.each([
    'tools',
    'no-tools',
    'transport',
    'port',
    'docs-dir',
    'code-allowed-methods',
    'code-blocked-methods',
  ])('refuses --%s without a value, which could mean anything', (flag) => {
    const message = new RegExp(`--${flag}: .*needs a value`, 'u');

    for (const args of [
      [`--${flag}`],
      [`--${flag}=`],
      [`--${flag}`, ' '],
      [`--${flag}`, '--debug'],
    ]) {
      expect(() => read(...args)).toThrow(message);
    }
  });

  it('takes a switch alone as true, and refuses one whose value came out empty', () => {
    expect(read('--code-allow-http-gets').permissions).toEqual({ allowHttpGets: true });
    expect(() => read('--code-allow-http-gets=')).toThrow(
      /--code-allow-http-gets: .*needs a value/u,
    );
    expect(() => read('--allow-http-gets=')).toThrow(/needs a value/u);
  });

  it.each(['0', '-1', '1.5', 'many'])('refuses --max-code-runs=%s', (value) => {
    expect(() => read(`--max-code-runs=${value}`)).toThrow(/--max-code-runs: use a whole number/u);
  });

  it('refuses a port or a host beside a socket, over HTTP only', () => {
    const both = ['--socket=mcp.sock', '--port=3001'];
    expect(() => read('--transport=http', ...both)).toThrow(/--socket: .*leave out --port/u);
    vi.stubEnv('MCP_SERVER_HOST', '0.0.0.0');
    expect(() => read('--transport=http', '--socket=mcp.sock')).toThrow(
      /leave out MCP_SERVER_HOST/u,
    );
    expect(read(...both).socket).toBe('mcp.sock');
  });

  it('turns client header overrides off with the negated flag', () => {
    expect(read('--no-client-header-overrides').areClientHeaderOverridesAllowed).toBe(false);
  });

  it('runs locally and notes the stainless-sandbox value', () => {
    expect(read('--code-execution-mode=stainless-sandbox').tools).toEqual(['code', 'docs']);
    expect(notices).toEqual([expect.stringMatching(/stainless-sandbox.*locally/u)]);
  });

  it('searches locally and notes the stainless-api value', () => {
    expect(read('--docs-search-mode=stainless-api').tools).toEqual(['code', 'docs']);
    expect(notices).toEqual([expect.stringMatching(/stainless-api.*locally/u)]);
  });

  it('notes and ignores --stainless-api-key', () => {
    expect(read('--stainless-api-key=secret-value')).toEqual(read());
    expect(notices).toEqual([expect.stringContaining('--stainless-api-key')]);
    expect(notices.join('')).not.toContain('secret-value');
  });

  it('notes and ignores the 2025 values --tools=dynamic, --client and --capability', () => {
    expect(read('--tools=dynamic', '--client=claude', '--capability=refs')).toEqual(read());
    expect(notices).toHaveLength(3);
  });

  it('never mentions STAINLESS_API_KEY, in any file of the package', () => {
    vi.stubEnv('STAINLESS_API_KEY', 'secret-value');
    read();

    expect(notices).toEqual([]);
    const paths = ['src', 'dist'].flatMap((directory) =>
      listFiles(join(serverDirectory, directory)).map((path) => join(directory, path)),
    );
    expect(paths.length).toBeGreaterThan(10);
    expect(
      ['package.json', 'tsconfig.json', ...paths].filter((path) =>
        readFileSync(join(serverDirectory, path), 'utf8').includes('STAINLESS_API_KEY'),
      ),
    ).toEqual([]);
  });

  it.each([
    [['--tools=code,secret-value'], /^--tools: .*code or docs/u],
    [['--no-tools=secret-value'], /^--no-tools: .*code or docs/u],
    [['--transport=secret-value'], /^--transport: .*stdio or http/u],
    [['--log-format=secret-value'], /^--log-format: .*json or pretty/u],
    [['--port=secret-value'], /^--port: .*0 to 65535/u],
    [['--code-execution-mode=secret-value'], /^--code-execution-mode: .*local/u],
    [['--code-allowed-methods', 'a', 'secret-value('], /^--code-allowed-methods: value 2 /u],
  ])('refuses %j, naming the flag and not the value', (args, message) => {
    expect(() => read(...args)).toThrow(message);
    expect(() => read(...args)).not.toThrow(/secret-value/u);
  });

  describeQueries(() => optionsModule);

  describeEndpointTools(() => optionsModule);

  describeLog(() => loggerModule);
});
