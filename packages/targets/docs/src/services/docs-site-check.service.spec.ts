import { join } from 'node:path';

import {
  DiagnosticSeverity,
  type IChildProcessOutcome,
  type IProjectCheckContext,
  type IProjectCheckResult,
  type IProjectCommand,
} from '@stainlex/writer-kit';
import { beforeEach, describe, expect, it } from 'vitest';

import { DocsCheckFindingService } from './docs-check-finding.service.js';
import { DocsPackageManagerService } from './docs-package-manager.service.js';
import { DocsSiteCheckService } from './docs-site-check.service.js';
import { NpmInstallStateService } from './npm-install-state.service.js';

const projectPath = join('C:/my sites', 'docs');

/** The check of the user's docs site (M20 task 1553), with a faked file system and process runner. */
describe('DocsSiteCheckService', () => {
  const service = new DocsSiteCheckService(
    new DocsPackageManagerService(),
    new NpmInstallStateService(),
    new DocsCheckFindingService(),
  );
  let files: Record<string, string> = {};
  let commands: IProjectCommand[] = [];
  let bash: string | null = null;
  /** How the command whose arguments start with the key ends; any other passes with no output. */
  let endings: Record<string, Partial<IChildProcessOutcome>> = {};

  beforeEach(() => {
    files = { 'package.json': '{}' };
    commands = [];
    bash = null;
    endings = {};
  });

  function check(
    options: Partial<Pick<IProjectCheckContext, 'isOffline' | 'isTestStepSkipped'>> = {},
  ): Promise<IProjectCheckResult> {
    const byPath = new Map(
      Object.entries(files).map(([path, text]) => [join(projectPath, path), text]),
    );
    return service.check({
      projectPath,
      isOffline: false,
      isTestStepSkipped: false,
      ...options,
      fileSystem: {
        exists: (path) => Promise.resolve(byPath.has(path)),
        readFile: (path) => {
          const text = byPath.get(path);
          return text === undefined ? Promise.reject(new Error('ENOENT')) : Promise.resolve(text);
        },
      },
      findToolchain: () => bash,
      run: (command) => {
        commands.push(command);
        const line = command.args.join(' ');
        const ending = Object.entries(endings).find(([start]) => line.startsWith(start))?.[1];
        const output = ending?.output ?? '';
        return Promise.resolve({
          exitCode: 0,
          signal: null,
          timedOut: false,
          spawnError: null,
          stdout: output,
          stderr: '',
          output,
          outputHead: output,
          outputChars: output.length,
          isOutputCut: false,
          ...ending,
        });
      },
    });
  }

  /** The commands run, each as its toolchain and arguments. */
  function lines(): string[] {
    const script = join(projectPath, 'src/stainlex/verify.mjs');
    return commands.map(({ toolchain, args }) =>
      [toolchain, ...args.map((arg) => (arg === script ? 'verify.mjs' : arg))].join(' '),
    );
  }

  it.each([
    ['pnpm-lock.yaml', '', 'pnpm install --frozen-lockfile', 'pnpm run build'],
    ['package-lock.json', '{}', 'npm ci --no-audit --no-fund', 'npm run build'],
    ['yarn.lock', '# yarn lockfile v1', 'yarn install --frozen-lockfile', 'yarn run build'],
    ['yarn.lock', '__metadata:\n', 'yarn install --immutable', 'yarn run build'],
  ])('installs with the frozen lockfile: %s %j', async (lockfile, text, install, build) => {
    files[lockfile] = text;

    expect(await check()).toEqual({ findings: [], uncheckedReason: null });
    expect(lines()).toEqual([install, build, 'nodePackage verify.mjs dist']);
  });

  it.each([
    ['nothing', {}, 'npm install --no-audit --no-fund'],
    ['packageManager', { 'package.json': '{ "packageManager": "pnpm@11.0.0" }' }, 'pnpm install'],
    ['packageManager', { 'package.json': '{ "packageManager": "yarn@4.0.0" }' }, 'yarn install'],
    [
      'a mistake',
      { 'package.json': '{ "packageManager": 3 }' },
      'npm install --no-audit --no-fund',
    ],
    ['a broken file', { 'package.json': '{' }, 'npm install --no-audit --no-fund'],
    ['a pnpm workspace above', { '../pnpm-workspace.yaml': '' }, 'pnpm install --frozen-lockfile'],
  ])('with no lockfile, installs as %s says', async (_label, extra, install) => {
    Object.assign(files, extra);

    await check();

    expect(lines()[0]).toBe(install);
  });

  it('does not check a site that is installed with Bun, and says what to do', async () => {
    files['bun.lock'] = '';

    expect(await check()).toEqual({
      findings: [
        {
          code: 'Toolchain/NotFound',
          severity: DiagnosticSeverity.warning,
          message:
            'The docs site was written but not checked: it is installed with Bun, which the check does not run.',
          fix: "Build it yourself in the site's folder: bun install, then bun run build.",
        },
      ],
      uncheckedReason: 'it is installed with Bun, which the check does not run',
    });
    expect(commands).toEqual([]);
  });

  describe('with npm', () => {
    const lock = (packages: object): string => JSON.stringify({ packages });
    const astro = { 'node_modules/astro': { version: '7.5.2' } };
    const other = { 'node_modules/other': { version: '1.0.0', optional: true } };

    it.each([
      ['is current', { '': {}, ...astro }, astro, false],
      ['lacks only an optional package', { '': {}, ...astro, ...other }, astro, false],
      [
        'has another version',
        { '': {}, ...astro },
        { 'node_modules/astro': { version: '7.0.0' } },
        true,
      ],
      ['lacks a package', { '': {}, ...astro }, {}, true],
      ['has one more', { '': {}, ...astro }, { ...astro, ...other }, true],
    ])('installs only what is needed: the install %s', async (_label, wanted, installed, isRun) => {
      files['package-lock.json'] = lock(wanted);
      files['node_modules/.package-lock.json'] = lock(installed);

      await check();

      expect(lines().includes('npm ci --no-audit --no-fund')).toBe(isRun);
    });
  });

  it('skips the site build under --skip-tests and still parses snippets', async () => {
    bash = 'C:/Program Files/Git/bin/bash.exe';

    await check({ isTestStepSkipped: true });

    expect(lines()).toEqual(['nodePackage verify.mjs --bash=C:/Program Files/Git/bin/bash.exe']);
  });

  it('sets ASTRO_TELEMETRY_DISABLED for every step', async () => {
    await check();

    expect(commands).toHaveLength(3);
    for (const { environment } of commands) {
      expect(environment).toEqual({ ASTRO_TELEMETRY_DISABLED: '1' });
    }
  });

  it('keeps every step off the network under --offline', async () => {
    files['pnpm-lock.yaml'] = '';

    await check({ isOffline: true });

    expect(lines()[0]).toBe('pnpm install --frozen-lockfile --offline');
    for (const { environment } of commands) {
      expect(environment).toMatchObject({
        npm_config_offline: 'true',
        pnpm_config_offline: 'true',
        YARN_ENABLE_NETWORK: '0',
        COREPACK_ENABLE_NETWORK: '0',
        NODE_USE_ENV_PROXY: '1',
        HTTPS_PROXY: 'http://127.0.0.1:9',
      });
    }
  });

  it('warns Toolchain/NotFound under --offline with no node_modules', async () => {
    endings.install = { exitCode: 1, output: 'ENOTCACHED' };

    const result = await check({ isOffline: true });

    expect(result.findings).toEqual([
      {
        code: 'Toolchain/NotFound',
        severity: DiagnosticSeverity.warning,
        message:
          'The docs site was written but not checked: --offline found not every package in the package cache.',
        fix: "Build once without --offline, or run `npm install` in the site's folder.",
      },
    ]);
    expect(result.uncheckedReason).not.toBeNull();
    expect(commands).toHaveLength(1);
  });

  it('reports a failed install, and says how to bring the lockfile up to date', async () => {
    files['pnpm-lock.yaml'] = '';
    endings.install = { exitCode: 1, output: 'ERR_PNPM_OUTDATED_LOCKFILE' };

    const { findings } = await check();

    expect(findings).toEqual([
      {
        code: 'Docs/SiteBuildFailed',
        severity: DiagnosticSeverity.error,
        message:
          'The packages of the docs site could not be installed: `pnpm install --frozen-lockfile` failed (exit code 1).',
        fix: "If the lockfile does not match package.json, run `pnpm install` in the site's folder and commit the lockfile. Then build again.",
        detail: 'ERR_PNPM_OUTDATED_LOCKFILE',
      },
    ]);
  });

  it('reports Docs/SiteBuildFailed with the tail of the output', async () => {
    const output = Array.from({ length: 50 }, (_, index) => `line ${String(index)}`).join('\r\n');
    endings['run build'] = { exitCode: 1, output };

    const { findings, uncheckedReason } = await check();

    expect(uncheckedReason).toBeNull();
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'Docs/SiteBuildFailed',
      severity: DiagnosticSeverity.error,
      message: 'The docs site does not build: `npm run build` failed (exit code 1).',
    });
    expect(findings[0]?.detail?.split('\n')).toEqual(
      Array.from({ length: 20 }, (_, index) => `line ${String(index + 30)}`),
    );
    expect(lines()).not.toContain('nodePackage verify.mjs dist');
  });

  it.each([
    [{ exitCode: null, timedOut: true }, 'it ran past the time limit and was stopped'],
    [{ exitCode: null, signal: 'SIGKILL' }, 'it was stopped by SIGKILL'],
    [{ exitCode: null, spawnError: 'spawn EPERM' }, 'spawn EPERM'],
  ])('says how a build ended: %j', async (ending, text) => {
    endings['run build'] = ending;

    expect((await check()).findings[0]?.message).toContain(`(${text})`);
  });

  /** Runs the check with these lines printed by `verify.mjs`. */
  async function findingsOf(problems: readonly object[]): Promise<IProjectCheckResult['findings']> {
    endings[join(projectPath, 'src/stainlex/verify.mjs')] = {
      exitCode: 1,
      output: [
        'a line of something else',
        ...problems.map((problem) => JSON.stringify(problem)),
      ].join('\n'),
    };
    return (await check()).findings;
  }

  it('reports Docs/IntegrationMissing when no reference route exists', async () => {
    const [finding] = await findingsOf([{ kind: 'integrationMissing', directory: 'dist' }]);

    expect(finding).toMatchObject({
      code: 'Docs/IntegrationMissing',
      severity: DiagnosticSeverity.error,
    });
    expect(finding?.fix).toContain("import { stainlexDocs } from './src/stainlex/index.ts';");
    expect(finding?.fix).toContain('plugins: [stainlexDocs()]');
  });

  it('names the first missing pages and counts the rest', async () => {
    const problems = Array.from({ length: 12 }, (_, index) => ({
      kind: 'routeMissing',
      file: `api/${String(index)}/index.html`,
      page: `pets.m${String(index)} (http)`,
    }));

    const findings = await findingsOf(problems);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'Docs/RouteMissing',
      severity: DiagnosticSeverity.error,
      message: 'The built docs site lacks 12 pages of the API reference.',
    });
    const listed = findings[0]?.detail?.split('\n') ?? [];
    expect(listed).toHaveLength(11);
    expect(listed[0]).toBe('api/0/index.html: pets.m0 (http)');
    expect(listed.at(-1)).toBe('and 2 more');
  });

  it('names the method, the snippet and the parser message of a bad sample', async () => {
    const findings = await findingsOf([
      {
        kind: 'sampleInvalid',
        snippet: 'http.curl default',
        stainlessPath: '(resource) pets > (method) list',
        message: 'unexpected EOF',
      },
    ]);

    expect(findings[0]).toMatchObject({
      code: 'Docs/SnippetParseFailed',
      message: '1 HTTP sample of the docs site cannot be parsed.',
      detail: '(resource) pets > (method) list, http.curl default: unexpected EOF',
    });
  });

  it('only notes a site that is built elsewhere, and warns of a missing bash alone', async () => {
    const findings = await findingsOf([
      { kind: 'siteMissing', directory: 'dist' },
      { kind: 'toolMissing', tool: 'bash' },
      { kind: 'toolMissing', tool: 'pwsh' },
    ]);

    expect(findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['Docs/IntegrationMissing', DiagnosticSeverity.note],
      ['Toolchain/NotFound', DiagnosticSeverity.warning],
    ]);
  });

  it('reports a check that stopped by itself', async () => {
    const findings = await findingsOf([]);

    expect(findings[0]).toMatchObject({
      code: 'Docs/SiteBuildFailed',
      message: 'The check of the built docs site stopped before its end (exit code 1).',
      detail: 'a line of something else',
    });
  });
});
