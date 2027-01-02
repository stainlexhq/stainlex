import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  FailOnPolicyService,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import {
  ExtraFilesUpdaterService,
  ImplicitVersionFilesService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
} from '@stainlex/release';
import {
  ForgeRequestFailedException,
  GitBranchService,
  GithubGitHost,
  GitRepositoryService,
  PushRejectedException,
} from '@stainlex/repo';
import { YamlSourceService } from '@stainlex/source-positions';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  findPushArguments,
  listForcedPushArguments,
} from '../../../../test/support/forced-push-arguments.mjs';
import type { IScriptedGithubApi } from '../../../../test/support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../../../../test/support/scripted-github-api.mjs';
import { AdoptionPushBranchMovedException } from '../exceptions/adoption-push-branch-moved.exception.js';
import { AdoptionPushRefusedException } from '../exceptions/adoption-push-refused.exception.js';
import { AdoptionPushRemoteMissingException } from '../exceptions/adoption-push-remote-missing.exception.js';
import { AdoptionPushTargetMismatchException } from '../exceptions/adoption-push-target-mismatch.exception.js';
import type { IAdoptionIntegration } from '../interfaces/i-adoption-integration.js';
import type { IAdoptionPushRequest } from '../interfaces/i-adoption-push-request.js';
import type { IAdoptionWorkspace } from '../interfaces/i-adoption-workspace.js';
import { AdoptionPushService } from './adoption-push.service.js';
import { AdoptionReleasePathService } from './adoption-release-path.service.js';
import { AdoptionWorkspaceService } from './adoption-workspace.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-push-'));

/** Runs git as the spawn runner does, and records every argument list. */
class RecordingRunner extends SpawnProcessRunner {
  readonly calls: Array<readonly string[]> = [];

  override run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.calls.push(request.args);
    return super.run(request);
  }
}

/** One scenario: the SDK's bare remote, the user's clone of it, and step 5 done in a scratch clone. */
interface IIntegratedAdoption {
  /**
   * The bare remote, refusing non-fast-forward updates. That setting is only a second guard: with
   * no `--force` and no `+` refspec, git refuses a non-fast-forward client-side before asking it.
   */
  remotePath: string;
  /** The scratch clone `adopt` made from the user's clone: no remote configured. */
  workspace: IAdoptionWorkspace;
  /** G0, G1, N0 and N1 (or the conflict). */
  integration: IAdoptionIntegration;
}

/** How a scenario differs from the default: D applies, and the user's clone has an `origin`. */
interface IScenarioOptions {
  /** Leave N1 out and create M6's two conflict branches instead. */
  isConflicted?: boolean;
  /** Configure `origin` in the user's clone; `true` unless set. */
  hasOrigin?: boolean;
}

/**
 * Runs git with an empty environment and a fixed identity.
 *
 * @param repositoryPath - where git runs.
 * @param gitArguments - the subcommand and its arguments.
 * @returns stdout, trimmed.
 */
function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(
    gitExecutable,
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t.invalid',
      ...gitArguments,
    ],
    { cwd: repositoryPath, env: {}, encoding: 'utf8' },
  );
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/**
 * Writes files and commits them on the checked-out branch.
 *
 * @param repositoryPath - the repository.
 * @param files - each path and its content.
 * @param message - the commit message.
 * @returns the new commit.
 */
function commitFiles(
  repositoryPath: string,
  files: Readonly<Record<string, string>>,
  message: string,
): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repositoryPath, path)), { recursive: true });
    writeFileSync(join(repositoryPath, path), content);
  }
  git(repositoryPath, 'add', '--all');
  git(repositoryPath, 'commit', '--quiet', '-m', message);
  return git(repositoryPath, 'rev-parse', 'HEAD');
}

/**
 * Builds the workspace service over the real release services.
 *
 * @returns the service.
 */
function createWorkspaceService(): AdoptionWorkspaceService {
  const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
  const json = new ReleaseJsonService();
  const yamlSourceService = new YamlSourceService();
  return new AdoptionWorkspaceService({
    gitRepositoryService,
    adoptionReleasePathService: new AdoptionReleasePathService({
      gitRepositoryService,
      releaseManifestService: new ReleaseManifestService(json),
      releaseConfigService: new ReleaseConfigService(json, yamlSourceService),
      extraFilesUpdaterService: new ExtraFilesUpdaterService(json, yamlSourceService),
      implicitVersionFilesService: new ImplicitVersionFilesService(
        json,
        new ExtraFilesUpdaterService(json, yamlSourceService),
      ),
      createCollector: (): DiagnosticCollector => new DiagnosticCollector(diagnosticCatalogue),
    }),
  });
}

/**
 * Builds the user's clone (G0 on `generated`, N0 on `next`, both on its `origin`), makes `adopt`'s
 * scratch clone of it, and does step 5 there: G1 on `generated`, and N1 on `next` or, on a
 * conflict, M6's two conflict branches.
 *
 * @param name - the scenario's directory prefix.
 * @param options - whether D conflicts, and whether the user's clone has an `origin`.
 * @returns the remote, the scratch clone and the commits.
 */
async function createIntegratedAdoption(
  name: string,
  options: IScenarioOptions = {},
): Promise<IIntegratedAdoption> {
  const remotePath = join(scratchDirectory, `${name}.git`);
  mkdirSync(remotePath);
  git(remotePath, 'init', '--quiet', '--bare', '--initial-branch=generated');
  git(remotePath, 'config', 'receive.denyNonFastForwards', 'true');
  const sourcePath = join(scratchDirectory, name);
  mkdirSync(sourcePath);
  git(sourcePath, 'init', '--quiet', '--initial-branch=generated');
  git(sourcePath, 'remote', 'add', 'origin', remotePath);
  const g0 = commitFiles(sourcePath, { 'src/client.ts': 'export const a = 1;\n' }, 'chore: g');
  git(sourcePath, 'checkout', '--quiet', '-b', 'next');
  const n0 = commitFiles(sourcePath, { 'src/custom.ts': 'export const c = 1;\n' }, 'feat: c');
  git(sourcePath, 'push', '--quiet', 'origin', 'generated', 'next');
  if (options.hasOrigin === false) {
    git(sourcePath, 'remote', 'remove', 'origin');
  }
  const startDirectory = join(scratchDirectory, `${name}-start`);
  mkdirSync(startDirectory);
  const workspace = await createWorkspaceService().createScratchClone({
    sourcePath,
    startDirectory,
    configRepositoryPath: null,
  });
  const { clonePath } = workspace;
  git(clonePath, 'checkout', '--quiet', '-f', 'generated');
  const g1 = commitFiles(
    clonePath,
    { 'src/client.ts': 'export const a = 1; // stainlex\n' },
    'chore(internal): adopt stainlex generator',
  );
  git(clonePath, 'checkout', '--quiet', '-f', 'next');
  let n1: string | null = null;
  if (options.isConflicted === true) {
    git(clonePath, 'branch', 'integrated--merge-conflict', n0);
    git(clonePath, 'branch', 'generated--merge-conflict', g1);
  } else {
    git(clonePath, 'cherry-pick', g1);
    n1 = git(clonePath, 'rev-parse', 'HEAD');
  }
  git(clonePath, 'checkout', '--quiet', '--detach');
  const integration: IAdoptionIntegration = {
    baseGenerated: g0,
    adoptedGenerated: g1,
    baseIntegrated: n0,
    adoptedIntegrated: n1,
    conflict:
      n1 === null
        ? {
            previousGenerated: g0,
            conflictingCommit: g1,
            conflictingPaths: ['src/client.ts'],
            isMergeVetFailure: false,
          }
        : null,
    resolvedPaths: [],
  };
  return { remotePath, workspace, integration };
}

let api: IScriptedGithubApi;
let host: GithubGitHost;

/**
 * Builds the service over a runner, with the scripted GitHub API as the forge.
 *
 * @param runner - runs every git command.
 * @returns the service.
 */
function createService(runner: IProcessRunner): AdoptionPushService {
  return new AdoptionPushService({
    gitRepositoryService: new GitRepositoryService(runner, gitExecutable),
    gitBranchService: new GitBranchService(runner, gitExecutable),
    reviewRequestHost: host,
    failOnPolicyService: new FailOnPolicyService(),
  });
}

/**
 * Builds the request for a scenario.
 *
 * @param adoption - the scenario.
 * @param diagnostics - the run's unsuppressed diagnostics; none by default.
 * @returns the request.
 */
function createRequest(
  adoption: IIntegratedAdoption,
  diagnostics: readonly IDiagnostic[] = [],
): IAdoptionPushRequest {
  return {
    workspace: adoption.workspace,
    integratedBranch: 'next',
    integration: adoption.integration,
    acceptedChanges: [],
    diagnostics,
    forgeRepository: 'o/r',
  };
}

/**
 * Lists every ref of a repository with its commit.
 *
 * @param repositoryPath - the repository.
 * @returns one `<ref> <commit>` line per ref.
 */
function snapshotRefs(repositoryPath: string): string {
  return git(repositoryPath, 'for-each-ref', '--format=%(refname) %(objectname)');
}

/** An unsuppressed Error the run still holds. */
const publicDriftError: IDiagnostic = {
  code: 'Adoption/PublicSurfaceDrift',
  severity: DiagnosticSeverity.error,
  message: 'The drift touches the public surface.',
  location: { spec: null, config: null, surface: null },
  target: null,
  fix: null,
};

beforeEach(async () => {
  api = await startScriptedGithubApi();
  host = new GithubGitHost({
    owner: 'o',
    repository: 'r',
    tokenInput: 'token',
    environmentToken: undefined,
    apiBaseUrl: api.origin,
    uploadBaseUrl: api.origin,
  });
});

afterEach(async () => {
  await api.stop();
});

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

describe('AdoptionPushService', () => {
  it('fast-forwards generated to G1', async () => {
    const adoption = await createIntegratedAdoption('fast-forward');
    const { remotePath, integration } = adoption;

    const pushed = await createService(new SpawnProcessRunner()).push(createRequest(adoption));

    expect(git(remotePath, 'rev-parse', 'generated')).toBe(integration.adoptedGenerated);
    expect(git(remotePath, 'rev-list', '--parents', '-n', '1', 'generated')).toBe(
      `${integration.adoptedGenerated} ${integration.baseGenerated}`,
    );
    expect(git(remotePath, 'rev-parse', 'stainlex/adopt')).toBe(integration.adoptedIntegrated);
    expect(git(remotePath, 'rev-parse', 'next')).toBe(integration.baseIntegrated);
    expect(git(adoption.workspace.clonePath, 'remote')).toBe('');
    expect(pushed.remoteUrl).toBe(remotePath);
    expect(pushed.pushedBranches).toEqual(['generated', 'stainlex/adopt']);
  });

  it('opens one PR with head stainlex/adopt', async () => {
    const adoption = await createIntegratedAdoption('one-pr');
    const service = createService(new SpawnProcessRunner());

    const first = await service.push(createRequest(adoption));
    const second = await service.push(createRequest(adoption));

    const pulls = api.listPulls('o', 'r');
    expect(pulls).toHaveLength(1);
    expect(pulls[0]).toMatchObject({
      state: 'open',
      title: 'chore(internal): adopt stainlex generator',
      head: { ref: 'stainlex/adopt' },
      base: { ref: 'next' },
    });
    expect(first.reviewRequest).toMatchObject({ head: 'stainlex/adopt', base: 'next' });
    expect(second.reviewRequest?.id).toBe(first.reviewRequest?.id);
  });

  it('opens the PR on a second call after the forge failed once, pushing nothing new', async () => {
    const adoption = await createIntegratedAdoption('forge-failed');
    const { remotePath, integration } = adoption;
    const service = createService(new SpawnProcessRunner());
    api.scriptFailure({ method: 'POST', path: '/repos/o/r/pulls', status: 500, message: 'down' });

    await expect(service.push(createRequest(adoption))).rejects.toBeInstanceOf(
      ForgeRequestFailedException,
    );
    const remoteRefsAfterFailure = snapshotRefs(remotePath);
    const second = await service.push(createRequest(adoption));

    expect(snapshotRefs(remotePath)).toBe(remoteRefsAfterFailure);
    expect(git(remotePath, 'rev-parse', 'stainlex/adopt')).toBe(integration.adoptedIntegrated);
    expect(api.listPulls('o', 'r').map((pull) => pull.state)).toEqual(['open']);
    expect(second.reviewRequest).toMatchObject({ head: 'stainlex/adopt', base: 'next' });
  });

  it('refuses a clone generated that is not at G1, pushing nothing', async () => {
    const adoption = await createIntegratedAdoption('foreign-generated');
    const { remotePath, workspace, integration } = adoption;
    const foreign = git(
      workspace.clonePath,
      'commit-tree',
      `${integration.adoptedGenerated}^{tree}`,
      '-p',
      integration.adoptedGenerated,
      '-m',
      'chore: foreign',
    );
    git(workspace.clonePath, 'update-ref', 'refs/heads/generated', foreign);
    const remoteRefsBefore = snapshotRefs(remotePath);

    await expect(
      createService(new SpawnProcessRunner()).push(createRequest(adoption)),
    ).rejects.toMatchObject({
      constructor: AdoptionPushBranchMovedException,
      code: 'adoptionPushBranchMoved',
      exitCode: 2,
      tip: foreign,
      expectedTip: integration.adoptedGenerated,
    });

    expect(snapshotRefs(remotePath)).toBe(remoteRefsBefore);
    expect(git(workspace.clonePath, 'rev-parse', 'generated')).toBe(foreign);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('refuses a stainlex/adopt the clone holds at another commit, pushing nothing', async () => {
    const adoption = await createIntegratedAdoption('stale-local-review');
    const { remotePath, workspace, integration } = adoption;
    git(workspace.clonePath, 'update-ref', 'refs/heads/stainlex/adopt', integration.baseIntegrated);
    const remoteRefsBefore = snapshotRefs(remotePath);

    await expect(
      createService(new SpawnProcessRunner()).push(createRequest(adoption)),
    ).rejects.toMatchObject({
      constructor: AdoptionPushBranchMovedException,
      tip: integration.baseIntegrated,
      expectedTip: integration.adoptedIntegrated,
    });

    expect(snapshotRefs(remotePath)).toBe(remoteRefsBefore);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('refuses a stale stainlex/adopt on the remote, pushing nothing', async () => {
    const adoption = await createIntegratedAdoption('stale-remote-review');
    const { remotePath, integration } = adoption;
    git(remotePath, 'update-ref', 'refs/heads/stainlex/adopt', integration.baseIntegrated);
    const remoteRefsBefore = snapshotRefs(remotePath);

    const pushing = createService(new SpawnProcessRunner()).push(createRequest(adoption));

    await expect(pushing).rejects.toMatchObject({
      constructor: AdoptionPushBranchMovedException,
      code: 'adoptionPushBranchMoved',
      tip: integration.baseIntegrated,
      expectedTip: integration.adoptedIntegrated,
    });
    await expect(pushing).rejects.toThrow(/stainlex\/adopt' on .*--delete/su);
    expect(snapshotRefs(remotePath)).toBe(remoteRefsBefore);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('pushes to the pushurl, not the url', async () => {
    const adoption = await createIntegratedAdoption('pushurl');
    const { remotePath, workspace, integration } = adoption;
    const pushPath = join(scratchDirectory, 'pushurl-push.git');
    mkdirSync(pushPath);
    git(pushPath, 'init', '--quiet', '--bare', '--initial-branch=generated');
    git(workspace.sourcePath, 'config', 'remote.origin.pushurl', pushPath);
    const fetchRefsBefore = snapshotRefs(remotePath);

    const pushed = await createService(new SpawnProcessRunner()).push(createRequest(adoption));

    expect(pushed.remoteUrl).toBe(pushPath);
    expect(git(pushPath, 'rev-parse', 'generated')).toBe(integration.adoptedGenerated);
    expect(git(pushPath, 'rev-parse', 'stainlex/adopt')).toBe(integration.adoptedIntegrated);
    expect(snapshotRefs(remotePath)).toBe(fetchRefsBefore);
  });

  it('pushes with the credentials of the pushurl and reports it without them', async () => {
    const adoption = await createIntegratedAdoption('credentials');
    const { remotePath, workspace, integration } = adoption;
    const pushUrl = 'https://bot:s3cret@github.invalid/o/r.git';
    git(workspace.sourcePath, 'config', 'remote.origin.pushurl', pushUrl);
    // Only the exact URL, credentials included, leads to the local remote.
    git(workspace.clonePath, 'config', `url.${remotePath}.insteadOf`, pushUrl);

    const pushed = await createService(new SpawnProcessRunner()).push(createRequest(adoption));

    expect(git(remotePath, 'rev-parse', 'generated')).toBe(integration.adoptedGenerated);
    expect(pushed.remoteUrl).toBe('https://github.invalid/o/r.git');
    expect(JSON.stringify(pushed)).not.toContain('s3cret');
  });

  it('names a push that failed without the credentials of the pushurl', async () => {
    const adoption = await createIntegratedAdoption('failed-credentials');
    const pushUrl = 'http://bot:s3cret@127.0.0.1:1/o/r.git';
    git(adoption.workspace.sourcePath, 'config', 'remote.origin.pushurl', pushUrl);
    const pushing = createService(new SpawnProcessRunner()).push(createRequest(adoption));

    await expect(pushing).rejects.toThrow(/127\.0\.0\.1:1\/o\/r\.git/u);
    await expect(pushing).rejects.not.toThrow(/s3cret/u);
  });

  it('refuses a pushurl naming a fork the forge does not open the PR on, pushing nothing', async () => {
    const adoption = await createIntegratedAdoption('fork-pushurl');
    const { remotePath, workspace } = adoption;
    const forkUrl = 'https://github.invalid/fork/R.git';
    git(workspace.sourcePath, 'config', 'remote.origin.pushurl', forkUrl);
    const remoteRefsBefore = snapshotRefs(remotePath);

    await expect(
      createService(new SpawnProcessRunner()).push(createRequest(adoption)),
    ).rejects.toMatchObject({
      constructor: AdoptionPushTargetMismatchException,
      code: 'adoptionPushTargetMismatch',
      exitCode: 2,
      pushRepository: 'fork/R',
      forgeRepository: 'o/r',
    });
    expect(snapshotRefs(remotePath)).toBe(remoteRefsBefore);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('pushes to a relative origin resolved against the adopted repository', async () => {
    const adoption = await createIntegratedAdoption('relative');
    const { remotePath, workspace, integration } = adoption;
    git(workspace.sourcePath, 'remote', 'set-url', 'origin', '../relative.git');

    const pushed = await createService(new SpawnProcessRunner()).push(createRequest(adoption));

    expect(pushed.remoteUrl).toBe(realpathSync.native(remotePath));
    expect(git(remotePath, 'rev-parse', 'generated')).toBe(integration.adoptedGenerated);
    expect(git(remotePath, 'rev-parse', 'stainlex/adopt')).toBe(integration.adoptedIntegrated);
  });

  it('pushes nothing and calls no API with one error', async () => {
    const adoption = await createIntegratedAdoption('refused');
    const remoteRefsBefore = snapshotRefs(adoption.remotePath);
    const runner = new RecordingRunner();

    const pushing = createService(runner).push(createRequest(adoption, [publicDriftError]));

    await expect(pushing).rejects.toBeInstanceOf(AdoptionPushRefusedException);
    await expect(pushing).rejects.toMatchObject({
      code: 'adoptionPushRefused',
      exitCode: 1,
      message: expect.stringContaining('Adoption/PublicSurfaceDrift') as string,
    });
    expect(runner.calls).toEqual([]);
    expect(api.listRecordedRequests()).toEqual([]);
    expect(snapshotRefs(adoption.remotePath)).toBe(remoteRefsBefore);
  });

  it('pushes despite a Warning', async () => {
    const adoption = await createIntegratedAdoption('warning');
    const staleWarning: IDiagnostic = {
      ...publicDriftError,
      code: 'Adoption/StaleReleasePr',
      severity: DiagnosticSeverity.warning,
    };

    await createService(new SpawnProcessRunner()).push(createRequest(adoption, [staleWarning]));

    expect(git(adoption.remotePath, 'rev-parse', 'generated')).toBe(
      adoption.integration.adoptedGenerated,
    );
  });

  it('builds no --force, --force-with-lease or + refspec, pushing both branches atomically', async () => {
    const adoption = await createIntegratedAdoption('no-force');
    const runner = new RecordingRunner();

    await createService(runner).push(createRequest(adoption));

    const pushes = runner.calls
      .map((call) => ({ call, pushArguments: findPushArguments(call) }))
      .filter(({ pushArguments }) => pushArguments !== null);
    expect(pushes).toHaveLength(1);
    for (const { call, pushArguments } of pushes) {
      expect(listForcedPushArguments(call)).toEqual([]);
      expect(pushArguments).toEqual([
        'push',
        '--atomic',
        adoption.remotePath,
        'refs/heads/generated:refs/heads/generated',
        'refs/heads/stainlex/adopt:refs/heads/stainlex/adopt',
      ]);
    }
  });

  it('pushes neither branch when the remote generated moved past G0', async () => {
    const adoption = await createIntegratedAdoption('moved');
    const { remotePath, integration } = adoption;
    const botClone = join(scratchDirectory, 'moved-bot');
    git(scratchDirectory, 'clone', '--quiet', '--branch', 'generated', remotePath, botClone);
    const botCommit = commitFiles(botClone, { 'src/late.ts': 'export {};\n' }, 'chore: late');
    git(botClone, 'push', '--quiet', 'origin', 'generated');

    await expect(
      createService(new SpawnProcessRunner()).push(createRequest(adoption)),
    ).rejects.toBeInstanceOf(PushRejectedException);

    expect(git(remotePath, 'rev-parse', 'generated')).toBe(botCommit);
    expect(git(remotePath, 'branch', '--list', 'stainlex/adopt')).toBe('');
    expect(git(remotePath, 'rev-parse', 'next')).toBe(integration.baseIntegrated);
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('pushes generated and both conflict branches on a conflict, opening no PR', async () => {
    const adoption = await createIntegratedAdoption('conflict', { isConflicted: true });
    const { remotePath, integration } = adoption;

    const pushed = await createService(new SpawnProcessRunner()).push(createRequest(adoption));

    expect(pushed.pushedBranches).toEqual([
      'generated',
      'integrated--merge-conflict',
      'generated--merge-conflict',
    ]);
    expect(pushed.reviewRequest).toBeNull();
    expect(git(remotePath, 'rev-parse', 'generated')).toBe(integration.adoptedGenerated);
    expect(git(remotePath, 'rev-parse', 'generated--merge-conflict')).toBe(
      integration.adoptedGenerated,
    );
    expect(git(remotePath, 'rev-parse', 'integrated--merge-conflict')).toBe(
      integration.baseIntegrated,
    );
    expect(git(remotePath, 'branch', '--list', 'stainlex/adopt')).toBe('');
    expect(api.listRecordedRequests()).toEqual([]);
  });

  it('refuses a repository with no origin, pushing nothing', async () => {
    const adoption = await createIntegratedAdoption('no-origin', { hasOrigin: false });
    const remoteRefsBefore = snapshotRefs(adoption.remotePath);

    await expect(
      createService(new SpawnProcessRunner()).push(createRequest(adoption)),
    ).rejects.toMatchObject({
      constructor: AdoptionPushRemoteMissingException,
      code: 'adoptionPushRemoteMissing',
      exitCode: 2,
    });
    expect(snapshotRefs(adoption.remotePath)).toBe(remoteRefsBefore);
    expect(api.listRecordedRequests()).toEqual([]);
  });
});
