import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  DiagnosticSuppressionService,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import {
  GitCommitReaderService,
  GitRepositoryService,
  GitTagService,
  GithubGitHost,
  ReviewRequestState,
} from '@stainlex/repo';
import { YamlSourceService } from '@stainlex/source-positions';
import {
  BreakingClassifierService,
  GoCompatibilityRules,
  PythonCompatibilityRules,
  SurfaceDiffService,
  TypeScriptCompatibilityRules,
} from '@stainlex/surface';
import type { IClock, IOutputFile } from '@stainlex/writer-kit';

import { pythonProjectManifestPath } from '../../packages/release/src/constants/implicit-version-files.constant.js';
import { releaseConfigFileName } from '../../packages/release/src/constants/release-files.constant.js';
import type { IChangelogCommit } from '../../packages/release/src/interfaces/i-changelog-commit.js';
import type { IReleaseConfig } from '../../packages/release/src/interfaces/i-release-config.js';
import type { IReleasePublicationOutcome } from '../../packages/release/src/interfaces/i-release-publication-outcome.js';
import type { IReleasePullRequestPlan } from '../../packages/release/src/interfaces/i-release-pull-request-plan.js';
import type { IReleasePullRequestSource } from '../../packages/release/src/interfaces/i-release-pull-request-source.js';
import { ChangelogWriterService } from '../../packages/release/src/services/changelog-writer.service.js';
import { ConventionalCommitService } from '../../packages/release/src/services/conventional-commit.service.js';
import { ExtraFilesUpdaterService } from '../../packages/release/src/services/extra-files-updater.service.js';
import { ImplicitVersionFilesService } from '../../packages/release/src/services/implicit-version-files.service.js';
import { ReleaseBreakDetectionService } from '../../packages/release/src/services/release-break-detection.service.js';
import { ReleaseConfigService } from '../../packages/release/src/services/release-config.service.js';
import { ReleaseJsonService } from '../../packages/release/src/services/release-json.service.js';
import { ReleaseManifestService } from '../../packages/release/src/services/release-manifest.service.js';
import { ReleasePublicationService } from '../../packages/release/src/services/release-publication.service.js';
import { ReleasePullRequestService } from '../../packages/release/src/services/release-pull-request.service.js';
import { ReleaseTitleService } from '../../packages/release/src/services/release-title.service.js';
import {
  gitExecutable,
  SpawnProcessRunner,
} from '../../packages/release/src/services/spawn-process-runner.spec-support.js';
import { VersionRulesService } from '../../packages/release/src/services/version-rules.service.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { repositoryRoot } from './e2e-support.js';
import type { IF38Language } from './interfaces/i-f38-language.js';
import type { IF38MergedRelease } from './interfaces/i-f38-merged-release.js';
import type { IF38ReleaseServices } from './interfaces/i-f38-release-services.js';
import type { IF38SdkHistory } from './interfaces/i-f38-sdk-history.js';

/** The repository's web address the changelog links to. */
export const repositoryUrl = 'https://github.com/acme/acme-node';

/** The release files a commit on `next` keeps when an SDK tree replaces the rest. */
const releaseFiles: readonly string[] = [
  '.git',
  'CHANGELOG.md',
  '.release-please-manifest.json',
  releaseConfigFileName,
];

/**
 * The `release-please-config.json` a new SDK gets: stainlex writes none, and the guide has the reader copy the one
 * in "Release a CLI" and name the release type of the language, which is all that is changed here.
 *
 * @param language - the SDK's language.
 * @returns the file's text.
 */
function readGuideReleaseConfig(language: IF38Language): string {
  const guide = readFileSync(join(repositoryRoot, 'docs/cli/guides/release-a-cli.md'), 'utf8');
  const example = /```json\r?\n([^`]+)```/u.exec(guide)?.[1] ?? '';
  return example.replace('"release-type": "go"', `"release-type": "${language.releaseType}"`);
}

/**
 * Reads the release configuration the history's `main` holds.
 *
 * @param history - the SDK repository.
 * @returns the configuration.
 */
export function readReleaseConfig({ clonePath }: IF38SdkHistory): IReleaseConfig {
  return new ReleaseConfigService(new ReleaseJsonService(), new YamlSourceService()).read(
    git(clonePath, ['show', `main:${releaseConfigFileName}`]),
    releaseConfigFileName,
    new DiagnosticCollector(diagnosticCatalogue),
  );
}

/**
 * Runs one git command under a fixed identity and none of the caller's `GIT_` variables.
 *
 * @param cwd - where it runs.
 * @param args - the arguments.
 * @returns its standard output, trimmed.
 * @throws Error when git exits non-zero.
 */
export function git(cwd: string, args: readonly string[]): string {
  const child = spawnSync(gitExecutable, ['-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: 'stainlex fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'stainlex fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    },
  });
  if (child.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/**
 * Makes an SDK repository released at a version: `main` holds the release config, the manifest, the changelog and the
 * tree, tagged `v<version>`; `next` starts there. Both are pushed to a bare remote.
 *
 * @param root - a fresh directory for the remote and the clone.
 * @param version - the released version.
 * @param language - the SDK's language.
 * @param tree - the SDK's files, whose version files are set to `version`.
 * @returns the history.
 */
export function createSdkHistory(
  root: string,
  version: string,
  language: IF38Language,
  tree: string,
): IF38SdkHistory {
  const remotePath = join(root, 'remote.git');
  const clonePath = join(root, 'clone');
  rmSync(root, { recursive: true, force: true });
  mkdirSync(remotePath, { recursive: true });
  mkdirSync(clonePath, { recursive: true });
  git(remotePath, ['init', '--quiet', '--bare', '--initial-branch=main']);
  git(clonePath, ['init', '--quiet', '--initial-branch=main']);
  copySdk(tree, { clonePath, version, language });
  writeFileSync(join(clonePath, '.release-please-manifest.json'), `{\n  ".": "${version}"\n}\n`);
  writeFileSync(join(clonePath, releaseConfigFileName), readGuideReleaseConfig(language));
  writeFileSync(
    join(clonePath, 'CHANGELOG.md'),
    `# Changelog\n\n## ${version} (2026-01-01)\n\n### Features\n\n* the release before\n`,
  );
  git(clonePath, ['add', '--all']);
  git(clonePath, ['commit', '--quiet', '-m', `release: ${version}`]);
  git(clonePath, ['tag', `v${version}`]);
  git(clonePath, ['remote', 'add', 'origin', remotePath]);
  git(clonePath, ['checkout', '--quiet', '-b', 'next']);
  git(clonePath, ['push', '--quiet', 'origin', 'main', 'next', `v${version}`]);
  return { clonePath, remotePath, version, language };
}

/**
 * Commits to `next` and pushes it.
 *
 * @param history - the SDK repository.
 * @param message - the commit message.
 * @param tree - an SDK's files that replace every file but the release files, or `null` for an
 *   empty commit.
 * @returns the commit's full hash.
 */
export function commitOnNext(
  history: IF38SdkHistory,
  message: string,
  tree: string | null,
): string {
  const { clonePath } = history;
  git(clonePath, ['checkout', '--quiet', 'next']);
  if (tree !== null) {
    readdirSync(clonePath)
      .filter((entry) => !releaseFiles.includes(entry))
      .forEach((entry) => rmSync(join(clonePath, entry), { recursive: true, force: true }));
    copySdk(tree, history);
  }
  git(clonePath, ['add', '--all']);
  git(clonePath, ['commit', '--quiet', '--allow-empty', '-m', message]);
  git(clonePath, ['push', '--quiet', 'origin', 'next']);
  return git(clonePath, ['rev-parse', 'HEAD']);
}

/**
 * Wires the release services to the scripted GitHub API, real git and a fixed clock.
 *
 * @param api - the started scripted GitHub API.
 * @param clock - the changelog heading's date source.
 * @returns the services.
 */
export function createReleaseServices(api: IScriptedGithubApi, clock: IClock): IF38ReleaseServices {
  const host = new GithubGitHost({
    owner: 'o',
    repository: 'r',
    tokenInput: 'input-token',
    environmentToken: undefined,
    apiBaseUrl: api.origin,
    uploadBaseUrl: api.origin,
  });
  const runner = new SpawnProcessRunner();
  const json = new ReleaseJsonService();
  const versions = new VersionRulesService();
  const titles = new ReleaseTitleService(versions);
  const extraFiles = new ExtraFilesUpdaterService(json, new YamlSourceService());
  const manifests = new ReleaseManifestService(json);
  const implicitFiles = new ImplicitVersionFilesService(json, extraFiles);
  return {
    pullRequests: new ReleasePullRequestService(host, {
      versions,
      changelog: new ChangelogWriterService(clock),
      manifests,
      extraFiles,
      implicitFiles,
      titles,
    }),
    publication: new ReleasePublicationService(
      host,
      new GitTagService(runner, gitExecutable),
      titles,
    ),
    commits: new ConventionalCommitService(new GitCommitReaderService(runner, gitExecutable)),
    breaks: new ReleaseBreakDetectionService(
      new GitRepositoryService(runner, gitExecutable),
      new BreakingClassifierService(new SurfaceDiffService(), [
        new TypeScriptCompatibilityRules(),
        new PythonCompatibilityRules(),
        new GoCompatibilityRules(),
      ]),
      new DiagnosticSuppressionService(diagnosticCatalogue),
    ),
    manifests,
    implicitFiles,
  };
}

/**
 * Reads what the release PR is planned from, as release mode does: the config, manifest and changelog of
 * the release branch, the version files the release asks for, and the commits on `next` since the manifest version's tag.
 *
 * @param history - the SDK repository.
 * @param services - the release services.
 * @param overrides - fields that differ, such as the detected breaks.
 * @returns the source.
 */
export async function readReleaseSource(
  history: IF38SdkHistory,
  services: IF38ReleaseServices,
  overrides: Partial<IReleasePullRequestSource> = {},
): Promise<IReleasePullRequestSource> {
  const { clonePath, version } = history;
  const config = readReleaseConfig(history);
  const trackedFiles = git(clonePath, ['ls-tree', '-r', '--name-only', 'next']).split('\n');
  const readNext = (path: string): string => `${git(clonePath, ['show', `next:${path}`])}\n`;
  const implicitPaths = services.implicitFiles.listCandidatePaths(
    config.releaseType,
    trackedFiles.includes(pythonProjectManifestPath) ? readNext(pythonProjectManifestPath) : null,
    trackedFiles,
  );
  const manifestText = git(clonePath, ['show', 'main:.release-please-manifest.json']);
  return {
    config,
    manifest: services.manifests.read(`${manifestText}\n`, '.release-please-manifest.json'),
    sourceCommit: git(clonePath, ['rev-parse', 'next']),
    commits: await services.commits.listCommitsSince(clonePath, 'next', `v${version}`),
    breaks: [],
    releaseBranch: 'main',
    remoteBranches: ['main', 'next'],
    reviewers: [],
    repositoryUrl,
    changelog: `${git(clonePath, ['show', 'main:CHANGELOG.md'])}\n`,
    extraFiles: [],
    implicitFiles: implicitPaths
      .filter((path) => trackedFiles.includes(path))
      .map((path) => ({ path, content: readNext(path) })),
    ...overrides,
  };
}

/**
 * Keeps the release PR current, as release mode does: plans it, commits the planned files to its
 * head branch (on top of the branch when it exists, else from `next`), pushes, then publishes.
 *
 * @param history - the SDK repository.
 * @param services - the release services.
 * @param collector - receives the plan's findings.
 * @param overrides - the source's fields that differ from {@link readReleaseSource}'s, such as the
 *   detected breaks.
 * @returns the plan, or `null` when there is nothing to release.
 */
export async function keepReleasePullRequest(
  history: IF38SdkHistory,
  services: IF38ReleaseServices,
  collector: DiagnosticCollector,
  overrides: Partial<IReleasePullRequestSource> = {},
): Promise<IReleasePullRequestPlan | null> {
  const source = await readReleaseSource(history, services, overrides);
  const plan = await services.pullRequests.planPullRequest(source, collector);
  if (plan === null) {
    return null;
  }
  const { clonePath } = history;
  const { head } = plan.draft;
  const hasHead = git(clonePath, ['branch', '--list', head]) !== '';
  git(
    clonePath,
    hasHead ? ['checkout', '--quiet', head] : ['checkout', '--quiet', '-b', head, 'next'],
  );
  writeFiles(clonePath, plan.files);
  git(clonePath, ['add', '--all']);
  git(clonePath, ['commit', '--quiet', '--allow-empty', '-m', `release: ${plan.version}`]);
  git(clonePath, ['push', '--quiet', 'origin', head]);
  await services.pullRequests.publishPullRequest(plan);
  return plan;
}

/**
 * Merges the release PR's head branch into `main` with a merge commit and pushes `main`.
 *
 * @param history - the SDK repository.
 * @param head - the release PR's head branch.
 * @returns the merge commit and the `CHANGELOG.md` it holds.
 */
export function mergeReleaseBranch(history: IF38SdkHistory, head: string): IF38MergedRelease {
  const { clonePath } = history;
  git(clonePath, ['checkout', '--quiet', 'main']);
  git(clonePath, ['merge', '--quiet', '--no-ff', '-m', `Merge ${head}`, head]);
  git(clonePath, ['push', '--quiet', 'origin', 'main']);
  return {
    commit: git(clonePath, ['rev-parse', 'HEAD']),
    changelog: readFileSync(join(clonePath, 'CHANGELOG.md'), 'utf8'),
  };
}

/**
 * Tags and releases a merged release PR, as release mode does on its `closed` event (task 576). The
 * scripted API does not merge, so the merged request is the planned PR marked merged.
 *
 * @param history - the SDK repository.
 * @param services - the release services.
 * @param plan - the release PR's last plan, whose title is the one merged.
 * @param merged - the merge commit and its changelog.
 * @returns what the publication wrote.
 */
export function publishMergedRelease(
  history: IF38SdkHistory,
  services: IF38ReleaseServices,
  plan: IReleasePullRequestPlan,
  merged: IF38MergedRelease,
): Promise<IReleasePublicationOutcome> {
  return services.publication.publish({
    mergedRequest: {
      id: plan.openRequest?.id ?? '1',
      url: null,
      head: plan.draft.head,
      base: plan.draft.base,
      title: plan.draft.title,
      body: plan.draft.body,
      reviewers: [],
      state: ReviewRequestState.merged,
      headCommit: null,
      createdAt: null,
    },
    config: readReleaseConfig(history),
    repositoryPath: history.clonePath,
    remote: 'origin',
    releaseCommit: merged.commit,
    changelog: merged.changelog,
    prerelease: false,
    assets: [],
  });
}

/**
 * Writes a replayed changelog commit back as the Conventional Commit message it was rendered from.
 *
 * @param commit - the commit.
 * @returns `type(scope): description`, or `type: description` with no scope.
 */
export function toConventionalMessage(commit: IChangelogCommit): string {
  const scope = commit.scope === null ? '' : `(${commit.scope})`;
  return `${commit.type}${scope}: ${commit.description}`;
}

/**
 * Reads one file of the plan's head branch files.
 *
 * @param plan - the release PR plan.
 * @param path - the file's path.
 * @returns its content, or `''` when the plan has no such file.
 */
export const readPlannedFile = (plan: IReleasePullRequestPlan | null, path: string): string =>
  plan?.files.find((file) => file.path === path)?.content ?? '';

/**
 * Reads the version each of the SDK's own version files holds at a revision.
 *
 * @param history - the SDK repository.
 * @param revision - the branch, tag or commit.
 * @returns the version by file path.
 */
export const readSdkVersions = (
  { clonePath, language }: IF38SdkHistory,
  revision: string,
): Record<string, string | undefined> =>
  Object.fromEntries(
    Object.entries(language.versionFiles).map(([path, pattern]) => [
      path,
      pattern.exec(git(clonePath, ['show', `${revision}:${path}`]))?.[0],
    ]),
  );

/** Copies an SDK's files into the clone and sets its version files to the released version. */
function copySdk(tree: string, history: Omit<IF38SdkHistory, 'remotePath'>): void {
  const { clonePath, version, language } = history;
  cpSync(tree, clonePath, { recursive: true });
  for (const [path, pattern] of Object.entries(language.versionFiles)) {
    const file = join(clonePath, path);
    writeFileSync(file, readFileSync(file, 'utf8').replace(pattern, version));
  }
}

/** Writes files below a root. */
function writeFiles(root: string, files: readonly IOutputFile[]): void {
  for (const { path, content } of files) {
    writeFileSync(join(root, path), content);
  }
}
