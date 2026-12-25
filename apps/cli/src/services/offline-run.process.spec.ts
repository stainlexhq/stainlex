import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { resolveSeededCheckEnvironment } from '../../../../tools/lib/seeded-check-environment.mjs';
import { startEgressSentinel } from '../../../../test/support/egress-sentinel.mts';
import type { IEgressSentinel } from '../../../../test/support/interfaces/i-egress-sentinel.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';
import { prepareMcpWorkspace, runGit, withEmptyCache } from './mcp-workspace.spec-support.js';

/** What one command line printed. */
interface IOfflineRun {
  readonly stdout: string;
  readonly stderr: string;
}

const typescriptTarget = '  typescript: { package_name: acme }';
const goTarget =
  '  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme } }';
const pythonTarget = '  python: { package_name: acme }';

const offlineDiff = ['diff', '--offline', '--format=json', '--', 'HEAD'];

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** A command builds both sides of a diff with real toolchains, on a machine other lanes load. */
const runTimeoutMs = 600_000;

/**
 * `--offline` through the real pipeline and the real toolchains: an empty Go module cache, an empty
 * stainlex cache, and every request a child makes sent to a proxy on 127.0.0.1 that records and
 * refuses it. Nothing ever leaves the machine, whichever way a test goes.
 */
describe('an offline run reaches no network', { timeout: runTimeoutMs }, () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-offline-run-'));
  let counter = 0;
  let sentinel: IEgressSentinel;
  withEmptyCache();

  beforeEach(async () => {
    counter += 1;
    sentinel = await startEgressSentinel();
    const stubbed = new Set<string>();
    for (const [name, value] of Object.entries(sentinel.environment)) {
      // Windows keeps one variable per name whatever its case, so each is stubbed once.
      if (!stubbed.has(name.toUpperCase()) || process.platform !== 'win32') {
        stubbed.add(name.toUpperCase());
        vi.stubEnv(name, value);
      }
    }
    vi.stubEnv('GOMODCACHE', join(root, `modules-${String(counter)}`));
    vi.stubEnv('GOFLAGS', '-modcacherw');
    vi.stubEnv('GOPROXY', 'https://goproxy.invalid');
    vi.stubEnv('GOSUMDB', 'off');
    vi.stubEnv('GOPRIVATE', '');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await sentinel.stop();
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** The MCP workspace with one target, committed. */
  function prepareWorkspace(target: string): string {
    const directory = join(root, `project-${String(counter)}`);
    mkdirSync(directory);
    const workspace = prepareMcpWorkspace(directory);
    const configPath = join(workspace.directory, 'stainless.yml');
    writeFileSync(
      configPath,
      replaceOnce(readFileSync(configPath, 'utf8'), typescriptTarget, target),
    );
    const name = target.trim().split(':')[0] ?? '';
    const workspaceFile = { targets: { [name]: { output_path: `../../sdks/${name}` } } };
    mkdirSync(join(workspace.directory, '.stainlex'));
    writeFileSync(
      join(workspace.directory, '.stainlex', 'workspace.json'),
      JSON.stringify(workspaceFile),
    );
    runGit(workspace.directory, ['add', '-A']);
    runGit(workspace.directory, ['commit', '-m', 'chore: choose the target']);
    return workspace.directory;
  }

  async function runCli(directory: string, args: readonly string[]): Promise<IOfflineRun> {
    const reporter = new CapturingReporter();
    await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], directory);
    return { stdout: reporter.stdout, stderr: reporter.stderr };
  }

  it('records the Go module requests of an online diff (the positive control)', async () => {
    await runCli(prepareWorkspace(goTarget), ['diff', '--format=json', '--', 'HEAD']);

    expect(sentinel.attempts).toContainEqual({ source: 'proxy', target: 'goproxy.invalid:443' });
  });

  it.each([
    ['diff', ['diff', '--offline', '--format=json', '--', 'HEAD'], ''],
    ['build', ['build', '--offline', '--format=json'], ''],
    ['diff with every module private', ['diff', '--offline', '--format=json', '--', 'HEAD'], '*'],
  ])(
    '%s --offline with a cold Go module cache requests nothing and says what to do',
    async (_name, args, privateModules) => {
      vi.stubEnv('GOPRIVATE', privateModules);

      const run = await runCli(prepareWorkspace(goTarget), args);

      expect(sentinel.attempts).toEqual([]);
      const printed = run.stdout + run.stderr;
      expect(printed).toContain('The go SDK was not checked: this run is offline');
      expect(printed).toContain('go mod download');
    },
  );

  it('build --offline reports the cold Go module cache as Toolchain/EnvironmentUnavailable', async () => {
    const run = await runCli(prepareWorkspace(goTarget), ['build', '--offline', '--format=json']);

    expect(run.stdout).toContain('"code": "Toolchain/EnvironmentUnavailable"');
    expect(run.stdout).not.toContain('LinterCommandError');
  });

  it('diff --offline with a cold Python environment requests nothing', async () => {
    const run = await runCli(prepareWorkspace(pythonTarget), offlineDiff);

    expect(run.stderr).toContain('The python SDK was not checked');
    expect(sentinel.attempts).toEqual([]);
  });

  it.each([
    ['typescript', typescriptTarget],
    ['python', pythonTarget],
    ['go', goTarget],
  ])(
    'diff --offline of a %s target with a warm cache checks it, requesting nothing',
    async (_name, target) => {
      for (const [name, value] of Object.entries(resolveSeededCheckEnvironment(repositoryRoot))) {
        vi.stubEnv(name, value);
      }
      const workspace = prepareWorkspace(target);
      const online = await runCli(workspace, ['diff', '--format=json', '--', 'HEAD']);
      sentinel.clear();

      const offline = await runCli(workspace, offlineDiff);

      expect(offline).toEqual(online);
      expect(JSON.parse(offline.stdout)).toMatchObject({ isFailing: false });
      expect(offline.stdout).not.toContain('Toolchain/');
      expect(sentinel.attempts).toEqual([]);
    },
  );
});
