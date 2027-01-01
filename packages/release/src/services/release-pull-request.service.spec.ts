import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { GithubGitHost } from '@stainlex/repo';
import { YamlSourceService } from '@stainlex/source-positions';
import type { IClock } from '@stainlex/writer-kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GithubFakeClient, repoPath } from '../../../../test/support/github-fake-client.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../../../../test/support/scripted-github-api.mjs';
import { observedChangelogSections } from '../constants/changelog.constant.js';
import { defaultReleaseFileFormat } from '../constants/release-files.constant.js';
import { titleVersionPlaceholder } from '../constants/release-pull-request.constant.js';
import { VersioningStrategy } from '../enums/versioning-strategy.enum.js';
import type { IChangedDefault } from '../interfaces/i-changed-default.js';
import type { IChangelogCommit } from '../interfaces/i-changelog-commit.js';
import type { IReleaseConfig } from '../interfaces/i-release-config.js';
import type { IReleasePullRequestPlan } from '../interfaces/i-release-pull-request-plan.js';
import type { IReleasePullRequestSource } from '../interfaces/i-release-pull-request-source.js';
import { ChangelogWriterService } from './changelog-writer.service.js';
import { ExtraFilesUpdaterService } from './extra-files-updater.service.js';
import { ImplicitVersionFilesService } from './implicit-version-files.service.js';
import { ReleaseJsonService } from './release-json.service.js';
import { ReleaseManifestService } from './release-manifest.service.js';
import { ReleasePullRequestService } from './release-pull-request.service.js';
import { ReleaseTitleService } from './release-title.service.js';
import { VersionRulesService } from './version-rules.service.js';

const config: IReleaseConfig = {
  schema: 'https://example.invalid/schema.json',
  includeVInTag: true,
  includeComponentInTag: false,
  versioning: VersioningStrategy.prerelease,
  prerelease: true,
  bumpMinorPreMajor: true,
  bumpPatchForMinorPreMajor: false,
  pullRequestHeader: 'Automated Release PR',
  pullRequestTitlePattern: `release: ${titleVersionPlaceholder}`,
  changelogSections: observedChangelogSections,
  releaseType: 'go',
  extraFiles: ['internal/version.go'],
  format: defaultReleaseFileFormat,
};

const commit = (type: string, sha: string, isBreaking = false): IChangelogCommit => ({
  type,
  scope: null,
  isBreaking,
  description: `a ${type} change`,
  footers: [],
  sha: sha.repeat(40),
});

const defaultHead = 'release-please--branches--main--changes--next';
const clock: IClock = { now: () => new Date('2026-11-14T10:00:00Z') };
const json = new ReleaseJsonService();
const manifests = new ReleaseManifestService(json);

/** The `next` commit every planned source is read at. */
const sourceCommit = 'c'.repeat(40);

const sourceAt = (
  version: string | null,
  overrides: Partial<IReleasePullRequestSource> = {},
): IReleasePullRequestSource => ({
  config,
  manifest:
    version === null
      ? null
      : { entries: [{ path: '.', version }], format: defaultReleaseFileFormat },
  sourceCommit,
  commits: [commit('feat', 'a')],
  breaks: [],
  releaseBranch: 'main',
  remoteBranches: ['main', 'next'],
  reviewers: ['alice', 'bob'],
  repositoryUrl: 'https://github.com/acme/acme-go',
  changelog: '# Changelog\n\n## 1.2.3 (2026-11-01)\n\n### Features\n\n* old\n',
  extraFiles: [
    {
      path: 'internal/version.go',
      content: 'package internal\n\nconst PackageVersion = "1.2.3" // x-release-please-version\n',
    },
  ],
  implicitFiles: [],
  ...overrides,
});

const fake = new GithubFakeClient();
let api: IScriptedGithubApi;
let service: ReleasePullRequestService;
let collector: DiagnosticCollector;

beforeEach(async () => {
  api = await startScriptedGithubApi();
  fake.api = api;
  const host = new GithubGitHost({
    owner: 'o',
    repository: 'r',
    tokenInput: 'input-token',
    environmentToken: undefined,
    apiBaseUrl: api.origin,
    uploadBaseUrl: api.origin,
  });
  const versions = new VersionRulesService();
  const extraFiles = new ExtraFilesUpdaterService(json, new YamlSourceService());
  service = new ReleasePullRequestService(host, {
    versions,
    changelog: new ChangelogWriterService(clock),
    manifests,
    extraFiles,
    implicitFiles: new ImplicitVersionFilesService(json, extraFiles),
    titles: new ReleaseTitleService(versions),
  });
  collector = new DiagnosticCollector(diagnosticCatalogue);
});

afterEach(async () => {
  await fake.stop();
});

/** Plans and publishes one run, as the action's release mode does around its push. */
async function runRelease(source: IReleasePullRequestSource): Promise<string | null> {
  const plan = await service.planPullRequest(source, collector);
  if (plan === null) {
    return null;
  }
  await service.publishPullRequest(plan);
  return plan.version;
}

const reviewerRequests = (): number =>
  api.listRecordedRequests().filter((request) => request.path.endsWith('/requested_reviewers'))
    .length;

/** A person edits the open release PR's title on the forge. */
async function editTitle(title: string): Promise<void> {
  await fake.send('PATCH', `${repoPath}/pulls/1`, { title });
}

/** A person rewrites the open release PR's body on the forge. */
async function editBody(rewrite: (body: string) => string): Promise<void> {
  const body = api.listPulls('o', 'r')[0]?.body ?? '';
  await fake.send('PATCH', `${repoPath}/pulls/1`, { body: rewrite(body) });
}

const withoutMarker = (body: string): string =>
  body.replace(/\n\n<!-- stainlex:computed-version [^>]+ -->$/, '');

const markerMissing = 'Release/ComputedVersionMarkerMissing warning';

/** The run's findings as `code severity`. */
const listFindings = (): string[] =>
  collector.list().map((finding) => `${finding.code} ${finding.severity}`);

describe('ReleasePullRequestService, implicit version files (597-Q)', () => {
  const sdkConfig = (releaseType: string): IReleaseConfig => ({
    ...config,
    releaseType,
    extraFiles: [],
  });
  const findPlanned = (plan: IReleasePullRequestPlan | null, path: string): string | undefined =>
    plan?.files.find((planned) => planned.path === path)?.content;

  it('an adopted node SDK with an unchanged config bumps package.json in the release PR', async () => {
    const plan = await service.planPullRequest(
      sourceAt('1.2.3', {
        config: sdkConfig('node'),
        extraFiles: [],
        implicitFiles: [
          { path: 'package.json', content: '{\n  "name": "sdk",\n  "version": "1.2.3"\n}' },
        ],
      }),
      collector,
    );

    expect(findPlanned(plan, 'package.json')).toBe('{\n  "name": "sdk",\n  "version": "1.3.0"\n}');
  });

  it.each([
    ['on its own', []],
    [
      'also when extra-files lists them',
      ['package.json', 'manifest.json'].map((name) => ({
        type: 'json' as const,
        path: `packages/mcp-server/${name}`,
        jsonpath: '$.version' as const,
      })),
    ],
  ])('bumps both MCP versions with the SDK, %s', async (_case, extraFiles) => {
    const mcpFiles = ['package.json', 'manifest.json'].map((name) => ({
      path: `packages/mcp-server/${name}`,
      content: `{\n  "name": "acme-mcp",\n  "version": "0.0.1"\n}\n`,
    }));
    const plan = await service.planPullRequest(
      sourceAt('1.2.3', {
        config: { ...sdkConfig('node'), extraFiles },
        implicitFiles: [{ path: 'package.json', content: '{"version":"1.2.3"}' }, ...mcpFiles],
        extraFiles: extraFiles.length === 0 ? [] : mcpFiles,
      }),
      collector,
    );

    expect(findPlanned(plan, 'package.json')).toBe('{"version":"1.3.0"}');
    for (const { path, content } of mcpFiles) {
      expect(findPlanned(plan, path)).toBe(content.replace('0.0.1', '1.3.0'));
    }
  });

  it('an adopted python SDK with an unchanged config bumps pyproject.toml in the release PR', async () => {
    const plan = await service.planPullRequest(
      sourceAt('1.2.3', {
        config: sdkConfig('python'),
        extraFiles: [],
        implicitFiles: [
          { path: 'pyproject.toml', content: '[project]\nname = "sdk"\nversion = "1.2.3"\n' },
        ],
      }),
      collector,
    );

    expect(findPlanned(plan, 'pyproject.toml')).toBe(
      '[project]\nname = "sdk"\nversion = "1.3.0"\n',
    );
  });

  it.each([[], ['src/version.ts']])(
    'bumps the src/version.ts of a node SDK once, with extra-files %j',
    async (...extraFiles) => {
      const path = 'src/version.ts';
      const content = "export const VERSION = '1.2.3'; // x-release-please-version\n";
      const plan = await service.planPullRequest(
        sourceAt('1.2.3', {
          config: { ...sdkConfig('node'), extraFiles },
          extraFiles: extraFiles.map((listed) => ({ path: listed, content })),
          implicitFiles: [{ path, content }],
        }),
        collector,
      );

      expect(plan?.files.filter((planned) => planned.path === path)).toEqual([
        { path, content: content.replace('1.2.3', '1.3.0') },
      ]);
      expect(collector.list()).toEqual([]);
    },
  );

  it('writes a file once when extra-files lists it too, and bumps no package.json for go', async () => {
    const pyproject = '[project]\nversion = "1.2.3"\n';
    const plan = await service.planPullRequest(
      sourceAt('1.2.3', {
        config: {
          ...sdkConfig('python'),
          extraFiles: [{ type: 'toml', path: 'pyproject.toml', jsonpath: '$.project.version' }],
        },
        extraFiles: [{ path: 'pyproject.toml', content: pyproject }],
        implicitFiles: [{ path: 'pyproject.toml', content: pyproject }],
      }),
      collector,
    );
    expect(plan?.files.filter((planned) => planned.path === 'pyproject.toml')).toEqual([
      { path: 'pyproject.toml', content: '[project]\nversion = "1.3.0"\n' },
    ]);

    const goPlan = await service.planPullRequest(
      sourceAt('1.2.3', {
        implicitFiles: [{ path: 'package.json', content: '{"version":"1.2.3"}' }],
      }),
      collector,
    );
    expect(findPlanned(goPlan, 'package.json')).toBeUndefined();
  });
});

describe('ReleasePullRequestService', () => {
  it('opens the PR from next to the release branch with the title, body and reviewers', async () => {
    const breaks = [{ symbol: 'go:Client.Messages.New', reason: 'the params type is renamed' }];

    const version = await runRelease(sourceAt('1.2.3', { breaks }));

    const [pull] = api.listPulls('o', 'r');
    expect(version).toBe('2.0.0');
    expect(pull?.head.ref).toBe(defaultHead);
    expect(pull?.base.ref).toBe('main');
    expect(pull?.title).toBe('release: 2.0.0');
    expect(pull?.body).toBe(
      [
        'Automated Release PR',
        '---',
        '',
        '## 2.0.0 (2026-11-14)',
        '',
        'Full Changelog: [v1.2.3...v2.0.0](https://github.com/acme/acme-go/compare/v1.2.3...v2.0.0)',
        '',
        '### Features',
        '',
        `* a feat change ([aaaaaaa](https://github.com/acme/acme-go/commit/${'a'.repeat(40)}))`,
        '',
        '### Detected breaking changes',
        '',
        '* `go:Client.Messages.New`: the params type is renamed',
        '',
        `<!-- stainlex:computed-version 2.0.0 planned-from ${sourceCommit} -->`,
      ].join('\n'),
    );
    expect(pull?.requested_reviewers.map((user) => user.login)).toEqual(['alice', 'bob']);
    expect(collector.list()).toEqual([]);
  });

  it('lists a changed default on its own line, summed up over the commits, and never raises the version for it (D273)', async () => {
    const changing = (
      sha: string,
      ...changedDefaults: readonly IChangedDefault[]
    ): IChangelogCommit => ({
      ...commit('fix', sha),
      changedDefaults,
    });
    const retries = { name: 'client.retryPolicy.maxRetries', from: '2', to: '5' };

    const plan = await service.planPullRequest(
      sourceAt('1.3.0', {
        commits: [
          changing('a', { name: 'client.timeoutMs', from: '60000', to: '45000' }, retries),
          changing('b', { name: 'client.timeoutMs', from: '45000', to: '30000' }),
          changing('d', { ...retries, from: '5', to: '2' }),
        ],
      }),
      collector,
    );

    expect(plan?.version).toBe('1.3.1');
    expect(plan?.draft.body).toContain(
      '\n### Changed defaults\n\n* changed default `client.timeoutMs`: 60000 to 30000\n\n<!--',
    );
    expect(plan?.draft.body).not.toContain('maxRetries');
  });

  it('a detected break on a fix commit bumps major at or above 1.0.0, leaving the changelog input as written', async () => {
    const breaks = [{ symbol: 'go:Client.Messages.New', reason: null }];

    const plan = await service.planPullRequest(
      sourceAt('1.3.0', { commits: [commit('fix', 'b')], breaks }),
      collector,
    );

    const changelog = plan?.files.find(({ path }) => path === 'CHANGELOG.md')?.content ?? '';
    expect(plan?.version).toBe('2.0.0');
    expect(plan?.draft.title).toBe('release: 2.0.0');
    expect(changelog).toContain('### Bug Fixes');
    expect(changelog).not.toContain('BREAKING CHANGES');
  });

  it('a detected break before 1.0.0 bumps minor under bump-minor-pre-major', async () => {
    const breaks = [{ symbol: 'go:Client.Messages.New', reason: null }];

    const version = await runRelease(sourceAt('0.4.2', { commits: [commit('fix', 'b')], breaks }));

    expect(version).toBe('0.5.0');
  });

  it('reuses an existing release-please branch for the release branch', async () => {
    const existing = 'release-please--branches--main--components--acme';

    await runRelease(sourceAt('1.2.3', { remoteBranches: ['main', 'next', existing] }));

    expect(api.listPulls('o', 'r')[0]?.head.ref).toBe(existing);
  });

  it('asks no one when codeflow.reviewers is empty', async () => {
    await runRelease(sourceAt('1.2.3', { reviewers: [] }));

    expect(reviewerRequests()).toBe(0);
  });

  it('updates the open PR on a rerun, to the newly computed version, and asks reviewers once', async () => {
    await runRelease(sourceAt('1.2.3', { commits: [commit('fix', 'b')] }));
    const version = await runRelease(
      sourceAt('1.2.3', { commits: [commit('fix', 'b'), commit('feat', 'c')] }),
    );

    expect(version).toBe('1.3.0');
    expect(api.listPulls('o', 'r')).toHaveLength(1);
    expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 1.3.0');
    expect(reviewerRequests()).toBe(1);
    expect(collector.list()).toEqual([]);
  });

  it('re-renders the branch at a version a person put in the title, and keeps it on later runs', async () => {
    await runRelease(sourceAt('1.2.3'));
    await editTitle('release: 3.0.0');

    const plan = await service.planPullRequest(sourceAt('1.2.3'), collector);
    if (plan === null) {
      throw new TypeError('expected a plan');
    }
    await service.publishPullRequest(plan);
    const laterVersion = await runRelease(
      sourceAt('1.2.3', { commits: [commit('feat', 'a'), commit('fix', 'd')] }),
    );

    const files = new Map(plan.files.map((file) => [file.path, file.content]));
    expect(plan.version).toBe('3.0.0');
    expect(files.get('.release-please-manifest.json')).toBe('{\n  ".": "3.0.0"\n}');
    expect(files.get('CHANGELOG.md')).toMatch(/^# Changelog\n\n## 3\.0\.0 \(2026-11-14\)\n/);
    expect(files.get('CHANGELOG.md')).toContain('\n\n## 1.2.3 (2026-11-01)\n');
    expect(files.get('internal/version.go')).toContain('"3.0.0" // x-release-please-version');
    expect(plan.draft.title).toBe('release: 3.0.0');
    expect(plan.draft.body).toContain('\n## 3.0.0 (2026-11-14)\n');
    expect(plan.draft.body).toContain(
      `<!-- stainlex:computed-version 1.3.0 planned-from ${sourceCommit} -->`,
    );
    expect(laterVersion).toBe('3.0.0');
    expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 3.0.0');
    expect(collector.list()).toEqual([]);
  });

  it('honours a pre-release version in the title', async () => {
    await runRelease(sourceAt('1.3.0'));
    await editTitle('release: 1.4.0-beta.1');

    expect(await runRelease(sourceAt('1.3.0'))).toBe('1.4.0-beta.1');
  });

  it.each([
    ['release: 1.0.0', 'below'],
    ['release: 1.3.0', 'equal to'],
    ['release: soon', 'not a version'],
    ['ship it', 'not the title pattern'],
  ])(
    'raises Release/TitleVersionInvalid for %s (%s) and keeps the computed version',
    async (title) => {
      await runRelease(sourceAt('1.3.0'));
      await editTitle(title);

      const version = await runRelease(sourceAt('1.3.0'));

      expect(version).toBe('1.4.0');
      expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 1.4.0');
      expect(collector.list()).toEqual([
        expect.objectContaining({ code: 'Release/TitleVersionInvalid', severity: 'error' }),
      ]);
    },
  );

  it('releases the computed version with a Warning when the marker is deleted and the heading kept', async () => {
    await runRelease(sourceAt('1.2.3'));
    await editTitle('release: 3.0.0');
    await runRelease(sourceAt('1.2.3'));
    await editBody(withoutMarker);

    const version = await runRelease(sourceAt('1.2.3'));

    expect(version).toBe('1.3.0');
    expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 1.3.0');
    expect(listFindings()).toEqual([markerMissing]);
    expect(collector.list()[0]?.message).toContain('#1');
    expect(collector.list()[0]?.message).toContain('override, if any, was dropped');
    expect(api.listPulls('o', 'r')[0]?.body).toContain(
      `<!-- stainlex:computed-version 1.3.0 planned-from ${sourceCommit} -->`,
    );
  });

  it('keeps an override on a later run while the marker is present', async () => {
    await runRelease(sourceAt('1.2.3'));
    await editTitle('release: 3.0.0');
    await runRelease(sourceAt('1.2.3'));

    const version = await runRelease(
      sourceAt('1.2.3', { commits: [commit('feat', 'a'), commit('fix', 'b')] }),
    );

    expect(version).toBe('3.0.0');
    expect(listFindings()).toEqual([]);
  });

  it('releases an override below a later computed version, with a Warning naming both', async () => {
    await runRelease(sourceAt('1.3.0'));
    await editTitle('release: 1.4.1');
    await runRelease(sourceAt('1.3.0'));

    const version = await runRelease(
      sourceAt('1.3.0', { commits: [commit('feat', 'a'), commit('fix', 'b', true)] }),
    );

    expect(version).toBe('1.4.1');
    expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 1.4.1');
    expect(listFindings()).toEqual(['Release/TitleVersionBelowComputed warning']);
    expect(collector.list()[0]?.message).toContain('#1');
    expect(collector.list()[0]?.message).toContain('1.4.1');
    expect(collector.list()[0]?.message).toContain('2.0.0');
  });

  it('re-applies an override edited again after the marker was lost', async () => {
    await runRelease(sourceAt('1.2.3'));
    await editTitle('release: 3.0.0');
    await editBody(withoutMarker);
    await runRelease(sourceAt('1.2.3'));
    await editTitle('release: 3.0.0');

    expect(await runRelease(sourceAt('1.2.3'))).toBe('3.0.0');
  });

  it('drops the override with a Warning when the marker and the heading are both deleted', async () => {
    await runRelease(sourceAt('1.2.3'));
    await editTitle('release: 3.0.0');
    await editBody(() => 'Rewritten by hand.');

    const version = await runRelease(sourceAt('1.2.3'));

    expect(version).toBe('1.3.0');
    expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 1.3.0');
    expect(listFindings()).toEqual([markerMissing]);
  });

  it('releases a break at its computed version, with a Warning, after the marker is lost', async () => {
    await runRelease(sourceAt('1.3.0'));
    await editBody(withoutMarker);

    const version = await runRelease(
      sourceAt('1.3.0', { commits: [commit('feat', 'a'), commit('fix', 'b', true)] }),
    );

    expect(version).toBe('2.0.0');
    expect(api.listPulls('o', 'r')[0]?.title).toBe('release: 2.0.0');
    expect(listFindings()).toEqual([markerMissing]);
  });

  it('recomputes with a Warning when the marker is lost and the title is untouched', async () => {
    await runRelease(sourceAt('1.2.3'));
    await editBody(withoutMarker);

    expect(await runRelease(sourceAt('1.2.3'))).toBe('1.3.0');
    expect(listFindings()).toEqual([markerMissing]);
  });

  it('raises Release/ExtraFileMissing and plans no PR when a listed extra file is not supplied', async () => {
    const plan = await service.planPullRequest(sourceAt('1.2.3', { extraFiles: [] }), collector);

    expect(plan).toBeNull();
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Release/ExtraFileMissing',
        severity: 'error',
        message: expect.stringContaining("'internal/version.go'") as string,
      }),
    ]);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it("bumps a Python SDK's pyproject.toml project version in the release PR's files (597-P)", async () => {
    const pyprojectConfig: IReleaseConfig = {
      ...config,
      releaseType: 'python',
      extraFiles: [{ type: 'toml', path: 'pyproject.toml', jsonpath: '$.project.version' }],
    };
    const content = '[project]\nname = "acme"\nversion = "1.2.3"\n';

    const plan = await service.planPullRequest(
      sourceAt('1.2.3', {
        config: pyprojectConfig,
        extraFiles: [{ path: 'pyproject.toml', content }],
      }),
      collector,
    );

    const pyproject = plan?.files.find((file) => file.path === 'pyproject.toml');
    expect(pyproject?.content).toBe(content.replace('"1.2.3"', `"${plan?.version ?? ''}"`));
    expect(plan?.version).not.toBe('1.2.3');
    expect(collector.list()).toEqual([]);
  });

  it('raises Release/ExtraFileNotListed (Note) for a supplied file extra-files does not list', async () => {
    const extraFiles = [
      ...sourceAt('1.2.3').extraFiles,
      { path: 'src/version.ts', content: "export const VERSION = '1.2.3';\n" },
    ];

    const plan = await service.planPullRequest(sourceAt('1.2.3', { extraFiles }), collector);

    expect(plan?.files.map((file) => file.path)).not.toContain('src/version.ts');
    expect(listFindings()).toEqual(['Release/ExtraFileNotListed note']);
    expect(collector.list()[0]?.message).toContain("'src/version.ts'");
  });

  it('asks the reviewers again on the next run when the request failed after the PR opened', async () => {
    api.scriptFailure({
      method: 'POST',
      path: `${repoPath}/pulls/1/requested_reviewers`,
      status: 422,
      message: 'Reviews may only be requested from collaborators.',
    });
    await expect(runRelease(sourceAt('1.2.3'))).rejects.toThrow();

    await runRelease(sourceAt('1.2.3'));
    await runRelease(sourceAt('1.2.3'));

    expect(api.listPulls('o', 'r')).toHaveLength(1);
    expect(api.listPulls('o', 'r')[0]?.requested_reviewers.map((user) => user.login)).toEqual([
      'alice',
      'bob',
    ]);
    expect(reviewerRequests()).toBe(2);
  });

  it('asks only the configured reviewers the PR does not ask yet', async () => {
    await runRelease(sourceAt('1.2.3', { reviewers: ['alice'] }));
    await runRelease(sourceAt('1.2.3', { reviewers: ['alice', 'bob'] }));

    const reviewerBodies = api
      .listRecordedRequests()
      .filter((request) => request.path.endsWith('/requested_reviewers'))
      .map((request) => request.bodyText);
    expect(reviewerBodies).toEqual(['{"reviewers":["alice"]}', '{"reviewers":["bob"]}']);
  });

  it('starts a repository with no manifest at the first version and writes its manifest', async () => {
    const plan = await service.planPullRequest(sourceAt(null, { changelog: null }), collector);

    const files = new Map(plan?.files.map((file) => [file.path, file.content]));
    expect(plan?.version).toBe('0.1.0-alpha.1');
    expect(files.get('.release-please-manifest.json')).toBe('{\n  ".": "0.1.0-alpha.1"\n}');
    expect(files.get('CHANGELOG.md')).toMatch(
      /^# Changelog\n\n## 0\.1\.0-alpha\.1 \(2026-11-14\)\n/,
    );
  });

  it('records the next commit it was planned from in the hidden line, which the title service reads back', async () => {
    await runRelease(sourceAt('1.2.3'));

    const body = api.listPulls('o', 'r')[0]?.body ?? '';
    expect(new ReleaseTitleService(new VersionRulesService()).readPlannedFromCommit(body)).toBe(
      sourceCommit,
    );
    expect(
      new ReleaseTitleService(new VersionRulesService()).readPlannedFromCommit(
        '<!-- stainlex:computed-version 1.3.0 -->',
      ),
    ).toBeNull();
  });

  it('writes nothing to the forge on a rerun whose title, body and reviewers are unchanged', async () => {
    await runRelease(sourceAt('1.2.3'));
    const recordedBefore = api.listRecordedRequests().length;

    await runRelease(sourceAt('1.2.3'));

    const writes = api
      .listRecordedRequests()
      .slice(recordedBefore)
      .filter((request) => request.method !== 'GET');
    expect(writes).toEqual([]);
  });

  it('plans nothing and calls no forge when no commit would reach the changelog', async () => {
    const source = sourceAt('1.2.3', { commits: [commit('test', 'e'), commit('ci', 'f')] });

    expect(await runRelease(source)).toBeNull();
    expect(api.listRecordedRequests()).toEqual([]);
  });
});
