import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ITargetsConfig } from '@stainlex/config';
import {
  createDiagnosticsModule,
  FailOnThreshold,
  type IDiagnostic,
  type ISuppressionRule,
  SuppressionKind,
} from '@stainlex/diagnostics';
import {
  ChangelogWriterService,
  type IBreakingChangeAcknowledgement,
  type IChangelogCommit,
  MaturityLadderService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
  VersionRulesService,
} from '@stainlex/release';
import { YamlSourceService } from '@stainlex/source-positions';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IBuildWithRunState } from '../interfaces/i-build-with-run-state.js';
import type { IReleaseBreakFinder } from '../interfaces/i-release-break-finder.js';
import type { IReleaseBreakScope } from '../interfaces/i-release-break-scope.js';
import { ReleaseStatusService } from './release-status.service.js';

const releaseConfig = JSON.stringify({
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
  ],
  'release-type': 'node',
  'extra-files': [],
});

const fixCommit: IChangelogCommit = {
  type: 'fix',
  scope: null,
  isBreaking: false,
  description: 'stop retrying a 4xx',
  footers: [],
  sha: 'a'.repeat(40),
};

const request: IBuildRequest = {
  startDirectory: '.',
  configOverride: null,
  specOverrides: [],
  isVerbose: false,
  allowRemoteRefs: false,
  failOn: FailOnThreshold.never,
  isTestStepSkipped: true,
  isIntegrating: false,
  isPushing: false,
  isResuming: false,
};

/** An ignore rule the lint pass ends with: it must reach the finder. */
const ignoredBreak: ISuppressionRule = {
  code: 'Breaking/SurfaceChanged',
  kind: SuppressionKind.location,
  value: 'typescript:Client.old',
  target: null,
  reason: 'accepted',
  ruleLocation: null,
};

/** What a status run is given: the config's targets, the `origin` URL and the finder's answer. */
interface IScenario {
  readonly targets: ITargetsConfig;
  readonly originUrl: string | null;
  readonly breaks: readonly IBreakingChangeAcknowledgement[] | null;
  /** The commits since the tag; one `fix` when absent. */
  readonly commits?: readonly IChangelogCommit[];
}

describe('ReleaseStatusService: detected breaks (577-B)', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-release-status-'));
  const scopes: IReleaseBreakScope[] = [];
  let repositoryPath = '';
  let counter = 0;

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    scopes.length = 0;
    counter += 1;
    repositoryPath = join(root, `repository-${String(counter)}`);
    mkdirSync(repositoryPath);
    writeFileSync(join(repositoryPath, 'release-please-config.json'), releaseConfig);
    writeFileSync(join(repositoryPath, '.release-please-manifest.json'), '{ ".": "1.2.3" }');
  });

  /** Runs `release status` over fakes of the lint pass, git and the break finder. */
  async function runStatus(scenario: IScenario): Promise<IReleaseStatusRun> {
    const diagnosticsModule = createDiagnosticsModule();
    const lintRun: IBuildWithRunState = {
      outcome: {
        diagnostics: [],
        isFailing: false,
        writtenTargets: [],
        failedTargets: [],
        error: null,
      },
      model: null,
      suppressionRules: [ignoredBreak],
      pathScope: { rootDirectory: repositoryPath, knownPaths: [] },
      targets: scenario.targets,
      githubOrg: undefined,
    };
    const releaseBreakFinder: IReleaseBreakFinder = {
      findBreaks: (scope) => {
        scopes.push(scope);
        return Promise.resolve(scenario.breaks);
      },
    };
    const json = new ReleaseJsonService();
    const service = new ReleaseStatusService({
      buildService: {
        lintWithRunState: (): Promise<IBuildWithRunState> => Promise.resolve(lintRun),
      },
      diagnosticsModule,
      gitRepositoryService: {
        resolveTopLevel: (): Promise<string> => Promise.resolve(repositoryPath),
        readRemoteUrl: (): Promise<string | null> => Promise.resolve(scenario.originUrl),
      },
      releaseBreakFinder,
      conventionalCommitService: {
        listCommitsSince: (): Promise<IChangelogCommit[]> =>
          Promise.resolve([...(scenario.commits ?? [fixCommit])]),
      },
      versionRulesService: new VersionRulesService(),
      changelogWriterService: new ChangelogWriterService({ now: (): Date => new Date(0) }),
      releaseConfigService: new ReleaseConfigService(json, new YamlSourceService()),
      releaseManifestService: new ReleaseManifestService(json),
      maturityLadderService: new MaturityLadderService(),
    });
    const outcome = await service.releaseStatus(request);
    return { outcome, notRun: outcome.diagnostics.filter(isDetectionNotRun) };
  }

  const matching: ITargetsConfig = { typescript: { production_repo: 'acme/sdk#main' } };
  const sdkOrigin = 'git@github.com:acme/sdk.git';

  it('asks the finder for the tag against HEAD, for the target the origin names, with the ignore rules', async () => {
    await runStatus({ targets: matching, originUrl: sdkOrigin, breaks: [] });

    expect(scopes).toEqual([
      {
        repositoryPath,
        baseRevision: 'v1.2.3',
        headRevision: 'HEAD',
        targetName: 'typescript',
        suppressionRules: [ignoredBreak],
      },
    ]);
  });

  it('bumps to a major version for a detected break that no commit message marks, as the release PR does', async () => {
    const withBreak = await runStatus({
      targets: matching,
      originUrl: sdkOrigin,
      breaks: [{ symbol: 'typescript:Client.old', reason: null }],
    });
    const without = await runStatus({ targets: matching, originUrl: sdkOrigin, breaks: [] });

    expect(withBreak.outcome.nextVersion).toBe('2.0.0');
    expect(without.outcome.nextVersion).toBe('1.2.4');
    expect(withBreak.outcome.changelogPreview).not.toContain('BREAKING');
    expect(withBreak.notRun).toEqual([]);
  });

  it('raises Breaking/DetectionNotRun for a target with no surface reader, and does not bump', async () => {
    const run = await runStatus({ targets: matching, originUrl: sdkOrigin, breaks: null });

    expect(run.outcome.nextVersion).toBe('1.2.4');
    expect(run.notRun).toHaveLength(1);
    expect(run.notRun[0]).toMatchObject({ severity: 'warning', target: 'typescript' });
    expect(run.notRun[0]?.message).toContain('it has no surface reader');
  });

  it.each([
    [
      'no target names the repository',
      { go: { production_repo: 'acme/other' } },
      sdkOrigin,
      'none',
    ],
    [
      'two targets name it',
      { go: { production_repo: 'acme/sdk' }, typescript: { production_repo: 'acme/sdk' } },
      sdkOrigin,
      'go, typescript',
    ],
  ])(
    'raises Breaking/DetectionNotRun, without asking the finder, when %s',
    async (_name, targets, originUrl, text) => {
      const run = await runStatus({ targets, originUrl, breaks: [] });

      expect(scopes).toEqual([]);
      expect(run.notRun).toHaveLength(1);
      expect(run.notRun[0]).toMatchObject({ severity: 'warning', target: null });
      expect(run.notRun[0]?.message).toContain(text);
      expect(run.notRun[0]?.fix).toContain('production_repo on exactly one target');
    },
  );

  it('does not run detection when there are no commits since the tag', async () => {
    const run = await runStatus({
      targets: matching,
      originUrl: sdkOrigin,
      breaks: null,
      commits: [],
    });

    expect(scopes).toEqual([]);
    expect(run.notRun).toEqual([]);
    expect(run.outcome.nextVersion).toBeNull();
  });

  it('raises Breaking/DetectionNotRun when origin has no usable address and nothing is to release', async () => {
    const run = await runStatus({
      targets: matching,
      originUrl: null,
      breaks: [],
      commits: [{ ...fixCommit, type: 'test' }],
    });

    expect(scopes).toEqual([]);
    expect(run.outcome.nextVersion).toBeNull();
    expect(run.notRun[0]?.message).toContain('no usable address');
  });

  it.each([
    'ftp://bot:s3cret@h/acme/sdk',
    'https://bot:s3cret@github.com',
    'https://s3cret@github.com',
    'bot:s3cret@github.com/acme',
  ])('names the unusable origin %s without its credentials', async (originUrl) => {
    const failing = runStatus({ targets: matching, originUrl, breaks: [] });
    const error: unknown = await failing.catch((reason: unknown) => reason);

    expect(error).toMatchObject({ code: 'releaseRepositoryUrl' });
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('s3cret');
  });

  it('keeps the detection finding out of the maturity position, which reads the lint pass and the release config', async () => {
    const run = await runStatus({ targets: {}, originUrl: sdkOrigin, breaks: [] });

    expect(run.notRun).toHaveLength(1);
    expect(run.outcome.maturity).toMatchObject({ warningCount: 0, rung: '1.0.0' });
  });
});

/** What one status run returned, with its `Breaking/DetectionNotRun` findings. */
interface IReleaseStatusRun {
  readonly outcome: Awaited<ReturnType<ReleaseStatusService['releaseStatus']>>;
  readonly notRun: readonly IDiagnostic[];
}

/** Tells whether a finding is `Breaking/DetectionNotRun`. */
function isDetectionNotRun(diagnostic: IDiagnostic): boolean {
  return diagnostic.code === 'Breaking/DetectionNotRun';
}
