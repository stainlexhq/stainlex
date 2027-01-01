import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  createStainlexCore,
  CryptoRandom,
  EnvService,
  SystemClock,
  ToolchainService,
} from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { GeneratedBranchService, GitBranchService, GitRepositoryService } from '@stainlex/repo';
import { ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { planGoSeed } from '../../../../tools/seed-go-modules.mjs';
import { withOfflineSeedHint } from '../../../../test/support/offline-install-hint.mjs';
import { PreviewArtefactKind } from '../enums/preview-artefact-kind.enum.js';
import type { IArtefactPackRequest } from '../interfaces/i-artefact-pack-request.js';
import { ArtefactPackService } from './artefact-pack.service.js';

/**
 * M6 task 587's three artefact cells, each run for real and offline:
 * - the TypeScript tarball installs into a scratch project and loads (its install step stubbed here,
 *   its dependencies linked; `test/e2e/m6-action-preview-ts-pack.e2e.spec.ts` bootstraps a fresh
 *   SDK from the seeded pnpm store);
 * - the Python cell fails with a diagnostic, rather than silently, when its build backend cannot be
 *   fetched (`test/e2e/m6-action-preview-python-pack.e2e.spec.ts` packs a generated SDK against the
 *   seeded wheelhouse);
 * - the Go module commit builds offline from the seeded module cache.
 */

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const envService = new EnvService();
const childProcessService = new ChildProcessService(envService, childProcessKillGraceMs);
const toolchain = new ToolchainService(envService);
const service = new ArtefactPackService({
  childProcessService,
  toolchain,
  gitBranchService: new GitBranchService(childProcessService, 'git'),
  gitRepositoryService: new GitRepositoryService(childProcessService, 'git'),
  generatedBranchService: new GeneratedBranchService(childProcessService, 'git'),
});

/** The fixed identity of every fixture commit, and no system configuration. */
const fixtureGitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'stainlex fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'stainlex fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  GIT_CONFIG_NOSYSTEM: '1',
};

/**
 * Runs a program to completion in an isolated environment and requires it to succeed.
 *
 * @param command - the executable, never a shell.
 * @param args - its arguments.
 * @param cwd - where it runs.
 * @param variables - its own variables on top of the few every child needs.
 * @returns its stdout.
 * @throws Error with its output when it fails.
 */
function run(
  command: string,
  args: readonly string[],
  cwd: string,
  variables: Readonly<Record<string, string>> = {},
): string {
  const outcome = spawnSync(command, args, {
    cwd,
    env: envService.resolveIsolatedEnvironment(variables),
    encoding: 'utf8',
  });
  if (outcome.status !== 0) {
    throw new Error(
      withOfflineSeedHint(
        `${command} ${args.join(' ')} failed:\n${outcome.stdout}${outcome.stderr}`,
      ),
    );
  }
  return outcome.stdout;
}

/** Runs git with the fixed identity and `core.autocrlf=false`. */
function git(directory: string, args: readonly string[]): string {
  return run('git', ['-c', 'core.autocrlf=false', ...args], directory, fixtureGitEnvironment);
}

let scratchRoot = '';

/**
 * A pack request for one target.
 *
 * @param target - the target.
 * @param outputDirectory - its head output.
 * @param repositoryPath - its SDK repository, or `null`.
 * @returns the request.
 */
function toRequest(
  target: string,
  outputDirectory: string,
  repositoryPath: string | null = null,
): IArtefactPackRequest {
  return {
    target,
    outputDirectory,
    previewDirectory: join(scratchRoot, 'preview'),
    headRef: 'feature/add-note',
    repositoryPath,
    commitMessage: 'feat(api): api update',
  };
}

beforeAll(() => {
  scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-587-pack-'));
});

afterAll(() => {
  rmSync(scratchRoot, { recursive: true, force: true });
});

describe('the TypeScript cell', () => {
  /** The SDK's `node_modules`: a link to stainlex's installation, which holds its devDependencies. */
  let nodeModulesLink = '';

  afterAll(() => {
    // The link goes first, so removing the scratch never reaches into stainlex's installation.
    if (nodeModulesLink !== '' && existsSync(nodeModulesLink)) {
      unlinkSync(nodeModulesLink);
    }
  });

  it('packs a tarball that installs into a scratch project offline and loads by require and import', async () => {
    const fixture = join(scratchRoot, 'acme');
    cpSync(join(repositoryRoot, 'test/fixtures/acme/m0'), fixture, { recursive: true });
    const built = await createStainlexCore({
      clock: new SystemClock(),
      random: new CryptoRandom(),
    }).build({
      startDirectory: fixture,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.never,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
      scratchOutputRoot: join(scratchRoot, 'built'),
    });
    expect(built.error).toBeNull();
    // A copy made after the build, so the link is never inside a directory the pipeline writes. Its
    // bootstrap installs nothing, so no package manager ever writes through the link.
    const sdk = join(scratchRoot, 'typescript');
    cpSync(join(scratchRoot, 'built/typescript'), sdk, { recursive: true });
    writeFileSync(join(sdk, 'scripts/bootstrap'), '#!/usr/bin/env bash\ntrue\n');
    nodeModulesLink = join(sdk, 'node_modules');
    symlinkSync(join(repositoryRoot, 'node_modules'), nodeModulesLink, 'junction');

    const outcome = await service.pack(toRequest('typescript', sdk));

    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.artefact).toEqual({
      kind: PreviewArtefactKind.npmTarball,
      files: ['artefacts/typescript/acme-0.1.0-alpha.1.tgz'],
      branch: null,
      commit: null,
    });
    const project = join(scratchRoot, 'consumer');
    mkdirSync(project);
    writeFileSync(
      join(project, 'package.json'),
      '{"name":"consumer","version":"1.0.0","private":true}\n',
    );
    const node = toolchain.resolve(ToolchainKind.nodePackage);
    const npm = toolchain.resolve(ToolchainKind.npm);
    const tarball = join(scratchRoot, 'preview/artefacts/typescript/acme-0.1.0-alpha.1.tgz');
    run(node, [npm, 'install', tarball, '--offline', '--no-audit', '--no-fund'], project, {
      npm_config_cache: join(scratchRoot, 'npm-cache'),
    });
    const check = "if (typeof m.Acme !== 'function') process.exit(2);";
    run(node, ['-e', `const m = require('acme'); ${check}`], project);
    run(node, ['--input-type=module', '-e', `const m = await import('acme'); ${check}`], project);
  }, 300_000);

  it('fails with a diagnostic, and packs nothing, when the SDK cannot be bootstrapped', async () => {
    const empty = join(scratchRoot, 'typescript-bare');
    mkdirSync(empty);
    writeFileSync(join(empty, 'package.json'), '{"name":"bare","version":"1.0.0"}\n');

    const outcome = await service.pack(toRequest('typescript', empty));

    expect(outcome.artefact).toBeNull();
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Action/ArtefactPackFailed']);
    expect(outcome.diagnostics[0]?.message).toContain('scripts/bootstrap');
  });
});

describe('the Python cell', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('fails with a diagnostic naming the build backend it cannot fetch offline', async () => {
    const sdk = join(scratchRoot, 'python');
    mkdirSync(join(sdk, 'src/acme'), { recursive: true });
    writeFileSync(
      join(sdk, 'pyproject.toml'),
      '[project]\nname = "acme"\nversion = "0.1.0"\n\n[build-system]\nrequires = ["hatchling==1.26.3"]\nbuild-backend = "hatchling.build"\n',
    );
    writeFileSync(join(sdk, 'src/acme/__init__.py'), '');
    vi.stubEnv('UV_OFFLINE', '1');
    vi.stubEnv('UV_NO_INDEX', '1');
    // An empty package location: offline, uv can fetch the backend from nowhere, on every machine.
    const emptyWheelhouse = join(scratchRoot, 'empty-wheelhouse');
    mkdirSync(emptyWheelhouse);
    vi.stubEnv('UV_FIND_LINKS', emptyWheelhouse);
    // An empty cache too: uv's own cache would otherwise serve a backend some earlier build left there.
    const emptyCache = join(scratchRoot, 'empty-uv-cache');
    mkdirSync(emptyCache);
    vi.stubEnv('UV_CACHE_DIR', emptyCache);
    vi.stubEnv('UV_PYTHON_DOWNLOADS', 'never');

    const outcome = await service.pack(toRequest('python', sdk));

    expect(outcome.artefact).toBeNull();
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Action/ArtefactPackFailed']);
    const message = outcome.diagnostics[0]?.message;
    expect(message).toContain('The python artefact could not be packed: build --out-dir ');
    expect(message).toContain(' failed (exit 2).');
    expect(message).toContain('hatchling');
  });
});

/** An SDK repository and the Go module to commit into it. */
interface IGoRepositoryFixture {
  repository: string;
  module: string;
}

describe('the Go cell', () => {
  /** Makes an SDK repository with a `generated` branch, and a module to commit. */
  function prepareGoRepository(name: string): IGoRepositoryFixture {
    const repository = join(scratchRoot, `${name}-repository`);
    mkdirSync(repository);
    git(repository, ['init', '-b', 'main']);
    writeFileSync(join(repository, 'README.md'), '# acme\n');
    git(repository, ['add', '-A']);
    git(repository, ['commit', '-m', 'baseline']);
    git(repository, ['branch', 'generated']);
    const module = join(scratchRoot, `${name}-module`);
    mkdirSync(module);
    writeFileSync(join(module, 'go.mod'), 'module github.com/acme/acme-go\n\ngo 1.22\n');
    writeFileSync(
      join(module, 'acme.go'),
      'package acme\n\n// Version is the SDK version.\nconst Version = "0.1.0"\n',
    );
    return { repository, module };
  }

  it('commits the module on codegen/preview/<ref> from generated, and the commit builds offline', async () => {
    const { repository, module } = prepareGoRepository('go');

    const outcome = await service.pack(toRequest('go', module, repository));

    const branch = 'codegen/preview/feature/add-note';
    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.artefact?.kind).toBe(PreviewArtefactKind.goModuleCommit);
    expect(outcome.artefact?.branch).toBe(branch);
    expect(outcome.artefact?.files).toEqual(['artefacts/go']);
    const commit = outcome.artefact?.commit ?? '';
    expect(git(repository, ['rev-parse', `refs/heads/${branch}`]).trim()).toBe(commit);
    expect(git(repository, ['rev-parse', `${commit}^`]).trim()).toBe(
      git(repository, ['rev-parse', 'refs/heads/generated']).trim(),
    );
    expect(git(repository, ['log', '-1', '--format=%s', commit]).trim()).toBe(
      'feat(api): api update',
    );
    const checkout = join(scratchRoot, 'go-checkout');
    git(repository, ['worktree', 'add', '--detach', checkout, commit]);
    run(toolchain.resolve(ToolchainKind.go), ['build', './...'], checkout, {
      ...planGoSeed(repositoryRoot).offlineEnv,
      GOCACHE: join(scratchRoot, 'go-build-cache'),
    });
  });

  it('refuses a head branch git does not accept, with a diagnostic', async () => {
    const { repository, module } = prepareGoRepository('go-bad-ref');

    const outcome = await service.pack({
      ...toRequest('go', module, repository),
      headRef: 'bad..ref',
    });

    expect(outcome.artefact).toBeNull();
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Action/ArtefactPackFailed']);
  });

  it('packs the module with no commit when the go output path is not a git repository', async () => {
    const outcome = await service.pack(toRequest('go', join(scratchRoot, 'go-module'), null));

    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.artefact).toEqual({
      kind: PreviewArtefactKind.goModuleCommit,
      files: ['artefacts/go'],
      branch: null,
      commit: null,
    });
  });
});
