import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { fileURLToPath } from 'node:url';

import { createStainlexCore, MaturityRung } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IReleaseStatusJsonReport } from '../interfaces/i-release-status-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * A `release-please-config.json` in the observed Stainless shape (the pinned hypeman-go one): `prerelease` versioning, `v` tags, the observed changelog sections.
 */
const releaseConfig = JSON.stringify(
  {
    packages: { '.': {} },
    $schema:
      'https://raw.githubusercontent.com/stainless-api/release-please/main/schemas/config.json',
    'include-v-in-tag': true,
    'include-component-in-tag': false,
    versioning: 'prerelease',
    prerelease: true,
    'bump-minor-pre-major': true,
    'bump-patch-for-minor-pre-major': false,
    'pull-request-header': 'Automated Release PR',
    'pull-request-title-pattern': `release: ${'$'}{version}`,
    'changelog-sections': [
      { type: 'feat', section: 'Features' },
      { type: 'fix', section: 'Bug Fixes' },
      { type: 'chore', section: 'Chores' },
      { type: 'test', section: 'Tests', hidden: true },
    ],
    'release-type': 'go',
    'extra-files': ['internal/version.go', 'README.md'],
  },
  null,
  2,
);

/** What a repository holds: its manifest version, whether it has `origin`, and its later commits. */
interface IRepositoryShape {
  /** The manifest's version, tagged on the first commit; `null` for no manifest and no tag. */
  manifestVersion: string | null;
  /** The `origin` URL, or `null` for no `origin` remote. */
  originUrl: string | null;
  /** The messages of the commits after the tag, oldest first. */
  laterCommits: readonly string[];
  /** `src/index.ts` at the tag, and `production_repo` on the typescript target: what break detection reads. */
  sdk?: { entry: string; productionRepo: string };
}

/** One CLI run: its exit code and what it printed. */
interface IReleaseRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/**
 * `stainlex release status` through the real pipeline: the CLI program over `createStainlexCore`,
 * run on git repositories made from the acme fixture plus release-please files. It starts git and
 * lints the fixture, so the file is a `unit-process` spec.
 */
describe('stainlex release status', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-release-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Runs git in a directory, without the environment a git hook exports.
   *
   * @param directory - where it runs.
   * @param args - the arguments.
   */
  function git(directory: string, args: readonly string[]): void {
    const environment = Object.fromEntries(
      Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const result = spawnSync(
      'git',
      ['-c', 'user.email=a@b.c', '-c', 'user.name=n', '-c', 'core.autocrlf=false', ...args],
      { cwd: directory, env: environment, encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
  }

  /**
   * Makes a repository of the acme fixture and the release files, tagged at the manifest's version.
   *
   * @param shape - the manifest, `origin` and later commits.
   * @returns the repository's directory.
   */
  function prepareRepository(shape: IRepositoryShape): string {
    counter += 1;
    const directory = join(temporaryRoot, `repository-${String(counter)}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    writeFileSync(join(directory, 'release-please-config.json'), releaseConfig);
    if (shape.manifestVersion !== null) {
      writeFileSync(
        join(directory, '.release-please-manifest.json'),
        JSON.stringify({ '.': shape.manifestVersion }, null, 2),
      );
    }
    if (shape.sdk !== undefined) {
      mkdirSync(join(directory, 'src'));
      writeFileSync(join(directory, 'src', 'index.ts'), shape.sdk.entry);
      const configPath = join(directory, 'stainless.yml');
      writeFileSync(
        configPath,
        readFileSync(configPath, 'utf8').replace(
          'package_name: acme }',
          `package_name: acme, production_repo: ${shape.sdk.productionRepo} }`,
        ),
      );
    }
    git(directory, ['init', '-b', 'next']);
    git(directory, ['add', '-A']);
    git(directory, ['commit', '-m', 'chore: base']);
    if (shape.manifestVersion !== null) {
      git(directory, ['tag', `v${shape.manifestVersion}`]);
    }
    if (shape.originUrl !== null) {
      git(directory, ['remote', 'add', 'origin', shape.originUrl]);
    }
    shape.laterCommits.forEach((message, index) => {
      writeFileSync(join(directory, `later-${String(index)}.txt`), message);
      git(directory, ['add', '-A']);
      git(directory, ['commit', '-m', message]);
    });
    return directory;
  }

  /**
   * Runs one command line through the real pipeline, with a fixed clock.
   *
   * @param directory - where it runs.
   * @param args - the arguments after `stainlex`.
   */
  async function runCli(directory: string, args: readonly string[]): Promise<IReleaseRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], directory);
    return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
  }

  const releasable: IRepositoryShape = {
    manifestVersion: '0.1.0-alpha.1',
    originUrl: 'git@github.com:acme/sdk.git',
    laterCommits: ['feat(accounts): add open', 'fix: stop retrying a 4xx', 'test: cover open'],
  };

  it('is a working command, not a later-phase stub, and prints the next version and the preview', async () => {
    const run = await runCli(prepareRepository(releasable), ['release', 'status']);

    expect(run.stderr).not.toContain('lands in phase');
    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toContain('Current version: 0.1.0-alpha.1\n');
    expect(run.stdout).toContain('Next version: 0.1.0-alpha.2\n');
    expect(run.stdout).toContain(
      '## 0.1.0-alpha.2 (1970-01-01)\n\nFull Changelog: [v0.1.0-alpha.1...v0.1.0-alpha.2](https://github.com/acme/sdk/compare/v0.1.0-alpha.1...v0.1.0-alpha.2)',
    );
    expect(run.stdout).toContain('### Features');
    expect(run.stdout).toContain('**accounts:** add open');
    expect(run.stdout).toContain('### Bug Fixes');
    expect(run.stdout).not.toContain('cover open');
    expect(run.stdout).toMatch(/Maturity: (alpha|0\.0\.x|0\.x|1\.0\.0) \(\d+ error\(s\)/);
  });

  it('prints JSON that validates against schema --result, with the maturity position from the findings', async () => {
    const directory = prepareRepository(releasable);
    const run = await runCli(directory, ['release', 'status', '--format', 'json']);
    const schema = JSON.parse((await runCli(directory, ['schema', '--result'])).stdout) as object;

    const report = JSON.parse(run.stdout) as IReleaseStatusJsonReport;
    const validate = new Ajv({ allErrors: true }).compile(schema);
    expect(validate(report)).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
    expect(report).toMatchObject({
      schemaVersion: 7,
      currentVersion: '0.1.0-alpha.1',
      nextVersion: '0.1.0-alpha.2',
    });
    expect(report.changelogPreview).toContain('## 0.1.0-alpha.2 (1970-01-01)');
    const ladderFindings = report.diagnostics.filter(
      (diagnostic) => diagnostic.code !== 'Breaking/DetectionNotRun',
    );
    const countOf = (...severities: readonly string[]): number =>
      ladderFindings.filter((diagnostic) => severities.includes(diagnostic.severity)).length;
    expect(report.maturity).toEqual({
      rung: report.maturity.rung,
      errorCount: countOf('error', 'fatal'),
      warningCount: countOf('warning'),
      noteCount: countOf('note'),
    });
    expect(Object.values(MaturityRung)).toContain(report.maturity.rung);
  });

  it('bumps to 2.0.0 for a break the real TypeScript reader finds between the tag and HEAD, though the commit says fix (577-B)', async () => {
    const directory = prepareRepository({
      manifestVersion: '1.2.3',
      originUrl: 'git@github.com:acme/sdk.git',
      laterCommits: [],
      sdk: {
        entry: 'export function create(name: string): string {\n  return name;\n}\n',
        productionRepo: 'acme/sdk',
      },
    });
    writeFileSync(join(directory, 'src', 'index.ts'), 'export const created = true;\n');
    git(directory, ['add', '-A']);
    git(directory, ['commit', '-m', 'fix: tidy the entry point']);

    const run = await runCli(directory, ['release', 'status', '--format', 'json']);

    const report = JSON.parse(run.stdout) as IReleaseStatusJsonReport;
    expect(report.nextVersion).toBe('2.0.0');
    expect(report.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      'Breaking/DetectionNotRun',
    );
  });

  it('says detection did not run when no target names the origin repository, and keeps it off the ladder (577-B)', async () => {
    const directory = prepareRepository(releasable);
    const run = await runCli(directory, ['release', 'status', '--format', 'json']);

    const report = JSON.parse(run.stdout) as IReleaseStatusJsonReport;
    const notRun = report.diagnostics.filter(
      (diagnostic) => diagnostic.code === 'Breaking/DetectionNotRun',
    );
    expect(notRun).toHaveLength(1);
    expect(notRun[0]?.message).toContain('exactly one target');
    expect(notRun[0]?.message).toContain('acme/sdk');
  });

  it('reads an https origin the same way and says nothing is to release when no commit changes the changelog', async () => {
    const directory = prepareRepository({
      manifestVersion: '1.2.3',
      originUrl: 'https://github.com/acme/sdk.git',
      laterCommits: ['test: cover open'],
    });

    const run = await runCli(directory, ['release', 'status', '--format', 'json']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(JSON.parse(run.stdout)).toMatchObject({
      currentVersion: '1.2.3',
      nextVersion: null,
      changelogPreview: null,
    });
    const pretty = await runCli(directory, ['release', 'status']);
    expect(pretty.stdout).toContain('Next version: none (no commit would change the changelog)');
    expect(pretty.stdout).not.toContain('Changelog preview:');
  });

  it('starts a repository with no manifest at 0.1.0-alpha.1', async () => {
    const run = await runCli(
      prepareRepository({
        manifestVersion: null,
        originUrl: 'https://github.com/acme/sdk',
        laterCommits: [],
      }),
      ['release', 'status', '--format', 'json'],
    );

    expect(run.exitCode).toBe(ExitCode.success);
    expect(JSON.parse(run.stdout)).toMatchObject({
      currentVersion: null,
      nextVersion: '0.1.0-alpha.1',
    });
    expect((JSON.parse(run.stdout) as IReleaseStatusJsonReport).changelogPreview).toMatch(
      /^## 0\.1\.0-alpha\.1 \(1970-01-01\)$/,
    );
  });

  /**
   * Makes a releasable repository whose release config carries `prerelease-type`, a key stainlex
   * does not honour, which raises `Release/UnsupportedOption` (an Error).
   */
  function prepareRepositoryWithError(): string {
    const directory = prepareRepository(releasable);
    const configPath = join(directory, 'release-please-config.json');
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as object;
    writeFileSync(configPath, JSON.stringify({ ...config, 'prerelease-type': 'alpha' }, null, 2));
    return directory;
  }

  it('exits 1 after printing when a finding is at --fail-on', async () => {
    const directory = prepareRepositoryWithError();

    const failing = await runCli(directory, [
      'release',
      'status',
      '--fail-on',
      'error',
      '--format',
      'json',
    ]);

    expect(failing.exitCode).toBe(ExitCode.failed);
    const report = JSON.parse(failing.stdout) as IReleaseStatusJsonReport;
    expect(report.isFailing).toBe(true);
    expect(report.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      'Release/UnsupportedOption',
    );
    expect(report.maturity.rung).toBe(MaturityRung.alpha);
  });

  it('exits 0 when --fail-on is never, or when nothing is at the default threshold', async () => {
    const lenient = await runCli(prepareRepositoryWithError(), [
      'release',
      'status',
      '--fail-on',
      'never',
      '--format',
      'json',
    ]);
    const clean = await runCli(prepareRepository(releasable), [
      'release',
      'status',
      '--format',
      'json',
    ]);

    expect(lenient.exitCode).toBe(ExitCode.success);
    expect((JSON.parse(lenient.stdout) as IReleaseStatusJsonReport).isFailing).toBe(false);
    expect(clean.exitCode).toBe(ExitCode.success);
    expect((JSON.parse(clean.stdout) as IReleaseStatusJsonReport).isFailing).toBe(false);
  });

  it('exits 2 naming the problem when the repository has no origin remote', async () => {
    const run = await runCli(prepareRepository({ ...releasable, originUrl: null }), [
      'release',
      'status',
    ]);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain("no 'origin' remote");
  });

  it('fails, naming the tag, when the manifest names a version the clone has no tag for', async () => {
    const directory = prepareRepository({ ...releasable, manifestVersion: '0.9.0' });
    git(directory, ['tag', '--delete', 'v0.9.0']);

    const run = await runCli(directory, ['release', 'status']);

    expect(run.exitCode).not.toBe(ExitCode.success);
    expect(run.stderr).toContain('v0.9.0');
  });
});
