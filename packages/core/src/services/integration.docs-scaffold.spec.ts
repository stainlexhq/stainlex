import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IOutputFile } from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { notTypeCheckedOutcome } from '../constants/integrated-tree-check-commands.constant.js';
import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { EnvService } from './env.service.js';
import { IntegratedTreeCheckService } from './integrated-tree-check.service.js';
import { TargetBuildService } from './target-build.service.js';

/** The acme M0 fixture, whose workspace file sends TypeScript to `out/typescript`. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** Git runs several times per build. */
const integrateTimeoutMs = 300_000;

/**
 * Scaffold files under `build --integrate` across stainlex versions (M20 task 1552, from the review of
 * 1543): the rules see the user's branch, not the empty scratch folder, and a scaffold file a later
 * version drops stays the user's. Git is real; the target build is stubbed with a target that owns
 * `src/stainlex/`, under the fixture's one target name. Git makes it a `unit-process` spec.
 */
describe('build --integrate with a target that scaffolds a site', () => {
  let workspace = '';
  let clone = '';
  let build = 0;

  /** Runs git in the clone, isolated from any `GIT_*` variable a hook exported. */
  function git(args: readonly string[], cwd: string = clone): string {
    const child = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd,
      encoding: 'utf8',
      env: new EnvService().resolveIsolatedEnvironment({
        GIT_AUTHOR_NAME: 'spec',
        GIT_AUTHOR_EMAIL: 'spec@example.invalid',
        GIT_COMMITTER_NAME: 'spec',
        GIT_COMMITTER_EMAIL: 'spec@example.invalid',
      }),
    });
    expect(child.status, `git ${args.join(' ')}: ${child.stderr}`).toBe(0);
    return child.stdout;
  }

  /** Commits the user's change onto `next`. */
  function commitOnNext(change: () => void): void {
    git(['switch', '--quiet', 'next']);
    change();
    git(['add', '--all']);
    git(['commit', '--quiet', '-m', 'the user']);
    git(['switch', '--quiet', 'main']);
  }

  /** Lists a branch's files. */
  function filesOn(branch: string): string[] {
    return git(['ls-tree', '-r', '--name-only', branch])
      .split('\n')
      .filter((path) => path !== '');
  }

  /** Runs one `build --integrate` of a target that writes these files. */
  async function integrate(scaffoldFiles: readonly IOutputFile[]): Promise<readonly string[]> {
    build += 1;
    const files = [
      { path: 'src/stainlex/sdk.json', content: `${String(build)}\n` },
      ...scaffoldFiles,
    ];
    vi.spyOn(TargetBuildService.prototype, 'buildTargets').mockImplementation((inputs) => {
      const outputPath = inputs.targetOutputPaths[0]?.outputPath ?? '';
      for (const { path, content } of files) {
        mkdirSync(dirname(join(outputPath, path)), { recursive: true });
        writeFileSync(join(outputPath, path), content);
      }
      return Promise.resolve({
        writtenTargets: [
          {
            target: 'typescript',
            outputPath,
            fileCount: files.length,
            hasCheckCommands: false,
            uncheckedReason: null,
            ownedOutput: { ownedPaths: ['src/stainlex/'], scaffoldFiles },
          },
        ],
        failedTargets: [],
        error: null,
      });
    });
    vi.spyOn(IntegratedTreeCheckService.prototype, 'bindModel').mockReturnValue({
      check: () => Promise.resolve(notTypeCheckedOutcome),
    });
    const configPath = join(workspace, 'stainless.yml');
    writeFileSync(configPath, `${readFileSync(configPath, 'utf8')}# build ${String(build)}\n`);
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });

    const outcome = await core.build({ ...createAcmeBuildRequest(workspace), isIntegrating: true });

    expect(outcome.error).toBeNull();
    return outcome.diagnostics.map(({ code }) => code);
  }

  const packageJson: IOutputFile = {
    path: 'package.json',
    content: '{}\n',
    scaffold: { presentWhenAnyOf: [] },
  };
  const astroConfig: IOutputFile = {
    path: 'astro.config.mjs',
    content: 'generated\n',
    scaffold: { presentWhenAnyOf: ['astro.config.ts'] },
  };

  beforeEach(() => {
    build = 0;
    workspace = join(mkdtempSync(join(tmpdir(), 'stainlex-integrate-scaffold-')), 'workspace');
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainless.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, production_repo: acme/acme-docs#main }',
      ),
    );
    const remote = join(workspace, '..', 'remotes', 'acme', 'acme-docs.git');
    clone = join(workspace, 'out', 'typescript');
    mkdirSync(remote, { recursive: true });
    mkdirSync(clone, { recursive: true });
    git(['init', '--quiet', '--bare', '--initial-branch=main'], remote);
    git(['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(clone, 'README.md'), '# acme\n');
    git(['add', '--all']);
    git(['commit', '--quiet', '-m', 'first']);
    git(['branch', 'generated']);
    git(['branch', 'next']);
    git(['remote', 'add', 'origin', remote]);
    git(['push', '--quiet', 'origin', 'main', 'generated', 'next']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(join(workspace, '..'), { recursive: true, force: true });
  });

  it(
    'adds no scaffold file of a later version when the user has its equivalent',
    async () => {
      await integrate([packageJson]);
      commitOnNext(() => writeFileSync(join(clone, 'astro.config.ts'), 'mine\n'));

      const codes = await integrate([packageJson, astroConfig]);

      expect(codes).toContain('Docs/ScaffoldKept');
      expect(filesOn('next')).not.toContain('astro.config.mjs');
      expect(filesOn('generated')).not.toContain('astro.config.mjs');
      expect(git(['show', 'next:astro.config.ts'])).toBe('mine\n');
      expect(git(['show', 'next:src/stainlex/sdk.json'])).toBe('2\n');
    },
    integrateTimeoutMs,
  );

  it(
    "leaves the user's own file of a later scaffold path alone, with no conflict",
    async () => {
      await integrate([packageJson]);
      commitOnNext(() => writeFileSync(join(clone, 'astro.config.mjs'), 'mine\n'));

      const codes = await integrate([packageJson, astroConfig]);

      expect(codes).not.toContain('Repo/ConflictPrOpened');
      expect(git(['show', 'next:astro.config.mjs'])).toBe('mine\n');
      expect(git(['show', 'next:src/stainlex/sdk.json'])).toBe('2\n');
    },
    integrateTimeoutMs,
  );

  it(
    "never deletes a scaffold file a later version drops from the user's branch",
    async () => {
      await integrate([packageJson, astroConfig]);

      await integrate([packageJson]);

      expect(git(['show', 'next:astro.config.mjs'])).toBe('generated\n');
      expect(filesOn('generated')).toContain('astro.config.mjs');
      expect(git(['show', 'next:src/stainlex/sdk.json'])).toBe('2\n');
    },
    integrateTimeoutMs,
  );

  it(
    'never brings back a scaffold file the user deleted, when a later version changes it too',
    async () => {
      await integrate([packageJson, astroConfig]);
      commitOnNext(() => {
        rmSync(join(clone, 'astro.config.mjs'));
      });

      const codes = await integrate([packageJson, { ...astroConfig, content: 'newer\n' }]);

      expect(codes).not.toContain('Repo/ConflictPrOpened');
      expect(filesOn('next')).not.toContain('astro.config.mjs');
    },
    integrateTimeoutMs,
  );

  it(
    "checks the user's version of a scaffold file on the branch it integrates onto",
    async () => {
      const inspectKept = vi.fn(() => []);
      const inspected = { ...packageJson, scaffold: { presentWhenAnyOf: [], inspectKept } };
      expect(await integrate([inspected])).not.toContain('Docs/ScaffoldKept');
      commitOnNext(() => writeFileSync(join(clone, 'package.json'), '{ "mine": true }\n'));

      const codes = await integrate([inspected]);

      expect(codes).toContain('Docs/ScaffoldKept');
      expect(inspectKept.mock.calls).toEqual([['{ "mine": true }\n']]);
    },
    integrateTimeoutMs,
  );

  it(
    'still deletes an owned file a later version drops',
    async () => {
      await integrate([{ path: 'src/stainlex/old.ts', content: 'old\n' }]);
      expect(filesOn('next')).toContain('src/stainlex/old.ts');

      await integrate([]);

      expect(filesOn('next')).not.toContain('src/stainlex/old.ts');
    },
    integrateTimeoutMs,
  );
});
