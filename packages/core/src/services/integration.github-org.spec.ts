import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { EnvService } from './env.service.js';

/** The acme M0 fixture, whose workspace file sends TypeScript to `out/typescript`. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** A build that runs `tsc` and integrates through git: well within five minutes. */
const integrateTimeoutMs = 300_000;

/**
 * `build --integrate` reads the resolved `production_repo` (F37, ruling R36): with
 * `organization.github_org: acme`, a bare `production_repo: acme-sdk` is the clone of `acme/acme-sdk`,
 * as it is for the SDK model and release mode. The TypeScript output path is a local clone of a local
 * bare repository; the build runs `tsc`, so the file is a `unit-process` spec.
 */
describe('build --integrate with organization.github_org', () => {
  let root: string;
  let workspace: string;

  /** Runs git in a directory, isolated from any `GIT_*` variable a hook exported. */
  function git(cwd: string, args: readonly string[]): void {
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
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-integrate-github-org-spec-'));
    workspace = join(root, 'workspace');
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainless.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8')
        .replace('organization: { name: acme,', 'organization: { name: acme, github_org: acme,')
        .replace(
          'typescript: { package_name: acme }',
          'typescript: { package_name: acme, production_repo: acme-sdk#main }',
        ),
    );
    const remote = join(root, 'remotes', 'acme', 'acme-sdk.git');
    mkdirSync(remote, { recursive: true });
    git(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    const clone = join(workspace, 'out', 'typescript');
    mkdirSync(clone, { recursive: true });
    git(clone, ['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(clone, 'README.md'), '# acme\n');
    git(clone, ['add', '--all']);
    git(clone, ['commit', '--quiet', '-m', 'first']);
    git(clone, ['branch', 'generated']);
    git(clone, ['branch', 'next']);
    git(clone, ['remote', 'add', 'origin', remote]);
    git(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'integrates onto the clone of acme/acme-sdk for a bare production_repo, not IntegrateRepoInvalid',
    async () => {
      const core = createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      });

      const outcome = await core.build({
        ...createAcmeBuildRequest(workspace),
        isIntegrating: true,
      });

      expect(outcome).toMatchObject({
        isFailing: false,
        error: null,
        writtenTargets: [{ target: 'typescript', committedBranch: 'generated' }],
      });
    },
    integrateTimeoutMs,
  );
});
