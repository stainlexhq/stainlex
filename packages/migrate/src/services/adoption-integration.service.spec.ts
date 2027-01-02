import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  ConflictResolutionService,
  ConflictReviewService,
  configHashTrailerKey,
  generatedCommitTrailerKey,
  generatorTrailerKey,
  GitBranchService,
  GithubGitHost,
  GitRepositoryService,
  type IReviewRequestHost,
  LocalGitHost,
  MergeChainService,
  mergeGrammarSources,
  specHashTrailerKey,
} from '@stainlex/repo';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
  IToolchain,
} from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../../../../test/support/scripted-github-api.mjs';
import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import { AdoptionLayoutVariant } from '../enums/adoption-layout-variant.enum.js';
import { AdoptionRungOutcome } from '../enums/adoption-rung-outcome.enum.js';
import { DriftClass } from '../enums/drift-class.enum.js';
import type { IAdoptionIntegrationRequest } from '../interfaces/i-adoption-integration-request.js';
import type { IAdoptionLayout } from '../interfaces/i-adoption-layout.js';
import { AdoptionConflictBranchesException } from '../exceptions/adoption-conflict-branches.exception.js';
import { AdoptionPublicDriftException } from '../exceptions/adoption-public-drift.exception.js';
import { AdoptionIntegrationService } from './adoption-integration.service.js';
import { AdoptionLayoutService } from './adoption-layout.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-integration-'));
const runner = new SpawnProcessRunner();
const gitRepositoryService = new GitRepositoryService(runner, gitExecutable);
const gitBranchService = new GitBranchService(runner, gitExecutable);

/** S and C, as the export holds them: their raw bytes are what the hash trailers record. */
const specBytes = 'openapi: 3.1.0\ninfo: { title: Acme, version: 1.0.0 }\npaths: {}\n';
const configBytes = 'organization:\n  name: acme\ntargets:\n  typescript: {}\n';

/** The customer's codegen bot, as `--bot-identity` names it. */
const botIdentity = { name: 'acme-codegen[bot]', email: 'codegen@acme.invalid' };

/** The layout every scenario shares: G0 on `generated`, N0 on `next`. */
const layout: IAdoptionLayout = {
  variant: AdoptionLayoutVariant.hashesPresent,
  generatedRef: 'refs/heads/generated',
  integratedRef: 'refs/heads/next',
  integratedBranch: 'next',
  stats: null,
  hasReleasePleaseConfig: false,
  hasReleasePleaseManifest: false,
  releaseBranches: [],
  workingBranches: [],
  scripts: [],
  workflows: [],
  hasStlcWorkspace: false,
  stlcCrossCheckLine: null,
};

/**
 * Stands in for Go: these scenarios hold no Go file, so resolving the toolchain or running a child
 * fails the spec.
 */
class UnreachableGo implements IToolchain, IProcessRunner {
  resolve(): string {
    throw new Error('no Go conflict reaches the Go merge here');
  }

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    throw new Error(`no Go conflict reaches the Go merge here, so ${request.command} never runs`);
  }
}

/**
 * Runs git with an empty environment and `core.autocrlf=false`, and returns stdout, trimmed.
 *
 * @param repositoryPath - where git runs.
 * @param gitArguments - the subcommand and its arguments.
 * @returns stdout, trimmed.
 */
function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(gitExecutable, ['-c', 'core.autocrlf=false', ...gitArguments], {
    cwd: repositoryPath,
    env: {},
    encoding: 'utf8',
  });
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/** Writes files under a directory, creating their directories. */
function writeFiles(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
}

/** Commits every file of the working tree as the Stainless-era author. */
function commitAll(repositoryPath: string, message: string): string {
  git(repositoryPath, 'add', '--all');
  git(
    repositoryPath,
    '-c',
    'user.name=codegen',
    '-c',
    'user.email=codegen@acme.invalid',
    'commit',
    '--quiet',
    '-m',
    message,
  );
  return git(repositoryPath, 'rev-parse', 'HEAD');
}

/** G0's files: one generated file and the README. */
const generatedFiles = {
  'README.md': '# Acme\n\nGenerated.\n',
  'src/client.ts': 'export const version = 1;\n',
};

/**
 * Makes the scratch clone the way `adopt` leaves it before step 5: G0 on `generated`, N0 on `next`
 * (G0 plus custom code), `HEAD` detached at G0, and T1 as the working tree.
 *
 * @param name - the clone's directory name.
 * @param customFiles - the files N0's custom commit writes.
 * @param regeneratedFiles - T1, every file of it.
 * @returns the clone's path.
 */
function createClone(
  name: string,
  customFiles: Readonly<Record<string, string>>,
  regeneratedFiles: Readonly<Record<string, string>>,
): string {
  const clonePath = join(scratchDirectory, name);
  mkdirSync(clonePath);
  git(clonePath, 'init', '--quiet', '--initial-branch=generated');
  writeFiles(clonePath, generatedFiles);
  commitAll(clonePath, 'chore: update generated SDK');
  git(clonePath, 'checkout', '--quiet', '-b', 'next');
  writeFiles(clonePath, customFiles);
  commitAll(clonePath, 'feat: custom code');
  git(clonePath, 'checkout', '--quiet', '--detach', 'generated');
  for (const path of Object.keys(generatedFiles)) {
    rmSync(join(clonePath, path));
  }
  writeFiles(clonePath, regeneratedFiles);
  return clonePath;
}

/**
 * Builds the request for a clone: S and C's MD5s, a two-rung trace and a cosmetic drift.
 *
 * @param clonePath - the clone.
 * @param collector - receives the findings.
 * @returns the request.
 */
function createRequest(
  clonePath: string,
  collector: DiagnosticCollector,
): IAdoptionIntegrationRequest {
  return {
    clonePath,
    layout,
    target: 'typescript',
    botIdentity,
    generatorVersion: '0.4.0',
    candidate: {
      origin: '--spec and --config',
      configPath: '/integration/not-on-disk/stainless.yml',
      specMd5: createHash('md5').update(specBytes).digest('hex'),
      configMd5: createHash('md5').update(configBytes).digest('hex'),
      specSha256: null,
      configBlobId: '',
      specBlobId: null,
      configuredEndpointCount: 0,
      transformedSpecMatch: null,
    },
    inputPinning: {
      rungs: [
        {
          rung: 1,
          outcome: AdoptionRungOutcome.candidate,
          detail: 'the candidate is --spec and --config',
        },
        { rung: 2, outcome: AdoptionRungOutcome.pinned, detail: 'both hashes match' },
      ],
      isPinned: true,
    },
    drift: {
      surfaceChanges: [],
      acceptedChanges: [],
      paths: [{ path: 'src/client.ts', driftClass: DriftClass.cosmetic }],
      parityDifferences: [],
      hasPublicDrift: false,
    },
    collector,
  };
}

/**
 * Builds the service over the real git services and the given review host.
 *
 * @param host - where the conflict review request is opened.
 * @returns the service.
 */
function createService(host: IReviewRequestHost): AdoptionIntegrationService {
  return new AdoptionIntegrationService({
    gitRepositoryService,
    gitBranchService,
    mergeChainService: new MergeChainService(gitRepositoryService),
    conflictResolutionService: new ConflictResolutionService(
      mergeGrammarSources,
      new UnreachableGo(),
      new UnreachableGo(),
    ),
    conflictReviewService: new ConflictReviewService(gitRepositoryService, gitBranchService, host),
  });
}

/**
 * Asserts a refused run wrote nothing: both branches where the layout read them, no conflict
 * branch, and no commit beyond them.
 *
 * @param clonePath - the clone.
 * @param g0 - where `generated` must still be.
 * @param n0 - where `next` must still be.
 */
function expectNothingWritten(clonePath: string, g0: string, n0: string): void {
  expect(git(clonePath, 'rev-parse', 'generated')).toBe(g0);
  expect(git(clonePath, 'rev-parse', 'next')).toBe(n0);
  expect(git(clonePath, 'for-each-ref', '--format=%(refname)', 'refs/heads/')).toBe(
    'refs/heads/generated\nrefs/heads/next',
  );
}

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

describe('AdoptionIntegrationService', () => {
  const regenerated = {
    ...generatedFiles,
    'src/client.ts': 'export const version = 1; // stainlex\n',
  };

  it('makes G1 a child of G0', async () => {
    const clonePath = createClone(
      'child',
      { 'src/custom.ts': 'export const custom = 1;\n' },
      regenerated,
    );
    const g0 = git(clonePath, 'rev-parse', 'generated');
    const n0 = git(clonePath, 'rev-parse', 'next');
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const integration = await createService(new LocalGitHost(() => undefined)).integrate(
      createRequest(clonePath, collector),
    );

    const g1 = integration.adoptedGenerated;
    expect(integration.baseGenerated).toBe(g0);
    expect(git(clonePath, 'rev-parse', 'generated')).toBe(g1);
    expect(git(clonePath, 'rev-list', '--parents', '-n', '1', g1)).toBe(`${g1} ${g0}`);
    expect(git(clonePath, 'diff', '--name-only', g0, g1)).toBe('src/client.ts');
    expect(git(clonePath, 'show', `${g1}:src/client.ts`)).toBe(regenerated['src/client.ts'].trim());
    expect(git(clonePath, 'log', '-1', '--format=%an <%ae>', g1)).toBe(
      'acme-codegen[bot] <codegen@acme.invalid>',
    );
    // The committer is stainlex's fixed identity, a stainlex choice (UNCONFIRMED).
    expect(git(clonePath, 'log', '-1', '--format=%cn <%ce>', g1)).toBe(
      'stainlex <stainlex@stainlex.invalid>',
    );
    expect(git(clonePath, 'log', '-1', '--format=%s', g1)).toBe(
      'chore(internal): adopt stainlex generator',
    );
    const n1 = integration.adoptedIntegrated ?? '';
    expect(git(clonePath, 'rev-parse', 'next')).toBe(n1);
    expect(git(clonePath, 'rev-parse', `${n1}^`)).toBe(n0);
    expect(git(clonePath, 'diff', '--name-only', n0, n1)).toBe('src/client.ts');
    expect(git(clonePath, 'log', '-1', '--format=%an', n1)).toBe('acme-codegen[bot]');
    expect(integration.conflict).toBeNull();
  });

  it('writes the three trailers with the MD5s of S and C', async () => {
    const clonePath = createClone(
      'trailers',
      { 'src/custom.ts': 'export const custom = 1;\n' },
      regenerated,
    );
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const integration = await createService(new LocalGitHost(() => undefined)).integrate(
      createRequest(clonePath, collector),
    );

    const g1 = integration.adoptedGenerated;
    // The candidate's MD5s are measured by the pipeline (task 620); this proves G1 records them
    // unchanged, recomputed here from S's and C's bytes.
    const specMd5 = createHash('md5').update(Buffer.from(specBytes)).digest('hex');
    const configMd5 = createHash('md5').update(Buffer.from(configBytes)).digest('hex');
    const hashTrailers = [
      { key: generatorTrailerKey, value: '0.4.0' },
      { key: specHashTrailerKey, value: specMd5 },
      { key: configHashTrailerKey, value: configMd5 },
    ];
    expect(await gitRepositoryService.history.readTrailers(clonePath, g1)).toEqual(hashTrailers);
    expect(
      await gitRepositoryService.history.readTrailers(
        clonePath,
        integration.adoptedIntegrated ?? '',
      ),
    ).toEqual([...hashTrailers, { key: generatedCommitTrailerKey, value: g1 }]);
    expect(git(clonePath, 'log', '-1', '--format=%B', g1)).toBe(
      [
        'chore(internal): adopt stainlex generator',
        '',
        'Stainlex version: 0.4.0',
        '',
        'Input pinning:',
        '- Rung 1 (candidate): the candidate is --spec and --config',
        '- Rung 2 (pinned): both hashes match',
        '',
        'Drift: 1 changed paths (1 cosmetic, 0 internal, 0 scaffolding, 0 public surface); ' +
          '0 accepted surface changes; 0 parity differences.',
        '',
        `${generatorTrailerKey}: 0.4.0`,
        `${specHashTrailerKey}: ${specMd5}`,
        `${configHashTrailerKey}: ${configMd5}`,
      ].join('\n'),
    );
  });

  it('creates local branches when the clone holds only remote-tracking copies, leaving those alone', async () => {
    const clonePath = createClone(
      'remote-only',
      { 'src/custom.ts': 'export const custom = 1;\n' },
      regenerated,
    );
    const g0 = git(clonePath, 'rev-parse', 'generated');
    const n0 = git(clonePath, 'rev-parse', 'next');
    git(clonePath, 'update-ref', 'refs/remotes/origin/generated', g0);
    git(clonePath, 'update-ref', 'refs/remotes/origin/next', n0);
    git(clonePath, 'branch', '--quiet', '-D', 'generated', 'next');
    const request = {
      ...createRequest(clonePath, new DiagnosticCollector(diagnosticCatalogue)),
      layout: {
        ...layout,
        generatedRef: 'refs/remotes/origin/generated',
        integratedRef: 'refs/remotes/origin/next',
      },
    };

    const integration = await createService(new LocalGitHost(() => undefined)).integrate(request);

    expect(git(clonePath, 'rev-parse', 'refs/heads/generated')).toBe(integration.adoptedGenerated);
    expect(git(clonePath, 'rev-parse', `${integration.adoptedGenerated}^`)).toBe(g0);
    expect(git(clonePath, 'rev-parse', 'refs/heads/next')).toBe(integration.adoptedIntegrated);
    expect(git(clonePath, 'rev-parse', 'refs/heads/next^')).toBe(n0);
    expect(git(clonePath, 'rev-parse', 'refs/remotes/origin/generated')).toBe(g0);
    expect(git(clonePath, 'rev-parse', 'refs/remotes/origin/next')).toBe(n0);
  });

  it('still commits G1 and carries its trailer onto next when T1 equals G0', async () => {
    const clonePath = createClone(
      'no-drift',
      { 'src/custom.ts': 'export const custom = 1;\n' },
      generatedFiles,
    );
    const g0 = git(clonePath, 'rev-parse', 'generated');
    const n0 = git(clonePath, 'rev-parse', 'next');

    const integration = await createService(new LocalGitHost(() => undefined)).integrate(
      createRequest(clonePath, new DiagnosticCollector(diagnosticCatalogue)),
    );

    const g1 = integration.adoptedGenerated;
    expect(git(clonePath, 'rev-parse', `${g1}^{tree}`)).toBe(
      git(clonePath, 'rev-parse', `${g0}^{tree}`),
    );
    expect(integration.conflict).toBeNull();
    const n1 = integration.adoptedIntegrated ?? '';
    expect(git(clonePath, 'rev-parse', 'next')).toBe(n1);
    expect(git(clonePath, 'rev-parse', `${n1}^{tree}`)).toBe(
      git(clonePath, 'rev-parse', `${n0}^{tree}`),
    );
    const trailers = await gitRepositoryService.history.readTrailers(clonePath, n1);
    expect(trailers.at(-1)).toEqual({ key: generatedCommitTrailerKey, value: g1 });
  });

  it('refuses public drift before G1, committing nothing', async () => {
    const clonePath = createClone(
      'public-drift',
      { 'src/custom.ts': 'export const custom = 1;\n' },
      regenerated,
    );
    const g0 = git(clonePath, 'rev-parse', 'generated');
    const n0 = git(clonePath, 'rev-parse', 'next');
    const request = createRequest(clonePath, new DiagnosticCollector(diagnosticCatalogue));
    const publicRequest = { ...request, drift: { ...request.drift, hasPublicDrift: true } };

    await expect(
      createService(new LocalGitHost(() => undefined)).integrate(publicRequest),
    ).rejects.toThrow(AdoptionPublicDriftException);

    expectNothingWritten(clonePath, g0, n0);
  });

  it.each([
    ['a local branch', 'refs/heads/integrated--merge-conflict'],
    ['a remote-tracking copy only', 'refs/remotes/origin/generated--merge-conflict'],
  ])(
    "refuses Stainless's merge-conflict branches left as %s, committing nothing",
    async (_case, ref) => {
      const clonePath = createClone(
        `leftover-${ref.split('/')[1] ?? ''}`,
        { 'src/custom.ts': 'export const custom = 1;\n' },
        regenerated,
      );
      const g0 = git(clonePath, 'rev-parse', 'generated');
      const n0 = git(clonePath, 'rev-parse', 'next');
      git(clonePath, 'update-ref', ref, n0);
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const run = await new AdoptionLayoutService({ gitRepositoryService }).detect({
        repositoryPath: clonePath,
        collector,
      });
      const detected = run.layout ?? layout;
      const request = { ...createRequest(clonePath, collector), layout: detected };

      await expect(
        createService(new LocalGitHost(() => undefined)).integrate(request),
      ).rejects.toThrow(AdoptionConflictBranchesException);

      expect(git(clonePath, 'rev-parse', ref)).toBe(n0);
      expect(git(clonePath, 'rev-parse', 'generated')).toBe(g0);
      expect(git(clonePath, 'rev-parse', 'next')).toBe(n0);
    },
  );

  it('refuses to move a local generated that is not at the G0 the layout read', async () => {
    const clonePath = createClone(
      'moved-generated',
      { 'src/custom.ts': 'export const custom = 1;\n' },
      regenerated,
    );
    const g0 = git(clonePath, 'rev-parse', 'generated');
    const n0 = git(clonePath, 'rev-parse', 'next');
    git(clonePath, 'update-ref', 'refs/remotes/origin/generated', g0);
    git(clonePath, 'update-ref', 'refs/heads/generated', n0, g0);
    const request = {
      ...createRequest(clonePath, new DiagnosticCollector(diagnosticCatalogue)),
      layout: { ...layout, generatedRef: 'refs/remotes/origin/generated' },
    };

    await expect(
      createService(new LocalGitHost(() => undefined)).integrate(request),
    ).rejects.toThrow();

    expect(git(clonePath, 'rev-parse', 'refs/heads/generated')).toBe(n0);
    expect(git(clonePath, 'rev-parse', 'next')).toBe(n0);
  });

  describe('on a conflict', () => {
    let api: IScriptedGithubApi;

    beforeEach(async () => {
      api = await startScriptedGithubApi();
    });

    afterEach(async () => {
      await api.stop();
    });

    it('opens exactly one conflict PR on the scripted API', async () => {
      const clonePath = createClone(
        'conflict',
        { 'README.md': '# Acme\n\nCustomised.\n' },
        { ...regenerated, 'README.md': '# Acme\n\nRegenerated.\n' },
      );
      const g0 = git(clonePath, 'rev-parse', 'generated');
      const n0 = git(clonePath, 'rev-parse', 'next');
      const host = new GithubGitHost({
        owner: 'acme',
        repository: 'acme-node',
        tokenInput: 'input-token',
        environmentToken: undefined,
        apiBaseUrl: api.origin,
        uploadBaseUrl: api.origin,
      });
      const service = createService(host);
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const request = createRequest(clonePath, collector);

      const integration = await service.integrate(request);
      const acceptedChanges = [
        {
          kind: AcceptedDriftKind.errorRequestId,
          path: 'APIError#requestID',
          description: 'APIError#requestID was added',
        },
      ];
      await service.requestConflictReview(request, integration, acceptedChanges);
      await service.requestConflictReview(request, integration, acceptedChanges);

      expect(integration.adoptedIntegrated).toBeNull();
      expect(integration.conflict).toEqual({
        previousGenerated: g0,
        conflictingCommit: integration.adoptedGenerated,
        isMergeVetFailure: false,
        conflictingPaths: ['README.md'],
      });
      expect(git(clonePath, 'rev-parse', 'next')).toBe(n0);
      const pulls = api.listPulls('acme', 'acme-node');
      expect(pulls.map(({ head, base }) => [head.ref, base.ref])).toEqual([
        ['generated--merge-conflict', 'integrated--merge-conflict'],
      ]);
      const opened = api
        .listRecordedRequests()
        .find(({ method, path }) => method === 'POST' && path.endsWith('/pulls'));
      expect(opened?.bodyText).toContain('## Accepted differences');
      expect(opened?.bodyText).toContain('APIError#requestID was added');
      expect(git(clonePath, 'rev-parse', 'generated--merge-conflict')).toBe(
        integration.adoptedGenerated,
      );
      expect(git(clonePath, 'rev-parse', 'integrated--merge-conflict^1')).toBe(n0);
      expect(git(clonePath, 'rev-parse', 'integrated--merge-conflict^2')).toBe(g0);
    });
  });
});
