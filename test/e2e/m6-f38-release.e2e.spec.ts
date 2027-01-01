import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  type ISuppressionRule,
} from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { observedChangelogSections } from '../../packages/release/src/constants/changelog.constant.js';
import { missingBreakReason } from '../../packages/release/src/constants/release-pull-request.constant.js';
import type { IBreakingChangeAcknowledgement } from '../../packages/release/src/interfaces/i-breaking-change-acknowledgement.js';
import {
  readPinnedChangelog,
  replayRelease,
  splitReleaseSections,
} from '../../packages/release/src/services/changelog-oracle.spec-support.js';
import { CommitMessageService } from '../../packages/release/src/services/commit-message.service.js';
import { GithubFakeClient, repoPath } from '../support/github-fake-client.mjs';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { renameModel } from '../support/spec-edits.mjs';
import { listFiles, resolveSuiteScratchRoot, testTimeoutMs } from './e2e-support.js';
import type { IF38ReleaseServices } from './interfaces/i-f38-release-services.js';
import type { IF38SdkHistory } from './interfaces/i-f38-sdk-history.js';
import type { IF38SdkPair } from './interfaces/i-f38-sdk-pair.js';
import { f38Languages, typescriptLanguage } from './m6-f38-languages.js';
import {
  acknowledgedReasonFor,
  buildAcmeSdk,
  readSuppressionRules,
  renameAcknowledged,
  renameBreakSymbols,
  runAcknowledgedDiff,
  toAcknowledgements,
} from './m6-f38-release-breaks-support.js';
import {
  commitOnNext,
  createReleaseServices,
  createSdkHistory,
  git,
  keepReleasePullRequest,
  mergeReleaseBranch,
  publishMergedRelease,
  readPlannedFile,
  readReleaseConfig,
  readReleaseSource,
  readSdkVersions,
  toConventionalMessage,
} from './m6-f38-release-support.js';

/**
 * F38 acceptance 1-5, on a TypeScript, a Python and a Go history, and F41 acceptance 3 and 5, end to
 * end (M6b task 578). Every history is a real git repository with a bare remote, and holds the SDK the
 * CLI builds from the acme fixture in its language; the forge is the scripted GitHub API only (task
 * 567), so nothing reaches the network. The services are wired as the action's release mode wires them (task
 * 591, not merged here), which is not run: the suite drives `ReleasePullRequestService`,
 * `ReleasePublicationService` and `ReleaseBreakDetectionService` directly.
 *
 * - F38-4 checks the changelog against the pinned oracle: `knock-go` 1.1.0's section of the pinned
 *   `CHANGELOG.md`, replayed into real commits (task 573's replay), must come back byte for byte once
 *   each pinned hash is swapped for the hash git gave its commit.
 * - Every history has the release config a new SDK gets, the guide's, whose `extra-files` is empty.
 * - F38-1 to F38-3 also read the version the release branch holds in each of the language's own files.
 * - F38-5 and F41-3/5 build the acme fixture with the CLI, plain and with `Account` renamed to
 *   `Customer`, and commit the two SDKs as the release tag and `next`. The breaks come
 *   from the surface diff between them (controller note of 2026-11-16).
 * - F38-2 merges the release branch with git; the scripted API does not merge, so the merged request
 *   is the open one marked merged.
 *
 * UNCONFIRMED, and so not asserted: that GitHub behaves as the scripted API does, and that Stainless
 * bumped for a break its commit message did not mark (F38 note of 2026-11-21).
 */
const scratchRoot = resolveSuiteScratchRoot('m6-f38-release');
const clockAt = (date: string): IClock => ({ now: () => new Date(`${date}T10:00:00Z`) });
const today = '2026-11-21';

describe('F38 and F41 release acceptance, end to end (M6b task 578)', () => {
  const fake = new GithubFakeClient();
  let api: IScriptedGithubApi;
  let services: IF38ReleaseServices;
  let collector: DiagnosticCollector;

  beforeAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  beforeEach(async () => {
    api = await startScriptedGithubApi();
    fake.api = api;
    services = createReleaseServices(api, clockAt(today));
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterEach(async () => {
    await fake.stop();
  });

  /** Builds a language's SDK, plain and with `Account` renamed to `Customer` by `editConfig`. */
  async function buildSdkPair(
    suite: string,
    target: string,
    editConfig: (text: string) => string,
  ): Promise<IF38SdkPair> {
    const headWorkspace = join(scratchRoot, suite, 'build-head');
    return {
      base: await buildAcmeSdk(join(scratchRoot, suite, 'build-base'), target, (text) => text),
      head: await buildAcmeSdk(headWorkspace, target, editConfig),
      headWorkspace,
    };
  }

  /** Detects the breaks between a history's release tag and `next` with the given ignore rules. */
  const detectBreaks = (
    history: IF38SdkHistory,
    suppressionRules: readonly ISuppressionRule[],
  ): Promise<IBreakingChangeAcknowledgement[]> =>
    services.breaks.detectBreaks({
      repositoryPath: history.clonePath,
      baseRevision: `v${history.version}`,
      headRevision: 'next',
      reader: history.language.reader,
      suppressionRules,
    });

  describe.each(f38Languages)('on a $target history', (language) => {
    let sdk: IF38SdkPair;
    const suiteRoot = join(scratchRoot, language.target);

    /** What every version file of the language holds once `version` is planned. */
    const versionsAt = (version: string): Record<string, string> =>
      Object.fromEntries(Object.keys(language.versionFiles).map((path) => [path, version]));

    beforeAll(async () => {
      sdk = await buildSdkPair(language.target, language.target, renameModel);
    }, testTimeoutMs * 2);

    it('the version files of the SDK are all that hold its version, so a release can miss none', () => {
      const holders = listFiles(sdk.base).filter((path) =>
        /["']0\.1\.0-alpha\.1["']/u.test(readFileSync(join(sdk.base, path), 'utf8')),
      );

      expect(holders).toEqual(Object.keys(language.versionFiles).sort());
    });

    /**
     * Releases `messages` committed on `next` of an SDK at `version`, checks that the language's own
     * files hold the released version on the PR's head branch, and returns the PR titles.
     */
    async function releaseTitles(
      name: string,
      version: string,
      messages: readonly string[],
    ): Promise<string[]> {
      const history = createSdkHistory(join(suiteRoot, name), version, language, sdk.base);
      messages.forEach((message) => commitOnNext(history, message, null));
      const plan = await keepReleasePullRequest(history, services, collector);
      expect(readSdkVersions(history, plan?.draft.head ?? '')).toEqual(
        versionsAt(plan?.version ?? ''),
      );
      return api.listPulls('o', 'r').map(({ title }) => title);
    }

    it(
      'f38-acceptance-1: feat and fix at 0.4.2 give release: 0.5.0',
      async () => {
        expect(
          await releaseTitles('f38-1-feat-fix', '0.4.2', [
            'feat: add a thing',
            'fix: repair a thing',
          ]),
        ).toEqual(['release: 0.5.0']);
      },
      testTimeoutMs,
    );

    it(
      'f38-acceptance-1: a ! commit at 1.4.2 gives release: 2.0.0',
      async () => {
        expect(await releaseTitles('f38-1-bang-stable', '1.4.2', ['feat!: drop a thing'])).toEqual([
          'release: 2.0.0',
        ]);
      },
      testTimeoutMs,
    );

    it(
      'f38-acceptance-1: a ! commit at 0.4.2 gives release: 0.5.0',
      async () => {
        expect(await releaseTitles('f38-1-bang-pre', '0.4.2', ['feat!: drop a thing'])).toEqual([
          'release: 0.5.0',
        ]);
      },
      testTimeoutMs,
    );

    it(
      'f38-acceptance-2: renaming the PR to release: 0.5.0-beta.1 and merging tags v0.5.0-beta.1',
      async () => {
        const history = createSdkHistory(join(suiteRoot, 'f38-2'), '0.4.2', language, sdk.base);
        commitOnNext(history, 'feat: add a thing', null);
        await keepReleasePullRequest(history, services, collector);

        await fake.send('PATCH', `${repoPath}/pulls/1`, { title: 'release: 0.5.0-beta.1' });
        const plan = await keepReleasePullRequest(history, services, collector);
        const merged = mergeReleaseBranch(history, plan?.draft.head ?? '');
        const outcome =
          plan === null ? null : await publishMergedRelease(history, services, plan, merged);

        expect(plan?.version).toBe('0.5.0-beta.1');
        expect(collector.list().map(({ code }) => code)).toEqual([
          'Release/TitleVersionBelowComputed',
        ]);
        expect(merged.changelog).toContain('## 0.5.0-beta.1 (2026-11-21)');
        expect(outcome).toMatchObject({
          tag: 'v0.5.0-beta.1',
          isTagPushed: true,
          isReleaseCreated: true,
        });
        expect(git(history.remotePath, ['rev-parse', 'v0.5.0-beta.1^{commit}'])).toBe(
          merged.commit,
        );
        expect(readSdkVersions(history, merged.commit)).toEqual(versionsAt('0.5.0-beta.1'));
        expect(api.listReleases('o', 'r').map(({ tag_name: tag }) => tag)).toEqual([
          'v0.5.0-beta.1',
        ]);
      },
      testTimeoutMs,
    );

    it(
      'f38-acceptance-3: an adopted repo at 3.2.1 continues at 3.2.2 or 3.3.0, never 0.1.0-alpha.1',
      async () => {
        const fixTitles = await releaseTitles('f38-3-fix', '3.2.1', ['fix: repair a thing']);
        const featHistory = createSdkHistory(
          join(suiteRoot, 'f38-3-feat'),
          '3.2.1',
          language,
          sdk.base,
        );
        commitOnNext(featHistory, 'feat: add a thing', null);
        const featPlan = await services.pullRequests.planPullRequest(
          await readReleaseSource(featHistory, services),
          collector,
        );

        expect(fixTitles).toEqual(['release: 3.2.2']);
        expect(featPlan?.version).toBe('3.3.0');
        expect(readPlannedFile(featPlan, '.release-please-manifest.json')).toBe(
          '{\n  ".": "3.3.0"\n}\n',
        );
      },
      testTimeoutMs,
    );

    it(
      'f38-acceptance-4: the changelog lists features and fixes, omits test and ci, and matches the pinned oracle',
      async () => {
        const expected =
          splitReleaseSections(readPinnedChangelog('knock-go-1.5.0')).find((section) =>
            section.startsWith('## 1.1.0 ('),
          ) ?? '';
        const replayed = replayRelease(expected, {
          fixture: 'knock-go-1.5.0',
          sections: observedChangelogSections,
        });
        services = createReleaseServices(api, clockAt(replayed.date));
        const history = createSdkHistory(
          join(suiteRoot, 'f38-4'),
          replayed.release.previousVersion ?? '',
          language,
          sdk.base,
        );
        const hashes = replayed.release.commits.map((commit) =>
          commitOnNext(history, toConventionalMessage(commit), null),
        );
        commitOnNext(history, 'test: cover the reader cleanup', null);
        commitOnNext(history, 'ci: run the suite on next', null);

        const plan = await keepReleasePullRequest(history, services, collector, {
          repositoryUrl: replayed.release.repositoryUrl,
          config: { ...readReleaseConfig(history), changelogSections: observedChangelogSections },
        });

        const rehashed = replayed.release.commits.reduce(
          (text, { sha }, index) =>
            text
              .replaceAll(sha, hashes[index] ?? '')
              .replaceAll(`[${sha.slice(0, 7)}]`, `[${hashes[index]?.slice(0, 7) ?? ''}]`),
          replayed.expected,
        );
        const changelog = readPlannedFile(plan, 'CHANGELOG.md');
        expect(plan?.version).toBe('1.1.0');
        expect(changelog.startsWith(`# Changelog\n\n${rehashed}\n\n## 1.0.0 (`)).toBe(true);
        expect(rehashed).toContain('### Features');
        expect(rehashed).toContain('### Bug Fixes');
        expect(changelog).not.toMatch(/cover the reader cleanup|run the suite on next/u);
        expect(api.listPulls('o', 'r')[0]?.body).toContain(rehashed);
      },
      testTimeoutMs,
    );

    it(
      'f38-acceptance-5: a break F41 reports on a fix commit bumps major from 1.0.0',
      async () => {
        const history = createSdkHistory(join(suiteRoot, 'f38-5'), '1.0.0', language, sdk.base);
        commitOnNext(history, 'fix(api): api update', sdk.head);
        const breaks = await detectBreaks(history, []);

        const withBreaks = await services.pullRequests.planPullRequest(
          await readReleaseSource(history, services, { breaks }),
          collector,
        );
        const withoutBreaks = await services.pullRequests.planPullRequest(
          await readReleaseSource(history, services),
          collector,
        );

        expect(breaks.map(({ symbol }) => symbol)).toContain(language.renameBreak);
        expect(withBreaks?.version).toBe('2.0.0');
        expect(withoutBreaks?.version).toBe('1.0.1');
      },
      testTimeoutMs,
    );
  });

  describe('F41 on TypeScript, with Account renamed to Customer and the breaks acknowledged', () => {
    let sdk: IF38SdkPair;

    beforeAll(async () => {
      sdk = await buildSdkPair('f41', typescriptLanguage.target, renameAcknowledged);
    }, testTimeoutMs * 2);

    /** An SDK released at `1.3.0` with the plain build, and the renamed build on `next`. */
    function historyWithRename(name: string, message: string): IF38SdkHistory {
      const history = createSdkHistory(
        join(scratchRoot, name),
        '1.3.0',
        typescriptLanguage,
        sdk.base,
      );
      commitOnNext(history, message, sdk.head);
      return history;
    }

    it(
      'f41-acceptance-3: a break at 1.3.0 gives a PR titled release: 2.0.0 that lists it',
      async () => {
        const history = historyWithRename('f41-3', 'fix(api): api update');
        const breaks = await detectBreaks(history, []);

        await keepReleasePullRequest(history, services, collector, { breaks });

        const [pull] = api.listPulls('o', 'r');
        expect(api.listPulls('o', 'r')).toHaveLength(1);
        expect(pull?.title).toBe('release: 2.0.0');
        expect(pull?.body).toContain('### Detected breaking changes');
        expect(pull?.body).toContain(`* \`typescript:Acme.Customer\`: ${missingBreakReason}`);
        for (const { symbol } of breaks) {
          expect(pull?.body).toContain(`\`${symbol}\``);
        }
      },
      testTimeoutMs,
    );

    it(
      'f41-acceptance-5: an acknowledged break passes the build and its reason reaches the footer, the PR body and CHANGELOG.md',
      async () => {
        const build = await runAcknowledgedDiff(join(scratchRoot, 'f41-5-diff'));
        const message = new CommitMessageService().writeMessage(
          build.report.modelDiff,
          toAcknowledgements(build.report),
        );
        const history = historyWithRename('f41-5', message);
        const breaks = await detectBreaks(history, readSuppressionRules(sdk.headWorkspace));

        const plan = await keepReleasePullRequest(history, services, collector, { breaks });

        const commitMessage = git(history.clonePath, ['log', '-1', '--format=%B', 'next']);
        const changelog = readPlannedFile(plan, 'CHANGELOG.md');
        const body = api.listPulls('o', 'r')[0]?.body;
        expect(build.exitCode).toBe(0);
        expect(build.report.diagnostics).toEqual([]);
        expect(breaks.length).toBeGreaterThan(0);
        expect(breaks.map(({ symbol }) => symbol).sort()).toEqual([...renameBreakSymbols].sort());
        expect(plan?.version).toBe('2.0.0');
        for (const { symbol, reason } of breaks) {
          expect(reason).toBe(acknowledgedReasonFor(symbol));
          expect(commitMessage).toContain(`BREAKING CHANGE: ${symbol}: ${reason}`);
          expect(body).toContain(`* \`${symbol}\`: ${reason}`);
          // One note per `BREAKING CHANGE` footer, as the pinned oracle keeps every note.
          expect(changelog).toContain(`* **api:** ${symbol}: ${reason}`);
        }
      },
      testTimeoutMs * 2,
    );
  });
});
