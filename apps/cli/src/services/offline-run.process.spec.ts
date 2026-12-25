import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { resolveSeededCheckEnvironment } from '../../../../tools/lib/seeded-check-environment.mjs';
import { startEgressSentinel } from '../../../../test/support/egress-sentinel.mts';
import type { IEgressSentinel } from '../../../../test/support/interfaces/i-egress-sentinel.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';
import {
  mcpWorkspaceReleaseVersion,
  prepareMcpWorkspace,
  runGit,
  withEmptyCache,
} from './mcp-workspace.spec-support.js';

/** What one command line printed. */
interface IOfflineRun {
  readonly stdout: string;
  readonly stderr: string;
}

/** A clone that lacks the blobs of its older revisions, and the server its `origin` names. */
interface IBloblessClone {
  readonly directory: string;
  readonly recorder: Server;
}

/** One command line in a blobless clone, with every request its `origin` got. */
interface IBloblessRun extends IOfflineRun {
  readonly requests: readonly string[];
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
      // A missing seed fails both runs, each in its own words: name that cause, not the difference it makes.
      expect(online.stderr, 'the online run needs pnpm seed:go and pnpm seed:python').toBe('');
      sentinel.clear();

      const offline = await runCli(workspace, offlineDiff);

      expect(offline).toEqual(online);
      expect(JSON.parse(offline.stdout)).toMatchObject({ isFailing: false });
      expect(offline.stdout).not.toContain('Toolchain/');
      expect(sentinel.attempts).toEqual([]);
    },
  );

  /** The workspace as an SDK repository too, whose entry point changed since the release tag. */
  function prepareReleasedWorkspace(): string {
    const directory = prepareWorkspace(
      '  typescript: { package_name: acme, production_repo: acme/sdk }',
    );
    mkdirSync(join(directory, 'src'));
    for (const entry of ['export const a = 1;\n', 'export const a = 2;\n']) {
      writeFileSync(join(directory, 'src', 'index.ts'), entry);
      runGit(directory, ['add', '-A']);
      runGit(directory, ['commit', '-m', 'feat: change the entry point']);
      if (entry.includes('1')) {
        runGit(directory, ['tag', '--force', `v${mcpWorkspaceReleaseVersion}`]);
      }
    }
    return directory;
  }

  /**
   * Clones the workspace without its blobs (all but `HEAD`'s, or all of them with `--no-checkout`), and sends every
   * fetch from its GitHub `origin` to a recorder on 127.0.0.1.
   */
  async function cloneWithoutBlobs(
    directory: string,
    requests: string[],
    options: readonly string[],
  ): Promise<IBloblessClone> {
    const clone = `${directory}-blobless`;
    runGit(directory, ['config', 'uploadpack.allowFilter', 'true']);
    const source = pathToFileURL(directory).href;
    runGit(directory, ['clone', '--filter=blob:none', ...options, source, clone]);
    const recorder = createServer((request, response) => {
      requests.push(request.url ?? '');
      response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => recorder.listen(0, '127.0.0.1', resolve));
    const address = recorder.address();
    const port = address === null || typeof address === 'string' ? 0 : address.port;
    runGit(clone, ['remote', 'set-url', 'origin', 'https://github.com/acme/sdk.git']);
    const recorded = `url.http://127.0.0.1:${String(port)}/.insteadOf`;
    runGit(clone, ['config', recorded, 'https://github.com/']);
    return { directory: clone, recorder };
  }

  /** Runs one command in a blobless clone, and says what it printed and what its `origin` was asked for. */
  async function runInBloblessClone(args: readonly string[]): Promise<IBloblessRun> {
    const requests: string[] = [];
    const directory = prepareReleasedWorkspace();
    const isExportCheck = args.includes('--check-export');
    const { directory: clone, recorder } = await cloneWithoutBlobs(
      directory,
      requests,
      isExportCheck ? ['--no-checkout'] : [],
    );
    try {
      const run = isExportCheck
        ? await runCli(directory, [...args, '--config-repo', clone])
        : await runCli(clone, args);
      return { ...run, requests };
    } finally {
      recorder.closeAllConnections();
      recorder.close();
    }
  }

  it('records the lazy fetch of an online diff in a blobless clone (the positive control)', async () => {
    const run = await runInBloblessClone(['diff', '--format=json', '--', 'HEAD~1']);

    expect(run.requests).toContain('/acme/sdk.git/info/refs?service=git-upload-pack');
  });

  it.each([
    ['diff --offline', ['diff', '--offline', '--format=json', '--', 'HEAD~1']],
    ['release status', ['release', 'status', '--format=json']],
    ['migrate --check-export', ['migrate', '--format=json', '--check-export']],
  ])('%s fetches nothing in a blobless clone', async (_name, args) => {
    const run = await runInBloblessClone(args);

    expect(run.requests).toEqual([]);
    expect(run.stderr).toContain('git fetch --refetch --no-filter');
  });

  /**
   * Gives a repository a hook, an fsmonitor and a content filter that each record their name when git runs them.
   *
   * @param directory - the repository.
   * @returns reads which ran, each once, sorted.
   */
  function recordPrograms(directory: string): () => readonly string[] {
    const log = `${directory}-programs.log`.replaceAll('\\', '/');
    const record = (name: string): string => `echo ${name} >> '${log}'`;
    const hooks = join(directory, '.git', 'hooks');
    mkdirSync(hooks, { recursive: true });
    for (const hook of ['post-index-change', 'reference-transaction']) {
      writeFileSync(join(hooks, hook), `#!/bin/sh\n${record(hook)}\n`, { mode: 0o755 });
    }
    const monitor = join(hooks, 'monitor').replaceAll('\\', '/');
    writeFileSync(monitor, `#!/bin/sh\n${record('fsmonitor')}\n`, { mode: 0o755 });
    runGit(directory, ['config', 'core.fsmonitor', monitor]);
    runGit(directory, ['config', 'filter.recorded.smudge', `${record('smudge')}; cat`]);
    runGit(directory, ['config', 'filter.recorded.clean', `${record('clean')}; cat`]);
    runGit(directory, ['config', 'filter.recorded.required', 'true']);
    rmSync(log, { force: true });
    return () =>
      existsSync(log)
        ? [
            ...new Set(
              readFileSync(log, 'utf8')
                .split(/\s+/u)
                .filter((name) => name !== ''),
            ),
          ].sort()
        : [];
  }

  it.each([
    ['diff --offline', ['diff', '--offline', '--format=json', '--', 'HEAD~1'], []],
    ['release status', ['release', 'status', '--format=json'], []],
    ['an online diff, but for the filter', ['diff', '--format=json', '--', 'HEAD~1'], ['smudge']],
  ])('%s runs no program the repository configures', async (_name, args, expectedPrograms) => {
    const directory = prepareReleasedWorkspace();
    runGit(directory, ['remote', 'set-url', 'origin', 'https://github.com/acme/sdk.git']);
    writeFileSync(join(directory, '.git', 'info', 'attributes'), '* filter=recorded\n');
    const readPrograms = recordPrograms(directory);

    const run = await runCli(directory, args);

    expect(run.stdout).not.toBe('');
    expect(readPrograms()).toEqual(expectedPrograms);
  });

  it('says that a config kept in Git LFS was read as its pointer', async () => {
    const directory = prepareWorkspace(typescriptTarget);
    const configPath = join(directory, 'stainless.yml');
    const config = readFileSync(configPath, 'utf8');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${'0'.repeat(64)}\nsize 12\n`;
    for (const text of [pointer, config]) {
      writeFileSync(configPath, text);
      runGit(directory, ['commit', '-am', 'chore: move the config in and out of Git LFS']);
    }

    const run = await runCli(directory, ['diff', '--offline', '--format=json', '--', 'HEAD~1']);

    expect(run.stderr).toContain('stainless.yml is a Git LFS pointer');
    expect(run.stderr).toContain('git lfs pull');
  });
});
