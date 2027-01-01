import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore, EnvService } from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The sentinel's text: the spec checks the clone's working tree keeps it byte for byte. */
const sentinelText = 'hand-written notes\n';

/** One CLI run: its exit code and what it printed. */
interface IIntegrateRun {
  exitCode: ExitCode;
  stdout: string;
}

/**
 * Runs git in a directory in an isolated environment, so no `GIT_*` variable a git hook exported reaches it.
 *
 * @param cwd - where it runs.
 * @param args - the subcommand and its arguments.
 * @returns what it printed on stdout, trimmed.
 */
function git(cwd: string, args: readonly string[]): string {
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
  return child.stdout.trim();
}

/** `src/version.ts` as stainlex 0.5.0 wrote it, with no release marker. */
const renderOldVersionFile = (text: string): string =>
  [
    '// File generated from our OpenAPI spec by stainlex 0.5.0.',
    '',
    '/**',
    " * The SDK's version, sent as `X-Stainless-Package-Version` and in the `User-Agent`. It is the first",
    ' * version of a new SDK until its releases set their own.',
    ' */',
    `export const VERSION = '${text}';`,
    '',
  ].join('\n');

/**
 * `stainlex build --integrate` through the real pipeline: the acme fixture, whose TypeScript output
 * path is a local clone of a local bare repository named `acme/acme-sdk.git`. Every repository is
 * temporary and removed after each test. One build runs `tsc`, so the file is a `unit-process`
 * spec.
 */
describe('stainlex build --integrate', () => {
  let root: string;
  let workspace: string;
  let clone: string;
  let remote: string;

  /**
   * Runs the CLI in the workspace.
   *
   * @param args - the arguments after `stainlex`.
   * @param format - `--format`.
   */
  async function runCli(args: readonly string[], format = 'json'): Promise<IIntegrateRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args, '--format', format], workspace);
    return { exitCode, stdout: reporter.stdout };
  }

  /**
   * Commits one file on the clone's `generated` branch through a scratch worktree, so the
   * checkout stays on `main`.
   *
   * @param path - the file's path.
   * @param content - its content.
   * @returns the new commit.
   */
  function commitOnGenerated(path: string, content: string): string {
    const scratch = join(root, 'generated-worktree');
    git(clone, ['worktree', 'add', '--quiet', scratch, 'generated']);
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), content);
    git(scratch, ['add', '--all']);
    git(scratch, ['commit', '--quiet', '-m', 'generated change']);
    const commit = git(scratch, ['rev-parse', 'HEAD']);
    git(clone, ['worktree', 'remove', '--force', scratch]);
    return commit;
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-build-integrate-spec-'));
    workspace = join(root, 'workspace');
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainlex.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }',
      ),
    );
    remote = join(root, 'remotes', 'acme', 'acme-sdk.git');
    mkdirSync(remote, { recursive: true });
    git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    git(remote, ['config', 'receive.denyNonFastForwards', 'true']);
    clone = join(workspace, 'out', 'typescript');
    mkdirSync(clone, { recursive: true });
    git(clone, ['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(clone, 'README.md'), '# acme\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'first']);
    git(clone, ['branch', 'generated']);
    writeFileSync(join(clone, 'custom.ts'), 'export const custom = 1;\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'custom code']);
    git(clone, ['branch', 'next']);
    git(clone, ['remote', 'add', 'origin', remote]);
    git(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
    writeFileSync(join(clone, 'notes.txt'), sentinelText);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it('commits the build onto generated, integrates it onto next, and leaves the checkout and main alone', async () => {
    const mainBefore = git(clone, ['rev-parse', 'main']);
    const generatedBefore = git(clone, ['rev-parse', 'generated']);
    const temporaryRoot = join(root, 'tmp');
    mkdirSync(temporaryRoot);
    for (const name of ['TMPDIR', 'TEMP', 'TMP']) {
      vi.stubEnv(name, temporaryRoot);
    }

    const run = await runCli(['build', '--integrate', '--skip-tests']);

    expect(JSON.parse(run.stdout)).toMatchObject({
      isFailing: false,
      error: null,
      writtenTargets: [{ target: 'typescript', committedBranch: 'generated' }],
    });
    expect(run.exitCode).toBe(ExitCode.success);
    const generatedAfter = git(clone, ['rev-parse', 'generated']);
    expect(generatedAfter).not.toBe(generatedBefore);
    expect(git(clone, ['rev-list', '--count', `${generatedBefore}..generated`])).toBe('1');
    expect(git(clone, ['ls-tree', '--name-only', 'generated', '--', 'package.json'])).toBe(
      'package.json',
    );
    expect(git(clone, ['log', '-1', '--format=%B', 'generated'])).toMatch(
      /Stainlex-Generator: .+\nStainlex-Spec-Hash: [0-9a-f]{32}\nStainlex-Config-Hash: [0-9a-f]{32}/,
    );
    expect(
      git(clone, [
        'log',
        '-1',
        '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
        'next',
      ]),
    ).toBe(generatedAfter);
    expect(git(clone, ['ls-tree', '--name-only', 'next', '--', 'package.json', 'custom.ts'])).toBe(
      'custom.ts\npackage.json',
    );
    expect(git(clone, ['rev-parse', 'main'])).toBe(mainBefore);
    expect(git(clone, ['rev-parse', 'HEAD'])).toBe(mainBefore);
    expect(git(clone, ['status', '--porcelain'])).toBe('?? notes.txt');
    expect(readFileSync(join(clone, 'notes.txt'), 'utf8')).toBe(sentinelText);
    expect(existsSync(join(clone, 'package.json'))).toBe(false);
    // Node's own compile cache may live here; stainlex leaves nothing of its own behind.
    expect(readdirSync(temporaryRoot).filter((name) => name.startsWith('stainlex'))).toEqual([]);
  });

  it('commits nothing the second time with the same inputs, and --push sends generated and next to origin', async () => {
    await runCli(['build', '--integrate', '--skip-tests', '--push']);
    const generated = git(clone, ['rev-parse', 'generated']);

    const again = await runCli(['build', '--integrate', '--skip-tests'], 'pretty');

    expect(again.exitCode).toBe(ExitCode.success);
    expect(again.stdout).toContain(
      "Committed typescript to the 'generated' branch of out/typescript",
    );
    expect(again.stdout).toContain('the working tree is untouched');
    expect(again.stdout).not.toContain('Wrote typescript');
    expect(git(clone, ['rev-parse', 'generated'])).toBe(generated);
    expect(git(remote, ['rev-parse', 'generated'])).toBe(generated);
    expect(git(remote, ['rev-parse', 'next'])).toBe(git(clone, ['rev-parse', 'next']));
    expect(git(remote, ['rev-parse', 'main'])).toBe(git(clone, ['rev-parse', 'main']));
  }, 90_000);

  it(
    "runs the user's pre-push hook on --push, with --offline too",
    { timeout: 90_000 },
    async () => {
      const ran = join(root, 'pre-push-ran').replaceAll('\\', '/');
      const hooks = join(clone, '.git', 'hooks');
      mkdirSync(hooks, { recursive: true });
      writeFileSync(join(hooks, 'pre-push'), `#!/bin/sh\necho ran >> '${ran}'\n`, { mode: 0o755 });

      const run = await runCli(['build', '--offline', '--integrate', '--skip-tests', '--push']);

      expect(run.exitCode, run.stdout).toBe(ExitCode.success);
      expect(git(remote, ['rev-parse', 'generated'])).toBe(git(clone, ['rev-parse', 'generated']));
      expect(existsSync(ran)).toBe(true);
    },
  );

  // Before 2027-01-01 `src/version.ts` had no marker, so no release pull request could change its version.
  it.each(['0.1.0-alpha.1', '1.2.3'])(
    'gives an SDK from before the release marker in src/version.ts, where next holds %s',
    async (version) => {
      const generated = commitOnGenerated('src/version.ts', renderOldVersionFile('0.1.0-alpha.1'));
      git(clone, ['checkout', '--quiet', 'next']);
      git(clone, ['merge', '--quiet', '--no-edit', generated]);
      writeFileSync(join(clone, 'src', 'version.ts'), renderOldVersionFile(version));
      git(clone, ['commit', '--quiet', '--allow-empty', '--all', '-m', 'released']);
      git(clone, ['checkout', '--quiet', 'main']);

      const run = await runCli(['build', '--integrate', '--skip-tests']);

      expect(run.exitCode, run.stdout).toBe(ExitCode.success);
      expect(git(clone, ['show', 'next:src/version.ts'])).toContain(
        `export const VERSION = '${version}'; // x-release-please-version`,
      );
    },
  );

  it('creates a missing local generated branch from origin/generated and commits on top of it (ON-39)', async () => {
    const originGenerated = git(clone, ['rev-parse', 'refs/remotes/origin/generated']);
    git(clone, ['branch', '--delete', 'generated']);

    const run = await runCli(['build', '--integrate', '--skip-tests']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(git(clone, ['rev-parse', 'generated~1'])).toBe(originGenerated);
    expect(git(remote, ['rev-parse', 'generated'])).toBe(originGenerated);
  });

  it('starts generated with a root commit and the integrated branch at it in a fresh repository (ON-39, ON-42)', async () => {
    rmSync(clone, { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
    mkdirSync(remote, { recursive: true });
    git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    git(remote, ['config', 'receive.denyNonFastForwards', 'true']);
    mkdirSync(clone, { recursive: true });
    // An empty clone whose unborn HEAD is not the integrated branch, as a detached CI checkout is.
    git(clone, ['init', '--quiet', '--initial-branch=work']);
    git(clone, ['remote', 'add', 'origin', remote]);

    const run = await runCli(['build', '--integrate', '--skip-tests', '--push']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toContain('Repo/IntegratedBranchStarted');
    expect(git(clone, ['rev-list', '--count', 'generated'])).toBe('1');
    expect(git(clone, ['ls-tree', '--name-only', 'generated', '--', 'package.json'])).toBe(
      'package.json',
    );
    const generated = git(clone, ['rev-parse', 'generated']);
    expect(git(clone, ['rev-parse', 'main'])).toBe(generated);
    expect(git(remote, ['rev-parse', 'main'])).toBe(generated);
    expect(git(remote, ['rev-parse', 'generated'])).toBe(generated);
  });

  it("starts a new SDK's release branch from publish.release.branch, not main, when production_repo names no #branch (F38, M6-H)", async () => {
    const configPath = join(workspace, 'stainlex.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        'production_repo: acme/acme-sdk#main }',
        'production_repo: acme/acme-sdk, publish: { release: { branch: develop } } }',
      ),
    );
    rmSync(clone, { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
    mkdirSync(remote, { recursive: true });
    git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    mkdirSync(clone, { recursive: true });
    git(clone, ['init', '--quiet', '--initial-branch=work']);
    git(clone, ['remote', 'add', 'origin', remote]);

    const run = await runCli(['build', '--integrate', '--skip-tests']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).not.toContain('Config/NotYetHonoured');
    const generated = git(clone, ['rev-parse', 'generated']);
    expect(git(clone, ['rev-parse', 'develop'])).toBe(generated);
    expect(git(clone, ['branch', '--list', 'main'])).toBe('');
  });

  it('fails the build, whatever --fail-on says, when resuming would drop custom code, and resets next', async () => {
    const conflicting = commitOnGenerated('resolved.txt', 'generated\n');
    const base = git(clone, ['rev-parse', `${conflicting}^`]);
    const nextBefore = git(clone, ['rev-parse', 'next']);
    const openingMerge = git(clone, [
      'commit-tree',
      'next^{tree}',
      '-p',
      'next',
      '-p',
      base,
      '-m',
      `open review\n\nStainlex-Generated-Commit: ${conflicting}\nStainlex-Conflicting-Path: resolved.txt`,
    ]);
    const human = join(root, 'human-worktree');
    git(clone, ['worktree', 'add', '--quiet', '--detach', human, openingMerge]);
    git(human, ['merge', '--quiet', '--no-edit', conflicting]);
    git(human, ['rm', '--quiet', 'custom.ts']);
    git(human, ['commit', '--quiet', '--amend', '--no-edit']);
    const resolution = git(human, ['rev-parse', 'HEAD']);
    git(clone, ['worktree', 'remove', '--force', human]);
    git(clone, ['branch', 'integrated--merge-conflict', resolution]);
    git(clone, ['branch', 'generated--merge-conflict', conflicting]);

    const run = await runCli(['build', '--integrate', '--skip-tests', '--fail-on', 'never']);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(JSON.parse(run.stdout)).toMatchObject({ isFailing: true, writtenTargets: [] });
    expect(run.stdout).toContain('Repo/CustomCodeChanged');
    expect(git(clone, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(clone, ['rev-parse', 'integrated--merge-conflict'])).toBe(resolution);
  });

  it('refuses an output path that is not a git repository and writes nothing', async () => {
    rmSync(join(clone, '.git'), { recursive: true, force: true });
    const listingBefore = readdirSync(join(workspace, 'out')).sort();

    const run = await runCli(['build', '--integrate', '--skip-tests']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(JSON.parse(run.stdout)).toMatchObject({ error: { code: 'integrateRepoInvalid' } });
    expect(readdirSync(join(workspace, 'out')).sort()).toEqual(listingBefore);
    expect(readdirSync(clone).sort()).toEqual(['README.md', 'custom.ts', 'notes.txt']);
  });

  it('refuses a clone of another repository', async () => {
    git(clone, ['remote', 'set-url', 'origin', join(root, 'remotes', 'other', 'sdk.git')]);
    const generatedBefore = git(clone, ['rev-parse', 'generated']);

    const run = await runCli(['build', '--integrate', '--skip-tests']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(JSON.parse(run.stdout)).toMatchObject({ error: { code: 'integrateRepoInvalid' } });
    expect(git(clone, ['rev-parse', 'generated'])).toBe(generatedBefore);
  });

  it('refuses --push or --resume without --integrate as usage errors, and accepts --integrate --resume', async () => {
    const push = await runCli(['build', '--push']);
    const resume = await runCli(['build', '--resume']);
    const resumeIntegrating = await runCli(['build', '--integrate', '--resume', '--skip-tests']);

    expect(push.exitCode).toBe(ExitCode.usage);
    expect(resume.exitCode).toBe(ExitCode.usage);
    expect(resumeIntegrating.exitCode).toBe(ExitCode.success);
  });

  it('builds config branch feature-x onto codegen/feature-x and integrated/feature-x, leaving generated and next alone (569-W)', async () => {
    const generatedBefore = git(clone, ['rev-parse', 'generated']);
    const nextBefore = git(clone, ['rev-parse', 'next']);

    const run = await runCli(
      ['build', '--integrate', '--skip-tests', '--config-branch', 'feature-x'],
      'pretty',
    );

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toContain(
      "Committed typescript to the 'codegen/feature-x' branch of out/typescript",
    );
    expect(run.stdout).not.toContain("'generated' branch");
    expect(git(clone, ['rev-parse', 'generated'])).toBe(generatedBefore);
    expect(git(clone, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(clone, ['rev-parse', 'codegen/feature-x~1'])).toBe(generatedBefore);
    expect(
      git(clone, [
        'log',
        '-1',
        '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
        'integrated/feature-x',
      ]),
    ).toBe(git(clone, ['rev-parse', 'codegen/feature-x']));
    expect(
      git(clone, [
        'ls-tree',
        '--name-only',
        'integrated/feature-x',
        '--',
        'package.json',
        'custom.ts',
      ]),
    ).toBe('custom.ts\npackage.json');
    expect(git(clone, ['rev-parse', 'feature-x'])).toBe(
      git(clone, ['rev-parse', 'integrated/feature-x']),
    );
  });

  it.each([
    ['isPushing', true, false],
    ['isResuming', false, true],
  ])(
    'core refuses a config branch build with %s, before anything is built (569-W)',
    async (_flag, isPushing, isResuming) => {
      const core = createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      });

      const outcome = await core.build({
        startDirectory: workspace,
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
        failOn: FailOnThreshold.error,
        isTestStepSkipped: true,
        isIntegrating: true,
        isPushing,
        isResuming,
        configBranch: 'feature-x',
      });

      expect(outcome.error?.code).toBe('configBranchRefused');
      expect(outcome.error?.message).toContain('neither pushes nor resumes');
      expect(git(clone, ['branch', '--list', 'codegen/*'])).toBe('');
    },
  );

  it('refuses --config-branch without --integrate, or with --push or --resume, as usage errors (569-W)', async () => {
    const runs = await Promise.all([
      runCli(['build', '--config-branch', 'feature-x']),
      runCli(['build', '--integrate', '--push', '--config-branch', 'feature-x']),
      runCli(['build', '--integrate', '--resume', '--config-branch', 'feature-x']),
    ]);

    expect(runs.map(({ exitCode }) => exitCode)).toEqual([
      ExitCode.usage,
      ExitCode.usage,
      ExitCode.usage,
    ]);
    expect(git(clone, ['branch', '--list', 'codegen/*'])).toBe('');
  });

  it('refuses a clone whose integrated branch is checked out, before anything is built', async () => {
    git(clone, ['checkout', '--quiet', 'next']);
    const generatedBefore = git(clone, ['rev-parse', 'generated']);

    const run = await runCli(['build', '--integrate', '--skip-tests']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(JSON.parse(run.stdout)).toMatchObject({ error: { code: 'integrateRepoInvalid' } });
    expect(run.stdout).toContain('git switch --detach');
    expect(git(clone, ['rev-parse', 'generated'])).toBe(generatedBefore);
  });

  it('still refuses a plain build into a clone: the .git refusal is unchanged without --integrate', async () => {
    const run = await runCli(['build', '--skip-tests']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(JSON.parse(run.stdout)).toMatchObject({ error: { code: 'outputPathNotOwned' } });
    expect(git(clone, ['rev-parse', 'HEAD'])).toBe(git(clone, ['rev-parse', 'main']));
  });

  describe('--target, with a second enabled target that has no output path (D110)', () => {
    beforeEach(() => {
      const configPath = join(workspace, 'stainlex.yml');
      writeFileSync(
        configPath,
        replaceOnce(
          readFileSync(configPath, 'utf8'),
          'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }',
          'typescript: { package_name: acme, production_repo: acme/acme-sdk#main }\n  python: { package_name: acme }',
        ),
      );
    });

    it('integrates only the selected target: --target typescript commits it while python is unmapped', async () => {
      const generatedBefore = git(clone, ['rev-parse', 'generated']);

      const run = await runCli(['build', '--integrate', '--target', 'typescript', '--skip-tests']);

      expect(JSON.parse(run.stdout)).toMatchObject({
        isFailing: false,
        error: null,
        writtenTargets: [{ target: 'typescript', committedBranch: 'generated' }],
        failedTargets: [],
      });
      expect(run.exitCode).toBe(ExitCode.success);
      expect(git(clone, ['rev-list', '--count', `${generatedBefore}..generated`])).toBe('1');
    });

    it('keeps the every-target rule without --target: the unmapped python target refuses the run', async () => {
      const generatedBefore = git(clone, ['rev-parse', 'generated']);

      const run = await runCli(['build', '--integrate', '--skip-tests']);

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(JSON.parse(run.stdout)).toMatchObject({
        writtenTargets: [],
        error: { code: 'missingOutputPath', exitCode: 2 },
      });
      expect(run.stdout).toContain('The python target has no output path');
      expect(git(clone, ['rev-parse', 'generated'])).toBe(generatedBefore);
    });

    it('refuses an unknown target as a usage error naming it, before anything is built', async () => {
      const generatedBefore = git(clone, ['rev-parse', 'generated']);

      const run = await runCli(['build', '--integrate', '--target', 'kotlin', '--skip-tests']);

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(JSON.parse(run.stdout)).toMatchObject({
        writtenTargets: [],
        error: { code: 'targetSelectionInvalid', exitCode: 2 },
      });
      expect(run.stdout).toContain('The kotlin target cannot be built');
      expect(git(clone, ['rev-parse', 'generated'])).toBe(generatedBefore);
    });
  });
});
