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
  GoModuleSumService,
  VersionRulesService,
} from '@stainlex/release';
import { GithubGitHost } from '@stainlex/repo';
import type { IChildProcessOutcome } from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
const sdkModule = 'example.test/acme/acme-go';

/** The CLI's module before major version 2. */
const cliModule = 'github.com/acme/acme-cli';

const pushToNext: IReleaseEvent = { ref: 'refs/heads/next' };

/** The CLI's `go.mod` at a version of the Go SDK, with a line a person added. */
const goModAt = (version: string): string =>
  `module ${cliModule}\n\ngo 1.24.4\n\n// Ours.\nrequire (\n\t${sdkModule} ${version}\n)\n`;

/** The event of a merged release pull request in a repository. */
function mergedEvent(repository: string, title: string, merge: string): IReleaseEvent {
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

/** A Go SDK in `o/r` and its CLI in `acme/acme-cli`, each on a bare remote of its own (M10 tasks 822 and 833). */
describe('the release of a Go SDK and its CLI', () => {
  const sdk = new ReleaseModeFixture();
  let cliApi: IScriptedGithubApi;
  let cliRemote = '';
  let cliSeed = '';
  let cliWorkspace = '';

  beforeEach(async () => {
    await sdk.start();
    sdk.pushToNext('go.mod', `module ${sdkModule}\n\ngo 1.24\n`, 'chore: name the module');
    sdk.writeConfig('  cli:\n    production_repo: acme/acme-cli\n');
    createCliRepository();
    cliApi = await startScriptedGithubApi();
    cliApi.trackBranchTips((branch) => git(cliRemote, ['rev-parse', `refs/heads/${branch}`]));
  });

  afterEach(async () => {
    await cliApi.stop();
    await sdk.stop();
  });

  /** Writes the CLI at `1.2.3`, which requires the Go SDK at a version that has no release. */
  function createCliRepository(): void {
    cliRemote = join(sdk.root, 'acme', 'acme-cli.git');
    cliSeed = join(sdk.root, 'cli-seed');
    cliWorkspace = join(sdk.root, 'cli');
    git(sdk.root, ['init', '--quiet', '--bare', '--initial-branch=main', cliRemote]);
    git(sdk.root, ['init', '--quiet', '--initial-branch=main', cliSeed]);
    writeCli({
      'release-please-config.json': releaseConfigText.replace(
        'internal/version.go',
        'pkg/cmd/version.go',
      ),
      '.release-please-manifest.json': '{\n  ".": "1.2.3"\n}\n',
      'CHANGELOG.md': '# Changelog\n\n## 1.2.3 (2026-11-01)\n\n* old\n',
      'pkg/cmd/version.go': 'package cmd\n\nconst Version = "1.2.3" // x-release-please-version\n',
      'cmd/acme/main.go': `package main\n\nimport "${cliModule}/pkg/cmd"\n\nvar _ = cmd.Version\n`,
      'README.md': `go install '${cliModule}/cmd/acme@latest'\n`,
      'go.mod': goModAt('v0.1.0-alpha.1'),
      'go.sum': '',
    });
    git(cliSeed, ['add', '--all']);
    git(cliSeed, ['commit', '--quiet', '-m', 'release: 1.2.3']);
    git(cliSeed, ['tag', 'v1.2.3']);
    git(cliSeed, ['checkout', '--quiet', '-b', 'next']);
    git(cliSeed, ['push', '--quiet', cliRemote, 'main', 'next', 'v1.2.3']);
    git(sdk.root, ['clone', '--quiet', cliRemote, 'cli']);
  }

  function writeCli(files: Readonly<Record<string, string>>): void {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(cliSeed, path)), { recursive: true });
      writeFileSync(join(cliSeed, path), content);
    }
  }

  /** Lands a commit on the CLI's `next`, on top of what the remote has. */
  function pushToCliNext(files: Readonly<Record<string, string>>, message: string): void {
    git(cliSeed, ['fetch', '--quiet', cliRemote, 'next']);
    git(cliSeed, ['reset', '--quiet', '--hard', 'FETCH_HEAD']);
    writeCli(files);
    git(cliSeed, ['add', '--all']);
    git(cliSeed, ['commit', '--quiet', '-m', message]);
    git(cliSeed, ['push', '--quiet', cliRemote, 'HEAD:next']);
  }

  /** A file on a branch of the CLI's remote. */
  function readCli(branch: string, path: string): string {
    return git(cliRemote, ['show', `refs/heads/${branch}:${path}`]);
  }

  /** Reads hashes with the real `go`, from a module proxy that has the Go SDK's tags. */
  function createBumpService(): CliDependencyBumpService {
    const proxyRoot = join(sdk.root, 'goproxy');
    const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
    return new CliDependencyBumpService(
      new GoModuleFilesService(),
      new GoModuleSumService(new ToolchainService(new EnvService()), {
        run: async (request): Promise<IChildProcessOutcome> => {
          const tag = request.args.at(-1)?.split('@')[1] ?? '';
          git(sdk.workspace, ['fetch', '--quiet', 'origin', 'tag', tag]);
          await addGoModuleFromTag(proxyRoot, {
            repositoryDirectory: sdk.workspace,
            modulePath: sdkModule,
            tag,
          });
          return childProcessService.run({
            ...request,
            environment: {
              ...request.environment,
              GOPROXY: pathToFileURL(proxyRoot).href,
              GOSUMDB: 'off',
              GOFLAGS: '-modcacherw',
              GOMODCACHE: join(sdk.root, 'gomodcache'),
              GOTOOLCHAIN: 'local',
            },
          });
        },
      }),
      new VersionRulesService(),
    );
  }

  /** Runs release mode in one of the two repositories. */
  function runRelease(
    repository: 'sdk' | 'cli',
    event: IReleaseEvent,
    inputs: Record<string, string> = { cli_path: cliWorkspace },
  ): Promise<IActionModeOutcome> {
    const isCli = repository === 'cli';
    const api = isCli ? cliApi : sdk.api;
    const parts: IReleaseModeParts = {
      ...createReleaseModeParts(new ActionInputService(), isCli ? cliWorkspace : sdk.workspace),
      releaseBreakFinder: { findBreaks: () => Promise.resolve([]) },
      cliDependencyBumpService: createBumpService(),
      createHost: (settings) => new GithubGitHost({ ...settings, uploadBaseUrl: api.origin }),
    };
    return new ReleaseModeService(parts).run(sdk.releaseInputs(isCli ? {} : inputs), {
      ...sdk.withEvent(event),
      [repositoryVariable]: isCli ? 'acme/acme-cli' : 'o/r',
      [apiUrlVariable]: api.origin,
    });
  }

  /** Releases the Go SDK at `1.3.0`: its release pull request, the merge, then the tag. */
  async function releaseSdk(inputs?: Record<string, string>): Promise<IActionModeOutcome> {
    expect((await runRelease('sdk', pushToNext, inputs)).error).toBeNull();
    const merge = sdk.mergeReleasePullRequest();
    return runRelease('sdk', mergedEvent('o/r', 'release: 1.3.0', merge), inputs);
  }

  /** The codes of a run's findings, each with its severity. */
  function listCodes({ diagnostics }: IActionModeOutcome): string[] {
    return diagnostics.map(({ code, severity }) => `${code} ${severity}`);
  }

  it('opens a cli release PR after the sdk tag, at the next patch, with the sdk go.sum lines', async () => {
    const early = await runRelease('cli', pushToNext);
    expect(listCodes(early)).toEqual(['Release/CliNotInstallable warning']);
    expect(cliApi.listPulls('acme', 'acme-cli')).toEqual([]);

    const released = await releaseSdk();
    expect(released).toEqual({ diagnostics: [], error: null });
    expect(git(cliRemote, ['log', '-1', '--format=%s', 'next'])).toBe(
      `fix(deps): bump ${sdkModule} to v1.3.0`,
    );
    expect(git(cliRemote, ['diff', '--name-only', 'main', 'next']).split('\n')).toEqual([
      'go.mod',
      'go.sum',
    ]);
    expect(`${readCli('next', 'go.mod')}\n`).toBe(goModAt('v1.3.0'));
    expect(readCli('next', 'go.sum').split('\n')).toEqual([
      expect.stringMatching(/^example\.test\/acme\/acme-go v1\.3\.0 h1:\S+=$/u),
      expect.stringMatching(/^example\.test\/acme\/acme-go v1\.3\.0\/go\.mod h1:\S+=$/u),
    ]);

    expect((await runRelease('cli', pushToNext)).error).toBeNull();
    expect(cliApi.listPulls('acme', 'acme-cli').map(({ title }) => title)).toEqual([
      'release: 1.2.4',
    ]);
    expect(readCli(releaseHead, 'pkg/cmd/version.go')).toContain('"1.2.4"');
    expect(readCli(releaseHead, 'go.mod')).toContain(`module ${cliModule}\n`);
    expect(readCli(releaseHead, 'go.sum')).toBe(readCli('next', 'go.sum'));
  });

  it('changes nothing when the same release runs again', async () => {
    await releaseSdk();
    const tip = git(cliRemote, ['rev-parse', 'next']);
    const merge = git(sdk.remote, ['rev-parse', 'main']);

    const again = await runRelease('sdk', mergedEvent('o/r', 'release: 1.3.0', merge));

    expect(again).toEqual({ diagnostics: [], error: null });
    expect(git(cliRemote, ['rev-parse', 'next'])).toBe(tip);
  });

  it('moves the CLI to /v2 in the release PR of its version 2, and once only', async () => {
    await releaseSdk();
    pushToCliNext({ 'pkg/cmd/new.go': 'package cmd\n' }, 'feat!: rename every command');

    expect((await runRelease('cli', pushToNext)).error).toBeNull();
    expect(cliApi.listPulls('acme', 'acme-cli')[0]?.title).toBe('release: 2.0.0');
    expect(readCli(releaseHead, 'go.mod')).toContain(`module ${cliModule}/v2\n`);
    expect(readCli(releaseHead, 'cmd/acme/main.go')).toContain(`"${cliModule}/v2/pkg/cmd"`);
    expect(readCli(releaseHead, 'README.md')).toBe(`go install '${cliModule}/v2/cmd/acme@latest'`);
    const tip = git(cliRemote, ['rev-parse', releaseHead]);

    await runRelease('cli', pushToNext);
    expect(git(cliRemote, ['rev-parse', releaseHead])).toBe(tip);
  });

  it('opens no release PR for a CLI that replaces a module', async () => {
    await releaseSdk();
    const replaced = `${readCli('next', 'go.mod')}\n\nreplace ${sdkModule} => ../acme-go\n`;
    pushToCliNext({ 'go.mod': replaced }, 'fix: link the SDK');

    const outcome = await runRelease('cli', pushToNext);

    expect(listCodes(outcome)).toEqual(['Release/CliNotInstallable warning']);
    expect(cliApi.listPulls('acme', 'acme-cli')).toEqual([]);
  });

  it('says so when it cannot raise the CLI, and still releases the SDK', async () => {
    const tip = git(cliRemote, ['rev-parse', 'next']);

    const outcome = await releaseSdk({});

    expect(outcome.error).toBeNull();
    expect(listCodes(outcome)).toEqual(['Release/CliNotBumped warning']);
    expect(sdk.api.listReleases('o', 'r').map(({ tag_name: tag }) => tag)).toEqual(['v1.3.0']);
    expect(git(cliRemote, ['rev-parse', 'next'])).toBe(tip);
  });

  it('leaves a CLI whose config pins the SDK version', async () => {
    sdk.writeConfig(
      '  cli:\n    production_repo: acme/acme-cli\n    options: { go_sdk_version: v1.0.0 }\n',
    );
    const tip = git(cliRemote, ['rev-parse', 'next']);

    expect(listCodes(await releaseSdk())).toEqual(['Release/CliNotBumped note']);
    expect(git(cliRemote, ['rev-parse', 'next'])).toBe(tip);
  });

  it('uploads no asset twice for a cli release', async () => {
    await releaseSdk();
    await runRelease('cli', pushToNext);
    const merge = git(cliRemote, ['rev-parse', releaseHead]);
    git(cliRemote, ['update-ref', 'refs/heads/main', merge]);
    const event = mergedEvent('acme/acme-cli', 'release: 1.2.4', merge);

    expect(await runRelease('cli', event)).toEqual({ diagnostics: [], error: null });
    const [release] = cliApi.listReleases('acme', 'acme-cli');
    expect(release?.tag_name).toBe('v1.2.4');
    expect(release?.assets).toEqual([]);

    // GoReleaser, which the tag starts, uploads its archives; the action's second run leaves them.
    const host = new GithubGitHost({
      owner: 'acme',
      repository: 'acme-cli',
      tokenInput: 'token',
      environmentToken: undefined,
      apiBaseUrl: cliApi.origin,
      uploadBaseUrl: cliApi.origin,
    });
    await host.uploadAsset(String(release?.id), {
      name: 'acme_1.2.4_linux_amd64.tar.gz',
      contentType: 'application/gzip',
      bytes: Buffer.from('archive'),
    });
    const before = cliApi.listRecordedRequests().length;

    expect((await runRelease('cli', event)).error).toBeNull();
    const writes = cliApi
      .listRecordedRequests()
      .slice(before)
      .filter(({ method }) => method !== 'GET');
    expect(writes).toEqual([]);
    expect(cliApi.listReleases('acme', 'acme-cli')[0]?.assets).toHaveLength(1);
  });
});
