import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { childProcessKillGraceMs, ChildProcessService, EnvService } from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { SpecBranchService } from '@stainlex/repo';
import { expect } from 'vitest';

import { GithubFakeClient } from '../../../../test/support/github-fake-client.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import {
  assertLoopbackBaseUrl,
  startScriptedGithubApi,
} from '../../../../test/support/scripted-github-api.mjs';
import {
  apiUrlVariable,
  repositoryVariable,
  specSyncBranch,
} from '../constants/sync-mode.constant.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import { ActionInputService } from './action-input.service.js';
import { SyncModeService } from './sync-mode.service.js';

/** The spec's path in the repository. */
export const specPath = 'openapi.yml';

/** Runs git in an isolated environment, so no inherited `GIT_*` variable reaches it. */
export function git(cwd: string, args: readonly string[]): string {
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

/** Builds the inputs a workflow would give, with the values it names. */
export function inputsOf(values: Record<string, string>): IActionInputs {
  return {
    values: new Map(Object.entries(values)),
    failOn: FailOnThreshold.error,
    guessConfig: false,
    multipleCommitMessages: null,
    makeComment: true,
    pushConfigBranch: false,
    ignoredInputs: [],
  };
}

/**
 * Everything a sync mode spec runs against: a bare remote with a clone, an HTTP server that serves
 * the spec, a scripted GitHub API whose open pull requests follow the sync branch, and the service.
 *
 * @remarks
 * `start()` in `beforeEach`, `stop()` in `afterEach`. Set `specBody` and `specStatus` to change what
 * the spec URL serves.
 */
export class SyncModeFixture {
  /** What the spec URL serves. */
  specBody: string | Buffer = 'v0\n';

  /** The status the spec URL answers with. */
  specStatus = 200;

  root = '';
  remote = '';
  workspace = '';
  specOrigin = '';
  environment: NodeJS.ProcessEnv = {};
  /** The service under test; set by `start()`. */
  service!: SyncModeService;
  /** The scripted GitHub API; set by `start()`. */
  api!: IScriptedGithubApi;
  readonly fake = new GithubFakeClient();
  private specServer: Server | undefined;

  /** Creates the remote, the clone, the spec server, the API and the service. */
  async start(): Promise<void> {
    this.createRepositories();
    await this.startSpecServer();
    await this.startService();
  }

  private createRepositories(): void {
    this.root = mkdtempSync(join(tmpdir(), 'stainlex-sync-mode-'));
    this.remote = join(this.root, 'remote.git');
    git(this.root, ['init', '--quiet', '--bare', '--initial-branch=main', this.remote]);
    const seed = this.seedPath();
    mkdirSync(seed);
    git(seed, ['init', '--quiet', '--initial-branch=main']);
    writeFileSync(join(seed, specPath), 'v0\n');
    git(seed, ['add', '--all']);
    git(seed, ['commit', '--quiet', '-m', 'first']);
    git(seed, ['push', '--quiet', this.remote, 'main']);
    git(this.root, ['clone', '--quiet', this.remote, 'workspace']);
    this.workspace = join(this.root, 'workspace');
  }

  private async startSpecServer(): Promise<void> {
    this.specBody = 'v0\n';
    this.specStatus = 200;
    const server = createServer((_request, response) => {
      response.statusCode = this.specStatus;
      response.end(this.specBody);
    });
    this.specServer = server;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    expect(address).toMatchObject({ port: expect.any(Number) as number });
    this.specOrigin = `http://127.0.0.1:${String(typeof address === 'object' ? address?.port : 0)}`;
  }

  private async startService(): Promise<void> {
    this.api = await startScriptedGithubApi();
    this.api.trackBranchTips((branch) => this.readRemoteTip(branch));
    this.fake.api = this.api;
    assertLoopbackBaseUrl(this.api.origin);
    this.environment = { [repositoryVariable]: 'o/r', [apiUrlVariable]: this.api.origin };
    this.service = new SyncModeService(
      new SpecBranchService(
        new ChildProcessService(new EnvService(), childProcessKillGraceMs),
        'git',
      ),
      this.workspace,
      new ActionInputService(),
    );
  }

  /** Stops the API and the spec server and removes the scratch directory. */
  async stop(): Promise<void> {
    await this.api.stop();
    const server = this.specServer;
    if (server !== undefined) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    rmSync(this.root, { recursive: true, force: true });
  }

  /** The inputs a sync workflow gives, plus any `extra` ones. */
  syncInputs(extra: Record<string, string> = {}): IActionInputs {
    return inputsOf({
      spec_url: `${this.specOrigin}/openapi.yml`,
      oas_path: specPath,
      branch: 'main',
      github_token: 'token',
      ...extra,
    });
  }

  /** The spec the remote's sync branch holds. */
  readRemoteSpec(): string {
    return git(this.remote, ['show', `refs/heads/${specSyncBranch}:${specPath}`]);
  }

  /** Where the remote has a branch. */
  readRemoteTip(branch: string): string {
    return git(this.remote, ['rev-parse', `refs/heads/${branch}`]);
  }

  /** Lands `text` as the spec on the remote's `main`, as merging the spec pull request would. */
  mergeSpecIntoMain(text: string): void {
    const seed = this.seedPath();
    git(seed, ['pull', '--quiet', this.remote, 'main']);
    writeFileSync(join(seed, specPath), text);
    git(seed, ['commit', '--quiet', '--all', '-m', 'merge the spec']);
    git(seed, ['push', '--quiet', this.remote, 'main']);
  }

  /** Lands an unrelated file on the remote's `main`. */
  moveMainOnOtherFiles(): void {
    const seed = this.seedPath();
    writeFileSync(join(seed, 'CHANGELOG.md'), 'news\n');
    git(seed, ['add', '--all']);
    git(seed, ['commit', '--quiet', '-m', 'unrelated']);
    git(seed, ['push', '--quiet', this.remote, 'main']);
  }

  private seedPath(): string {
    return join(this.root, 'seed');
  }
}
