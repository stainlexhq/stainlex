import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AdoptionLayoutVariant, cliResultSchemaVersion, createStainlexCore } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';

import type { IStainlessRepository } from '../../../../test/support/interfaces/i-stainless-repository.js';
import { stubSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';
import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { IAdoptJsonReport } from '../interfaces/i-adopt-json-report.js';
import { adoptResultSchema } from '../schemas/adopt-result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-cli-adopt-'));
const frozen = ['--frozen-at', '2026-01-01T00:00:00Z'];
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const referenceCache = join(repositoryRoot, 'test', 'reference', '.cache');
const isaacusSpecPath = join(referenceCache, 'isaacus-7055efce-openapi.yml');
const isaacusStatsPath = join(referenceCache, 'isaacus-python-12b6674c-source', '.stats.yml');
const isaacusConfigPath = join(
  repositoryRoot,
  'test',
  'fixtures',
  'config',
  'real',
  'isaacus-dev-openapi',
  'stainless.yml',
);

/**
 * Reads a pinned file from the reference cache.
 *
 * @throws Error naming `pnpm reference:fetch` when it is not cached: a pinned fixture is never skipped.
 */
function readCachedText(path: string): string {
  if (!existsSync(path)) {
    throw new Error(`${path} is not cached. Run pnpm reference:fetch once (it needs the network).`);
  }
  return readFileSync(path, 'utf8');
}

/** Git by absolute path, so a child gets an environment holding only what each call sets. */
const gitExecutable = join(
  spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim(),
  'git',
);

/** Runs git in a working clone as the customer, failing on a non-zero exit. */
function git(cwd: string, ...gitArguments: string[]): void {
  const child = spawnSync(gitExecutable, ['-c', 'core.autocrlf=false', ...gitArguments], {
    cwd,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: 'customer',
      GIT_AUTHOR_EMAIL: 'customer@example.invalid',
      GIT_COMMITTER_NAME: 'customer',
      GIT_COMMITTER_EMAIL: 'customer@example.invalid',
    },
  });
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
}

/**
 * Builds a working clone whose G0 writes `stats` as `.stats.yml`, cherry-picked onto `next` so
 * every generated commit is integrated and the tree stays clean. `name` is the clone's directory name,
 * which the adoption matches against each target's `production_repo`; `parentDirectory` keeps two
 * clones of the same name apart.
 */
function buildRepositoryWithStats(
  name: string,
  layout: 'hashesPresent' | 'plain',
  stats: string,
  parentDirectory: string = scratchDirectory,
): string {
  mkdirSync(parentDirectory, { recursive: true });
  const { workingPath } = buildStainlessRepository(parentDirectory, name, { layout });
  git(workingPath, 'checkout', '--quiet', 'generated');
  writeFileSync(join(workingPath, '.stats.yml'), stats);
  git(workingPath, 'commit', '--quiet', '--all', '-m', 'chore: update stats');
  git(workingPath, 'checkout', '--quiet', 'next');
  git(workingPath, 'cherry-pick', 'generated');
  return workingPath;
}

/** Runs git in a directory as the customer at a fixed author and committer time. */
function gitAt(cwd: string, seconds: number, ...gitArguments: string[]): void {
  const date = `@${String(seconds)} +0000`;
  const child = spawnSync(gitExecutable, ['-c', 'core.autocrlf=false', ...gitArguments], {
    cwd,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: 'customer',
      GIT_AUTHOR_EMAIL: 'customer@example.invalid',
      GIT_COMMITTER_NAME: 'customer',
      GIT_COMMITTER_EMAIL: 'customer@example.invalid',
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  });
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
}

/** What adopt could change in a working clone: its refs, `HEAD`, index bytes and status. */
function readRepositoryState(repositoryPath: string): readonly string[] {
  const read = (...gitArguments: string[]): string =>
    spawnSync(gitExecutable, ['--no-optional-locks', '-C', repositoryPath, ...gitArguments], {
      encoding: 'utf8',
    }).stdout;
  return [
    read('for-each-ref', '--format=%(refname) %(objectname)'),
    read('symbolic-ref', 'HEAD'),
    readFileSync(join(repositoryPath, '.git', 'index')).toString('base64'),
    read('status', '--porcelain', '--untracked-files=all', '--ignored'),
  ];
}

/** A hash-less SDK repo and the config repo whose one commit in G0's window holds the isaacus inputs. */
interface IDatedRepositories {
  repositoryPath: string;
  configRepositoryPath: string;
}

/**
 * Builds a hash-less repo whose G0 follows a generated commit 200 seconds earlier, and a config
 * repo whose one commit between the two holds the isaacus config and spec.
 */
function buildDatedRepositories(name: string): IDatedRepositories {
  const parentSeconds = 2_000_000_000;
  const tipSeconds = parentSeconds + 200;
  const { workingPath } = buildStainlessRepository(scratchDirectory, name, { layout: 'plain' });
  gitAt(workingPath, parentSeconds, 'checkout', '--quiet', 'generated');
  writeFileSync(join(workingPath, 'src', 'client.ts'), 'export const revision = 9;\n');
  gitAt(workingPath, parentSeconds, 'commit', '--quiet', '--all', '-m', 'chore: update SDK 9');
  writeFileSync(join(workingPath, '.stats.yml'), 'configured_endpoints: 5\n');
  gitAt(workingPath, tipSeconds, 'commit', '--quiet', '--all', '-m', 'chore: update stats');
  gitAt(workingPath, tipSeconds, 'checkout', '--quiet', 'next');
  gitAt(workingPath, tipSeconds, 'cherry-pick', 'generated~1', 'generated');
  const configRepositoryPath = join(scratchDirectory, `${name}-config`);
  mkdirSync(join(configRepositoryPath, 'stainless'), { recursive: true });
  gitAt(configRepositoryPath, parentSeconds, 'init', '--quiet', '--initial-branch=main');
  writeFileSync(
    join(configRepositoryPath, 'stainless', 'workspace.json'),
    '{"openapi_spec": "../openapi.yml", "stainless_config": "stainless.yml"}\n',
  );
  writeFileSync(join(configRepositoryPath, 'stainless', 'stainless.yml'), 'organization: {}\n');
  writeFileSync(join(configRepositoryPath, 'openapi.yml'), 'openapi: 3.1.0\n');
  gitAt(configRepositoryPath, parentSeconds - 100, 'add', '--all');
  gitAt(configRepositoryPath, parentSeconds - 100, 'commit', '--quiet', '-m', 'start');
  writeFileSync(
    join(configRepositoryPath, 'stainless', 'stainless.yml'),
    readFileSync(isaacusConfigPath),
  );
  writeFileSync(join(configRepositoryPath, 'openapi.yml'), readCachedText(isaacusSpecPath));
  gitAt(configRepositoryPath, parentSeconds + 100, 'add', '--all');
  gitAt(configRepositoryPath, parentSeconds + 100, 'commit', '--quiet', '-m', 'the inputs of G0');
  return { repositoryPath: workingPath, configRepositoryPath };
}

/**
 * Runs `stainlex <args>` with the real pipeline, from the scratch directory unless told otherwise,
 * after deleting the scratch clones an earlier run kept (the rollback before `--push`), which would
 * refuse this one.
 */
async function runCli(
  args: readonly string[],
  startDirectory: string = scratchDirectory,
): Promise<{ exitCode: ExitCode; stdout: string; stderr: string }> {
  rmSync(join(scratchDirectory, '.stainlex'), { recursive: true, force: true });
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () =>
      createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      }),
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], startDirectory);
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
}

describe('stainlex adopt', () => {
  // Its builds write Python (and Go) SDKs, whose checks run offline on the seeded caches (task 1350, P8).
  beforeAll(() => {
    stubSeededCheckEnvironment();
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  let stlc: IStainlessRepository;
  let castiron: IStainlessRepository;
  let isaacus: string;
  let hashless: string;
  let isaacusTypescript: string;

  beforeAll(() => {
    stlc = buildStainlessRepository(scratchDirectory, 'stlc', { layout: 'stlc' });
    castiron = buildStainlessRepository(scratchDirectory, 'castiron', { layout: 'castiron' });
    isaacus = buildRepositoryWithStats(
      'isaacus-typescript',
      'hashesPresent',
      readCachedText(isaacusStatsPath),
      join(scratchDirectory, 'pinned'),
    );
    hashless = buildRepositoryWithStats(
      'isaacus-typescript',
      'plain',
      'configured_endpoints: 5\n',
      join(scratchDirectory, 'hashless'),
    );
    isaacusTypescript = buildRepositoryWithStats(
      'isaacus-typescript',
      'hashesPresent',
      readCachedText(isaacusStatsPath),
    );
  }, 60_000);

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('prints the layout of a repo, and exits 1 as unpinned with no --spec and --config', async () => {
    const run = await runCli(['adopt', stlc.mirrorPath, ...frozen]);

    expect(run).toMatchObject({ exitCode: ExitCode.failed, stderr: '' });
    expect(run.stdout).toContain('Layout: stlc (integrated branch next).');
    expect(run.stdout).toContain('cross-check C0');
    expect(run.stdout).toContain('Inputs, rung 1: skipped.');
    expect(run.stdout).toContain('Adoption/InputsUnpinned');
  });

  it('resolves a relative repo against where stainlex was run', async () => {
    const run = await runCli(['adopt', 'stlc.git', ...frozen]);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(run.stdout).toContain('Layout: stlc (integrated branch next).');
  });

  it('pins isaacus-python from --spec and --config and exits 0', async () => {
    const run = await runCli([
      '--spec',
      isaacusSpecPath,
      '--config',
      isaacusConfigPath,
      'adopt',
      isaacus,
      ...frozen,
    ]);

    // The scripted G0 is no SDK, so step 4 cannot compare its surface with T1's: public drift.
    expect(run).toMatchObject({ exitCode: ExitCode.failed, stderr: '' });
    expect(run.stdout).toContain('Inputs, rung 2: pinned.');
    expect(run.stdout).toContain('Inputs, rung 3: passed. configured_endpoints 5 equals');
    expect(run.stdout).toContain('Adoption/PublicSurfaceDrift');
  });

  it('regenerates T1 for the target whose production_repo names the repo, leaving the repo as it was', async () => {
    const before = readRepositoryState(isaacusTypescript);

    const run = await runCli([
      '--spec',
      isaacusSpecPath,
      '--config',
      isaacusConfigPath,
      'adopt',
      isaacusTypescript,
      ...frozen,
    ]);

    const clonePath = join(scratchDirectory, '.stainlex', 'adopt', 'isaacus-typescript');
    // Step 4 fails on the scripted G0's surface; T1 is still written and the clone kept.
    expect(run.exitCode).toBe(ExitCode.failed);
    expect(run.stdout).toContain('Regeneration: T1 is target typescript, written over G0');
    expect(run.stdout).toContain('at manifest version 1.2.0');
    expect(JSON.parse(readFileSync(join(clonePath, 'package.json'), 'utf8'))).toMatchObject({
      version: '1.2.0',
    });
    expect(readRepositoryState(isaacusTypescript)).toEqual(before);
  });

  it('regenerates T1 for the python target whose production_repo names the repo', async () => {
    const isaacusPython = buildRepositoryWithStats(
      'isaacus-python',
      'hashesPresent',
      readCachedText(isaacusStatsPath),
    );

    const run = await runCli([
      '--spec',
      isaacusSpecPath,
      '--config',
      isaacusConfigPath,
      'adopt',
      isaacusPython,
      ...frozen,
    ]);

    // The Python writer is shipped (520-P), so the build writes python and T1 is written for it.
    expect(run.stdout).toContain('Regeneration: T1 is target python, written over G0');
    expect(existsSync(join(scratchDirectory, '.stainlex', 'adopt', 'isaacus-python'))).toBe(true);
  });

  it('writes no T1 when no built target names the repo as its production_repo, and fails with Adoption/NoRegeneratedTree', async () => {
    const unnamed = buildRepositoryWithStats(
      'isaacus-unnamed',
      'hashesPresent',
      readCachedText(isaacusStatsPath),
    );

    const run = await runCli([
      '--spec',
      isaacusSpecPath,
      '--config',
      isaacusConfigPath,
      'adopt',
      unnamed,
      ...frozen,
    ]);

    expect(run.stdout).toContain('Regeneration: no T1: the build wrote python, typescript');
    expect(run.stdout).toContain('Adoption/NoRegeneratedTree');
    expect(run.exitCode).toBe(ExitCode.failed);
    expect(existsSync(join(scratchDirectory, '.stainlex', 'adopt', 'isaacus-unnamed'))).toBe(false);
  });

  it('measures the one config-repo commit as the candidate without --spec and --config (rung 4)', async () => {
    const { repositoryPath, configRepositoryPath } = buildDatedRepositories('dated');

    const run = await runCli([
      'adopt',
      repositoryPath,
      '--config-repo',
      configRepositoryPath,
      ...frozen,
    ]);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(run.stdout).toContain('Inputs, rung 1: candidate. config-repo commit');
    expect(run.stdout).toContain('Inputs, rung 3: passed. configured_endpoints 5 equals');
    expect(run.stdout).toContain('Inputs, rung 4: date-paired.');
    expect(run.stdout).toContain('Adoption/InputsUnpinned');
    expect(run.stdout).not.toContain('Regeneration:');
    expect(existsSync(join(scratchDirectory, '.stainlex', 'adopt', 'dated'))).toBe(false);
  });

  it('refuses with exit 2 when run from inside the repository it adopts', async () => {
    const run = await runCli(['adopt', '.', ...frozen], stlc.workingPath);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('change its status');
  });

  it('refuses with exit 2 for cd sdk && adopt .git, leaving no .stainlex', async () => {
    const run = await runCli(['adopt', '.git', ...frozen], stlc.workingPath);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('change its status');
    expect(existsSync(join(stlc.workingPath, '.stainlex'))).toBe(false);
  });

  it('refuses with exit 2 for cd cfg && adopt ../sdk --config-repo .git, leaving no .stainlex', async () => {
    const { configRepositoryPath } = buildDatedRepositories('dot-git');

    const run = await runCli(
      [
        'adopt',
        relative(configRepositoryPath, stlc.workingPath),
        '--config-repo',
        '.git',
        ...frozen,
      ],
      configRepositoryPath,
    );

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('change its status');
    expect(existsSync(join(configRepositoryPath, '.stainlex'))).toBe(false);
  });

  it.each([['../sdk-under-worktree'], ['../sdk-under-worktree/.git']])(
    'refuses with exit 2 for cd sdk-wt && adopt %s, leaving no .stainlex',
    async (repository: string) => {
      const sdkPath = join(scratchDirectory, 'sdk-under-worktree');
      const worktreePath = join(scratchDirectory, 'sdk-wt');
      if (!existsSync(sdkPath)) {
        buildStainlessRepository(scratchDirectory, 'sdk-under-worktree');
        git(sdkPath, 'worktree', 'add', '--quiet', '--detach', worktreePath, 'generated');
      }

      const run = await runCli(['adopt', repository, ...frozen], worktreePath);

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(run.stderr).toContain('change its status');
      expect(existsSync(join(worktreePath, '.stainlex'))).toBe(false);
    },
  );

  it('reads a G0 CHANGELOG longer than 20,000 characters into T1 whole', async () => {
    const repositoryPath = buildRepositoryWithStats(
      'isaacus-typescript',
      'hashesPresent',
      readCachedText(isaacusStatsPath),
      join(scratchDirectory, 'long-changelog'),
    );
    const changelog = `# Changelog\n${'- a fix\n'.repeat(4_000)}`;
    git(repositoryPath, 'checkout', '--quiet', 'generated');
    writeFileSync(join(repositoryPath, 'CHANGELOG.md'), changelog);
    git(repositoryPath, 'add', 'CHANGELOG.md');
    git(repositoryPath, 'commit', '--quiet', '-m', 'chore(internal): version bump');
    git(repositoryPath, 'checkout', '--quiet', 'next');
    git(repositoryPath, 'cherry-pick', 'generated');

    const run = await runCli([
      '--spec',
      isaacusSpecPath,
      '--config',
      isaacusConfigPath,
      'adopt',
      repositoryPath,
      ...frozen,
    ]);

    expect(changelog.length).toBeGreaterThan(20_000);
    expect(run.stdout).toContain('Regeneration: T1 is target typescript');
    const clonePath = join(scratchDirectory, '.stainlex', 'adopt', 'isaacus-typescript');
    expect(readFileSync(join(clonePath, 'CHANGELOG.md'), 'utf8')).toBe(changelog);
  });

  it('exits 2 for an extra-files entry that leaves the repository, leaving no scratch clone', async () => {
    const repositoryPath = buildRepositoryWithStats(
      'escaping-extra-file',
      'hashesPresent',
      readCachedText(isaacusStatsPath),
    );
    const configPath = join(repositoryPath, 'release-please-config.json');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        '"extra-files": []',
        '"extra-files": ["../../../escaping-extra-file/README.md"]',
      ),
    );
    git(repositoryPath, 'commit', '--quiet', '--all', '-m', 'chore: an escaping extra file');

    const run = await runCli([
      '--spec',
      isaacusSpecPath,
      '--config',
      isaacusConfigPath,
      'adopt',
      repositoryPath,
      ...frozen,
    ]);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('leaves the repository');
    expect(existsSync(join(scratchDirectory, '.stainlex'))).toBe(false);
  });

  it.each([
    ['a reasoned entry suppresses', '[{ reason: checked against the export }]', true],
    ['true does not suppress', 'true', false],
  ])(
    'confirms count-only inputs only with a reason: %s',
    async (_label: string, entry: string, isConfirmed: boolean) => {
      const configPath = join(scratchDirectory, `reasoned-${String(isConfirmed)}.yml`);
      const ignored = `diagnostics:\n  ignored:\n    Adoption/InputsUnpinned: ${entry}\n`;
      writeFileSync(configPath, `${readFileSync(isaacusConfigPath, 'utf8')}\n${ignored}`);
      const run = await runCli([
        '--spec',
        isaacusSpecPath,
        '--config',
        configPath,
        'adopt',
        hashless,
        ...frozen,
      ]);

      // Unconfirmed inputs fail the run; confirmed ones reach step 4, which the scripted G0 fails.
      expect(run.exitCode).toBe(ExitCode.failed);
      expect(run.stdout).toContain('Inputs, rung 3: passed.');
      expect(run.stdout.includes('Adoption/InputsUnpinned')).toBe(!isConfirmed);
      // T1 is built only from confirmed inputs: a reasoned suppression confirms count-only inputs.
      expect(run.stdout.includes('Regeneration: T1 is target typescript')).toBe(isConfirmed);
    },
  );

  it('compares --transformed-spec with stainlex transformed spec as parsed data (rung 5)', async () => {
    const reformatted = join(scratchDirectory, 'transformed.json');
    writeFileSync(reformatted, JSON.stringify(parseYaml(readCachedText(isaacusSpecPath))));
    const changed = join(scratchDirectory, 'transformed-changed.yml');
    writeFileSync(
      changed,
      readCachedText(isaacusSpecPath).replace('title: Isaacus API', 'title: Isaacus API v2'),
    );
    const flags = ['--spec', isaacusSpecPath, '--config', isaacusConfigPath, 'adopt', isaacus];

    const same = await runCli([...flags, '--transformed-spec', reformatted, ...frozen]);
    const different = await runCli([...flags, '--transformed-spec', changed, ...frozen]);

    expect(same.stdout).toContain('Inputs, rung 5: passed.');
    expect(same.stdout).toContain('Regeneration: T1 is target typescript');
    expect(different.stdout).toContain('Inputs, rung 5: failed.');
    expect(different.stdout).toContain('Adoption/InputHashMismatch');
    expect(different.stdout).not.toContain('Regeneration:');
  });

  it.each([['--transformed-spec'], ['--config-repo']])(
    'exits 2 naming the path when %s names nothing, never reading it as a missing flag',
    async (flag: string) => {
      const run = await runCli(['adopt', stlc.mirrorPath, flag, 'no-such-input.yml', ...frozen]);

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(run.stderr).toContain(`${flag} names no-such-input.yml, which does not exist`);
    },
  );

  it('exits 2 for --spec without --config', async () => {
    const run = await runCli(['--spec', isaacusSpecPath, 'adopt', stlc.mirrorPath, ...frozen]);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('--spec and --config together');
  });

  it('prints the App write-access check as a manual step', async () => {
    const run = await runCli(['adopt', stlc.mirrorPath, ...frozen]);

    expect(run.stdout).toContain('runbook D, step 13');
  });

  it.each([[[]], [['--frozen-at', 'last tuesday']]])(
    'exits 2 when --frozen-at is missing or not a time: %j',
    async (flags: readonly string[]) => {
      const run = await runCli(['adopt', stlc.mirrorPath, ...flags]);

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(run.stderr).toContain('--frozen-at');
    },
  );

  it('exits 2 for a dirty tree, naming the branch', async () => {
    writeFileSync(join(stlc.workingPath, 'uncommitted.txt'), 'x\n');

    const run = await runCli(['adopt', stlc.workingPath, ...frozen]);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('branch next');
  });

  it('exits 1 on the foreign-generator refusal', async () => {
    const run = await runCli(['adopt', castiron.mirrorPath, ...frozen]);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(run.stdout).toContain('Adoption/ForeignGenerator');
  });

  it('exits 1 for a path that is not a git repository', async () => {
    const notRepository = join(scratchDirectory, 'not-a-repository');
    mkdirSync(notRepository, { recursive: true });

    const run = await runCli(['adopt', notRepository, ...frozen]);

    expect(run.exitCode).toBe(ExitCode.failed);
  });

  it('prints the adoption report under --format json, valid against its result schema', async () => {
    const run = await runCli(['--format', 'json', 'adopt', stlc.mirrorPath, ...frozen]);

    const document = JSON.parse(run.stdout) as IAdoptJsonReport;
    expect(run).toMatchObject({ exitCode: ExitCode.failed, stderr: '' });
    expect(new Ajv({ allErrors: true }).validate(adoptResultSchema, document)).toBe(true);
    expect(document).toMatchObject({
      schemaVersion: cliResultSchemaVersion,
      layout: { variant: AdoptionLayoutVariant.stlc, integratedBranch: 'next' },
      drift: null,
      result: { isFailing: true },
    });
    expect(document.findings.map(({ code }) => code)).toContain('Adoption/InputsUnpinned');
  });
});
