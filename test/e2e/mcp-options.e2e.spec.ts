import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isatty } from 'node:tty';

import { ModelNamingService } from '@stainlex/sdk-model';
import { createTypescriptModule } from '@stainlex/target-typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  defaultMcpServer,
  emptySdkJson,
} from '../../packages/targets/typescript/src/test-support/mcp-server.spec-support.js';
import {
  buildAcmeFixtureModel,
  writeFiles,
} from '../../packages/targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { repositoryRoot, resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import type {
  IMcpLoggerModule,
  IMcpOptionsModule,
  IMcpServerOptions,
} from './interfaces/i-mcp-server-modules.js';
import { installMcpServer, isMcpInstallExpected } from './mcp-package-support.js';

/**
 * The generated MCP server's flags, environment variables, query options and logger (F31, D193, M9 task 744), run from
 * the compiled package: the files import yargs and pino, which are installed only beside a generated server.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-options');
const serverDirectory = join(scratchRoot, 'packages/mcp-server');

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

describe.skipIf(!isMcpInstallExpected)('the generated MCP server options (M9 task 744)', () => {
  let optionsModule: IMcpOptionsModule;
  let loggerModule: IMcpLoggerModule;
  const notices: string[] = [];

  const read = (...args: string[]): IMcpServerOptions =>
    optionsModule.readCommandLine(args, (text) => notices.push(text));

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    const model = await buildAcmeFixtureModel();
    const typescriptTarget = {
      target: 'typescript',
      packageName: 'acme',
      mcpServer: defaultMcpServer,
    };
    const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
    const files = await typeScriptWriter.write(
      { ...model, typescriptTarget },
      { generatorVersion: '0.0.0-test', sdkJson: emptySdkJson, dependencyReleases: new Map() },
    );
    writeFiles(scratchRoot, files);
    await installMcpServer(serverDirectory);
    const load = createRequire(join(serverDirectory, 'dist/index.js'));
    optionsModule = load('./options.js') as IMcpOptionsModule;
    loggerModule = load('./logger.js') as IMcpLoggerModule;
  }, testTimeoutMs);

  afterEach(() => {
    vi.unstubAllEnvs();
    notices.length = 0;
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('serves both tools over stdio by default, with no permission set', () => {
    expect(read()).toEqual({
      tools: ['code', 'docs'],
      transport: 'stdio',
      port: 3000,
      socket: undefined,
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

  it('reads MCP_SERVER_PORT', () => {
    vi.stubEnv('MCP_SERVER_PORT', '4100');

    expect(read().port).toBe(4100);
    expect(read('--port', '4200').port).toBe(4200);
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

  it('never mentions STAINLESS_API_KEY', () => {
    vi.stubEnv('STAINLESS_API_KEY', 'secret-value');
    read();

    expect(notices).toEqual([]);
    for (const path of ['src/options.ts', 'dist/options.js']) {
      expect(readFileSync(join(serverDirectory, path), 'utf8')).not.toMatch(/STAINLESS_API_KEY/u);
    }
  });

  it.each([
    [['--tools=code,everything'], /tools.*everything/iu],
    [['--no-tools=everything'], /no-tools.*everything/iu],
    [['--transport=smoke'], /transport/iu],
    [['--port=http'], /port/iu],
    [['--code-execution-mode=cloud'], /code-execution-mode.*cloud/iu],
    [['--code-allowed-methods=('], /code-allowed-methods/iu],
  ])('refuses %j, naming the flag', (args, message) => {
    expect(() => read(...args)).toThrow(message);
  });

  it('lets a query narrow the tools, never add one the operator turned off', () => {
    const narrow = (options: IMcpServerOptions, query: string): readonly string[] =>
      optionsModule.applyQueryOptions(options, new URLSearchParams(query)).tools;

    expect(narrow(read(), '')).toEqual(['code', 'docs']);
    expect(narrow(read(), 'tools=docs')).toEqual(['docs']);
    expect(narrow(read(), 'tools=code&tools=docs&no_tools=docs')).toEqual(['code']);
    expect(narrow(read('--no-tools=code'), 'tools=code,docs')).toEqual(['docs']);
    expect(() => narrow(read(), 'tools=everything')).toThrow(/tools.*everything/iu);
  });

  it('logs JSON lines, or readable ones, and debug lines only when asked', () => {
    const write = (isDebug: boolean, logFormat: string): string[] => {
      const lines: string[] = [];
      const destination = { write: (text: string): void => void lines.push(text) };
      const logger = loggerModule.createLogger({ isDebug, logFormat }, destination);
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
});
