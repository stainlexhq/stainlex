import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  childProcessKillGraceMs,
  ChildProcessService,
  EnvService,
  ToolchainService,
} from '@stainlex/core';
import {
  CliDependencyBumpService,
  GoModuleFilesService,
  GoModuleUpgradeService,
  VersionRulesService,
} from '@stainlex/release';
import { GithubGitHost } from '@stainlex/repo';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';

import { addGoModuleFromTag } from '../../../../test/support/go-proxy-from-tag.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../../../../test/support/scripted-github-api.mjs';
import { createReleaseModeParts } from '../action.module.js';
import { apiUrlVariable, repositoryVariable } from '../constants/sync-mode.constant.js';
import type { IActionModeOutcome } from '../interfaces/i-action-mode-outcome.js';
import type { IReleaseEvent } from '../interfaces/i-release-event.js';
import type { IReleaseModeParts } from '../interfaces/i-release-mode-parts.js';
import { ActionInputService } from './action-input.service.js';
import { releaseConfigText, releaseHead, ReleaseModeFixture } from './release-mode.spec-support.js';
import { ReleaseModeService } from './release-mode.service.js';
import { git } from './sync-mode.spec-support.js';

/** The Go SDK's module, as its own `go.mod` names it. */
export const sdkModule = 'example.test/acme/acme-go';

/** The CLI's module before major version 2. */
export const cliModule = 'github.com/acme/acme-cli';

/** A module a release of the Go SDK may start to require. */
export const extraModule = 'example.test/acme/extra';

export const pushToNext: IReleaseEvent = { ref: 'refs/heads/next' };

/** The CLI's `go.mod` at a version of the Go SDK, with a line a person added. */
export const goModAt = (version: string): string =>
  `module ${cliModule}\n\ngo 1.24.4\n\n// Ours.\nrequire ${sdkModule} ${version}\n`;

/** The event of a merged release pull request in a repository. */
export function mergedEvent(repository: string, title: string, merge: string): IReleaseEvent {
  return {
    action: 'closed',
    pull_request: {
      number: 1,
      title,
      body: '',
      merged: true,
      merge_commit_sha: merge,
      head: { ref: releaseHead, sha: 'a'.repeat(40), repo: { full_name: repository } },
      base: { ref: 'main', sha: 'b'.repeat(40), repo: { full_name: repository } },
    },
  };
}

/** The title of the Go SDK's release pull request, by its commits. */
const plannedTitle = 'release: 1.3.0';

/** The event of the Go SDK's release pull request whose title a person changed. */
function editedEvent(title: string): IReleaseEvent {
  const { pull_request: pullRequest } = mergedEvent('o/r', title, '');
  return {
    action: 'edited',
    changes: { title: { from: plannedTitle } },
    ...(pullRequest === undefined
      ? {}
      : { pull_request: { ...pullRequest, merged: false, merge_commit_sha: null } }),
  };
}

/** The codes of a run's findings, each with its severity. */
export function listCodes({ diagnostics }: IActionModeOutcome): string[] {
  return diagnostics.map(({ code, severity }) => `${code} ${severity}`);
}

/**
 * A Go SDK in `o/r` and its CLI in `acme/acme-cli`, each on a bare remote of its own, with a Go module proxy on disk that has
 * the SDK's tags (M10 tasks 822 and 833).
 *
 * @remarks
 * `start()` in `beforeEach`, `stop()` in `afterEach`.
 */
export class CliReleaseFixture {
  readonly sdk = new ReleaseModeFixture();
  cliApi!: IScriptedGithubApi;
  cliRemote = '';
  cliWorkspace = '';
  /** How often the module proxy still says it does not have the Go SDK's new tag. */
  proxyMissesLeft = 0;
  /** How long the runs waited for the module proxy: the only time that passes. */
  waitedMs = 0;
  /** What the runs logged while they waited. */
  readonly progress: string[] = [];
  private cliSeed = '';

  /** Creates both repositories, the config that names them and the CLI's API. */
  async start(): Promise<void> {
    this.proxyMissesLeft = 0;
    this.waitedMs = 0;
    this.progress.length = 0;
    await this.sdk.start();
    this.sdk.pushToNext('go.mod', `module ${sdkModule}\n\ngo 1.24\n`, 'chore: name the module');
    this.sdk.pushToNext('name.go', 'package sdk\n\nconst Name = "acme"\n', 'chore: name it');
    this.sdk.writeConfig('  cli:\n    production_repo: acme/acme-cli\n');
    this.createCliRepository();
    this.cliApi = await startScriptedGithubApi();
    this.cliApi.trackBranchTips((branch) =>
      git(this.cliRemote, ['rev-parse', `refs/heads/${branch}`]),
    );
  }

  /** Stops both APIs and removes the scratch directory. */
  async stop(): Promise<void> {
    await this.cliApi.stop();
    await this.sdk.stop();
  }

  /** Lands a commit on the CLI's `next`, on top of what the remote has. */
  pushToCliNext(files: Readonly<Record<string, string>>, message: string): void {
    git(this.cliSeed, ['fetch', '--quiet', this.cliRemote, 'next']);
    git(this.cliSeed, ['reset', '--quiet', '--hard', 'FETCH_HEAD']);
    this.writeCli(files);
    git(this.cliSeed, ['add', '--all']);
    git(this.cliSeed, ['commit', '--quiet', '-m', message]);
    git(this.cliSeed, ['push', '--quiet', this.cliRemote, 'HEAD:next']);
  }

  /** A file on a branch of the CLI's remote. */
  readCli(branch: string, path: string): string {
    return git(this.cliRemote, ['show', `refs/heads/${branch}:${path}`]);
  }

  /** Where the CLI's remote has a branch. */
  readCliTip(branch: string): string {
    return git(this.cliRemote, ['rev-parse', branch]);
  }

  /** Makes the next release of the Go SDK require a module the CLI does not know. */
  async addSdkDependency(): Promise<void> {
    const directory = join(this.sdk.root, 'extra');
    mkdirSync(directory);
    writeFileSync(join(directory, 'go.mod'), `module ${extraModule}\n\ngo 1.24\n`);
    writeFileSync(join(directory, 'extra.go'), 'package extra\n\nconst Name = "extra"\n');
    git(directory, ['init', '--quiet', '--initial-branch=main']);
    git(directory, ['add', '--all']);
    git(directory, ['commit', '--quiet', '-m', 'release']);
    git(directory, ['tag', 'v0.1.0']);
    await addGoModuleFromTag(this.proxyRoot, {
      repositoryDirectory: directory,
      modulePath: extraModule,
      tag: 'v0.1.0',
    });
    this.sdk.pushToNext(
      'go.mod',
      `module ${sdkModule}\n\ngo 1.24\n\nrequire ${extraModule} v0.1.0\n`,
      'chore: require extra',
    );
    this.sdk.pushToNext(
      'extra.go',
      `package sdk\n\nimport "${extraModule}"\n\nvar _ = extra.Name\n`,
      'chore: use extra',
    );
  }

  /** Runs release mode in one of the two repositories. */
  runRelease(
    repository: 'sdk' | 'cli',
    event: IReleaseEvent,
    inputs: Record<string, string> = { cli_path: this.cliWorkspace },
  ): Promise<IActionModeOutcome> {
    const isCli = repository === 'cli';
    const api = isCli ? this.cliApi : this.sdk.api;
    const workspace = isCli ? this.cliWorkspace : this.sdk.workspace;
    const parts: IReleaseModeParts = {
      ...createReleaseModeParts(new ActionInputService(), workspace),
      releaseBreakFinder: { findBreaks: () => Promise.resolve([]) },
      cliDependencyBumpService: this.createBumpService(),
      createHost: (settings) => new GithubGitHost({ ...settings, uploadBaseUrl: api.origin }),
    };
    return new ReleaseModeService(parts).run(this.sdk.releaseInputs(isCli ? {} : inputs), {
      ...this.sdk.withEvent(event),
      [repositoryVariable]: isCli ? 'acme/acme-cli' : 'o/r',
      [apiUrlVariable]: api.origin,
    });
  }

  /** Releases the Go SDK at `1.3.0`, or at the version a person edits its title to: its release pull request, the merge, then the tag. */
  async releaseSdk(
    inputs?: Record<string, string>,
    title = plannedTitle,
  ): Promise<IActionModeOutcome> {
    await this.updateSdkPullRequest(pushToNext, inputs);
    if (title !== plannedTitle) {
      await this.sdk.fake.send('PATCH', '/repos/o/r/pulls/1', { title });
      await this.updateSdkPullRequest(editedEvent(title), inputs);
    }
    const merge = this.sdk.mergeReleasePullRequest();
    return this.runRelease('sdk', mergedEvent('o/r', title, merge), inputs);
  }

  /** Opens or updates the Go SDK's release pull request, which nothing here may stop. */
  private async updateSdkPullRequest(
    event: IReleaseEvent,
    inputs?: Record<string, string>,
  ): Promise<void> {
    const { error } = await this.runRelease('sdk', event, inputs);
    if (error !== null) {
      throw error;
    }
  }

  /** The tags the Go SDK is released at. */
  listSdkReleases(): string[] {
    return this.sdk.api.listReleases('o', 'r').map(({ tag_name: tag }) => tag);
  }

  /** The module proxy's directory. */
  private get proxyRoot(): string {
    return join(this.sdk.root, 'goproxy');
  }

  /** Writes the CLI at `1.2.3`, which requires the Go SDK at a version that has no release. */
  private createCliRepository(): void {
    const { root } = this.sdk;
    this.cliRemote = join(root, 'acme', 'acme-cli.git');
    this.cliSeed = join(root, 'cli-seed');
    this.cliWorkspace = join(root, 'cli');
    git(root, ['init', '--quiet', '--bare', '--initial-branch=main', this.cliRemote]);
    git(root, ['init', '--quiet', '--initial-branch=main', this.cliSeed]);
    this.writeCli({
      'release-please-config.json': releaseConfigText.replace(
        'internal/version.go',
        'pkg/cmd/version.go',
      ),
      '.release-please-manifest.json': '{\n  ".": "1.2.3"\n}\n',
      'CHANGELOG.md': '# Changelog\n\n## 1.2.3 (2026-11-01)\n\n* old\n',
      'pkg/cmd/version.go': 'package cmd\n\nconst Version = "1.2.3" // x-release-please-version\n',
      'pkg/cmd/client.go': `package cmd\n\nimport sdk "${sdkModule}"\n\nconst Name = sdk.Name\n`,
      'cmd/acme/main.go': `package main\n\nimport "${cliModule}/pkg/cmd"\n\nfunc main() { println(cmd.Name, cmd.Version) }\n`,
      'README.md': `go install '${cliModule}/cmd/acme@latest'\n`,
      'go.mod': goModAt('v0.1.0-alpha.1'),
      'go.sum': '',
    });
    git(this.cliSeed, ['add', '--all']);
    git(this.cliSeed, ['commit', '--quiet', '-m', 'release: 1.2.3']);
    git(this.cliSeed, ['tag', 'v1.2.3']);
    git(this.cliSeed, ['checkout', '--quiet', '-b', 'next']);
    git(this.cliSeed, ['push', '--quiet', this.cliRemote, 'main', 'next', 'v1.2.3']);
    git(root, ['clone', '--quiet', this.cliRemote, 'cli']);
  }

  private writeCli(files: Readonly<Record<string, string>>): void {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(this.cliSeed, path)), { recursive: true });
      writeFileSync(join(this.cliSeed, path), content);
    }
  }

  /** The bump with the real `go`, offline. */
  private createBumpService(): CliDependencyBumpService {
    return new CliDependencyBumpService(
      new GoModuleFilesService(),
      new GoModuleUpgradeService(
        new ToolchainService(new EnvService()),
        this.createGoRunner(),
        { now: () => new Date(this.waitedMs) },
        {
          wait: (milliseconds): Promise<void> => {
            this.waitedMs += milliseconds;
            return Promise.resolve();
          },
          report: (line): void => {
            this.progress.push(line);
          },
        },
      ),
      new VersionRulesService(),
    );
  }

  /** Runs Go with the module proxy on disk, which gets the Go SDK's tag when Go asks for it. */
  private createGoRunner(): IProcessRunner {
    const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
    return {
      run: async (request: IChildProcessRequest): Promise<IChildProcessOutcome> => {
        if (request.args.includes('download')) {
          await this.publishSdkTag(request.args.at(-1)?.split('@')[1] ?? '');
        }
        return childProcessService.run({
          ...request,
          environment: {
            ...request.environment,
            GOPROXY: pathToFileURL(this.proxyRoot).href,
            GOSUMDB: 'off',
            GOFLAGS: '-modcacherw',
            GOMODCACHE: join(this.sdk.root, 'gomodcache'),
            GOTOOLCHAIN: 'local',
          },
        });
      },
    };
  }

  /** Puts the Go SDK's tag on the module proxy, unless the proxy is still to miss it. */
  private async publishSdkTag(tag: string): Promise<void> {
    if (this.proxyMissesLeft > 0) {
      this.proxyMissesLeft -= 1;
      return;
    }
    git(this.sdk.workspace, ['fetch', '--quiet', 'origin', 'tag', tag]);
    await addGoModuleFromTag(this.proxyRoot, {
      repositoryDirectory: this.sdk.workspace,
      modulePath: sdkModule,
      tag,
    });
  }
}
