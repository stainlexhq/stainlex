import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticsDeltaService,
  DiffBuildFailedException,
  DiffReportService,
  type IBuildOutcome,
  type IBuildRequest,
  type IDiffOutcome,
  type IDiffRequest,
  type IInitOutcome,
  type IInitRequest,
  type ISdkModelDiff,
  type ITargetOutputPath,
} from '@stainlex/core';
import {
  ConfigDiscoveryStep,
  ConfigFileNotFoundException,
  type IWorkspace,
} from '@stainlex/config';
import {
  createDiagnosticsModule,
  DiagnosticSeverity,
  DomainException,
  FailOnThreshold,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { CommitMessageService } from '@stainlex/release';
import {
  configHashTrailerKey,
  generatorTrailerKey,
  GithubGitHost,
  GitlabReviewRequestHost,
  RevisionNotFoundException,
  specHashTrailerKey,
} from '@stainlex/repo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  commitMessageNotComputedFix,
  eventPathVariable,
  pushConfigBranchUnusedReason,
} from '../constants/build-mode.constant.js';
import { gitlabCommitMessageVariable } from '../constants/gitlab-ci.constant.js';
import { BuildBaseMissingException } from '../exceptions/build-base-missing.exception.js';
import { BuildSettingMissingException } from '../exceptions/build-setting-missing.exception.js';
import { ActionInputInvalidException } from '../exceptions/action-input-invalid.exception.js';
import type { IActionInputs } from '../interfaces/i-action-inputs.js';
import { ActionInputService } from './action-input.service.js';
import { BuildModeService } from './build-mode.service.js';
import { CommitMessageFromDiffService } from './commit-message-from-diff.service.js';
import { PreviewCommentService } from './preview-comment.service.js';

const emptyOutcome: IBuildOutcome = {
  diagnostics: [],
  isFailing: false,
  writtenTargets: [],
  failedTargets: [],
  error: null,
};

const emptyModelDiff: ISdkModelDiff = {
  addedMethods: [],
  removedMethods: [],
  changedMethods: [],
  changedDefaults: [],
};

/**
 * A core whose `build` records its requests instead of running a pipeline. Like the integration, it
 * asks the commit-message source about the targets it "built" and turns a deliberate failure into
 * the outcome's `error`; its `diff` records its requests and answers with `modelDiff`.
 */
class RecordingCore {
  readonly requests: IBuildRequest[] = [];
  readonly diffRequests: IDiffRequest[] = [];

  outcome: IBuildOutcome = emptyOutcome;

  /** The targets the build reports as built, with their clones. */
  builtTargets: ITargetOutputPath[] = ['typescript', 'python'].map((target) => ({
    target,
    outputPath: `/sdks/${target}`,
  }));

  /** The messages the source gave the build. */
  messages: ReadonlyMap<string, string> = new Map();

  /** The SDK-model diff the diff answers with. */
  modelDiff: ISdkModelDiff = emptyModelDiff;

  /** What the diff throws, when set. */
  diffFailure: DomainException | null = null;

  readonly initRequests: IInitRequest[] = [];

  /** What `init` answers with: a config written at `stainlex.yml`. */
  initOutcome: IInitOutcome = {
    ...emptyOutcome,
    configPath: 'stainlex.yml',
    workspaceFilePath: '.stainless/workspace.json',
    existingConfigPath: null,
    unnamedConfigPaths: [],
    import: null,
  };

  init(request: IInitRequest): Promise<IInitOutcome> {
    this.initRequests.push(request);
    return Promise.resolve(this.initOutcome);
  }

  async build(request: IBuildRequest): Promise<IBuildOutcome> {
    this.requests.push(request);
    try {
      this.messages =
        (await request.commitMessageSource?.resolveMessages(this.builtTargets)) ?? new Map();
    } catch (failure) {
      if (!(failure instanceof DomainException)) {
        throw failure;
      }
      return { ...this.outcome, error: failure, isFailing: true };
    }
    return this.outcome;
  }

  diff(request: IDiffRequest): Promise<IDiffOutcome> {
    this.diffRequests.push(request);
    if (this.diffFailure !== null) {
      return Promise.reject(this.diffFailure);
    }
    return Promise.resolve({
      base: request.base,
      head: request.head,
      targets: [],
      modelDiff: this.modelDiff,
      baselines: [],
      diagnostics: [],
      acknowledged: [],
      isFailing: false,
      baseBuildDiagnostics: [],
      headBuildDiagnostics: [],
    });
  }
}

/** The comment service, recording which target each computed message was written for. */
class RecordingPreviewCommentService extends PreviewCommentService {
  readonly messageTargets: Array<string | null> = [];

  override writeCommitMessage(outcome: IDiffOutcome, target: string | null): string {
    this.messageTargets.push(target);
    return super.writeCommitMessage(outcome, target);
  }
}

/** A git that answers whether the checkout is shallow, and records the directory it was asked about. */
class StubGitRepository {
  isShallowClone = true;
  readonly askedPaths: string[] = [];

  isShallow(repositoryPath: string): Promise<boolean> {
    this.askedPaths.push(repositoryPath);
    return Promise.resolve(this.isShallowClone);
  }

  resolveTopLevel(directory: string): Promise<string> {
    return Promise.resolve(`${directory}-top`);
  }
}

/** A discovery that finds a config unless told what to throw. */
class StubDiscovery {
  failure: Error | null = null;

  discover(): IWorkspace {
    if (this.failure !== null) {
      throw this.failure;
    }
    return {
      rootDirectory: '/checkout',
      workspaceFilePath: null,
      projectName: null,
      specPaths: [],
      configPath: '/checkout/stainlex.yml',
      discoveryStep: ConfigDiscoveryStep.currentDirectoryStainlexYml,
      targetOutputPaths: [],
      generatorVersion: null,
      generatorVersionLocation: null,
    };
  }
}

let previewCommentService: RecordingPreviewCommentService;
let discovery: StubDiscovery;
let gitRepository: StubGitRepository;

/** Builds the mode over a core, with the real 574 message writer. */
function createService(core: RecordingCore): BuildModeService {
  const { diagnosticJsonService } = createDiagnosticsModule();
  previewCommentService = new RecordingPreviewCommentService(
    new DiagnosticsDeltaService(diagnosticJsonService),
    new DiffReportService(diagnosticJsonService),
    new CommitMessageService(),
  );
  gitRepository = new StubGitRepository();
  discovery = new StubDiscovery();
  return new BuildModeService({
    stainlexCore: core,
    workspaceDiscoveryService: discovery,
    diagnosticsModule: createDiagnosticsModule(),
    actionInputService: new ActionInputService(),
    commitMessageFromDiffService: new CommitMessageFromDiffService(core, previewCommentService),
    gitRepositoryService: gitRepository,
    gitHistoryService: gitRepository,
    startDirectory: '/checkout',
  });
}

function createInputs(values: Record<string, string> = {}): IActionInputs {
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

const noteOfBuild: IDiagnostic = {
  code: 'Endpoint/NotConfigured',
  severity: DiagnosticSeverity.note,
  message: 'An endpoint is not bound.',
  location: { spec: null, config: null, surface: null },
  target: null,
  fix: null,
};

const generatedMessage = [
  'chore: update generated SDK',
  '',
  `${generatorTrailerKey}: 0.0.0`,
  `${specHashTrailerKey}: ${'a'.repeat(32)}`,
  `${configHashTrailerKey}: ${'b'.repeat(32)}`,
].join('\n');

describe('BuildModeService', () => {
  let root: string;
  let core: RecordingCore;
  let service: BuildModeService;

  /** Writes a push event whose head commit has this message, and names it in an environment. */
  function pushEnvironment(message: string): NodeJS.ProcessEnv {
    const eventPath = join(root, 'event.json');
    writeFileSync(eventPath, JSON.stringify({ head_commit: { id: 'abc', message } }));
    return { [eventPathVariable]: eventPath };
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-build-mode-spec-'));
    core = new RecordingCore();
    service = createService(core);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('builds with --integrate --push on a push of a person’s commit', async () => {
    await service.run(
      createInputs({ config_path: 'sdk/stainless.yml', oas_path: 'api/openapi.yml' }),
      pushEnvironment('feat: add an endpoint'),
    );

    expect(core.requests).toEqual([
      expect.objectContaining({
        startDirectory: '/checkout',
        configOverride: 'sdk/stainless.yml',
        specOverrides: ['api/openapi.yml'],
        failOn: FailOnThreshold.error,
        isIntegrating: true,
        isPushing: true,
        isResuming: false,
      }),
    ]);
  });

  it('skips a push whose head commit carries all three generator trailers', async () => {
    const outcome = await service.run(
      createInputs({ branch: 'main' }),
      pushEnvironment(generatedMessage),
    );

    expect(outcome).toEqual({ diagnostics: [], error: null });
    expect(core.requests).toEqual([]);
  });

  it('still builds when a commit quotes only some of the trailers', async () => {
    const partial = `feat: x\n\n${generatorTrailerKey}: 0.0.0\n${specHashTrailerKey}: ${'a'.repeat(32)}`;

    await service.run(createInputs(), pushEnvironment(partial));

    expect(core.requests).toHaveLength(1);
  });

  it('under GitLab CI reads the head commit message from CI_COMMIT_MESSAGE, and skips a message that carries all three trailers', async () => {
    const skipped = await service.run(createInputs(), {
      GITLAB_CI: 'true',
      [gitlabCommitMessageVariable]: generatedMessage,
    });
    await service.run(createInputs(), {
      GITLAB_CI: 'true',
      CI_PROJECT_PATH: 'acme/acme-sdk',
      [gitlabCommitMessageVariable]: 'feat: add an endpoint',
    });

    expect(skipped).toEqual({ diagnostics: [], error: null });
    expect(core.requests).toHaveLength(1);
  });

  it('reads CI_COMMIT_MESSAGE only under GitLab CI', async () => {
    await service.run(createInputs(), { [gitlabCommitMessageVariable]: generatedMessage });

    expect(core.requests).toHaveLength(1);
  });

  it('builds when no event file is named, as on a manual dispatch', async () => {
    await service.run(createInputs(), {});
    await service.run(createInputs(), { [eventPathVariable]: '' });

    expect(core.requests).toHaveLength(2);
  });

  it('builds when the event has no head commit', async () => {
    const eventPath = join(root, 'event.json');
    writeFileSync(eventPath, JSON.stringify({ head_commit: null }));

    await service.run(createInputs(), { [eventPathVariable]: eventPath });

    expect(core.requests).toHaveLength(1);
  });

  it('raises one Note naming each set input that build mode does not use', async () => {
    const outcome = await service.run(
      createInputs({
        config_path: 'stainless.yml',
        commit_message: 'chore: x',
        merge_branch: 'preview/feature-x',
        fail_on: 'error',
      }),
      {},
    );

    expect(outcome.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual(
      [
        ['Action/InputNotUsed', DiagnosticSeverity.note],
        ['Action/InputNotUsed', DiagnosticSeverity.note],
      ],
    );
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      expect.stringContaining('`commit_message`'),
      expect.stringContaining('`merge_branch`'),
    ]);
  });

  it('builds a branch other than main as that config branch, --integrate --config-branch with no push, and raises no Note for branch', async () => {
    const outcome = await service.run(
      createInputs({ branch: 'preview/feature-x' }),
      pushEnvironment('feat: add an endpoint'),
    );

    expect(core.requests).toEqual([
      expect.objectContaining({
        isIntegrating: true,
        isPushing: false,
        isResuming: false,
        configBranch: 'preview/feature-x',
        isPushingConfigBranch: false,
      }),
    ]);
    expect(outcome.diagnostics).toEqual([]);
  });

  it('asks for the push of the config branch only when push_config_branch is true, and raises no Note for it', async () => {
    const outcome = await service.run(
      {
        ...createInputs({ branch: 'preview/feature-x', push_config_branch: 'true' }),
        pushConfigBranch: true,
      },
      {},
    );

    expect(core.requests).toEqual([
      expect.objectContaining({
        isPushing: false,
        configBranch: 'preview/feature-x',
        isPushingConfigBranch: true,
      }),
    ]);
    expect(outcome.diagnostics).toEqual([]);
  });

  it('notes push_config_branch on branch main, where it has no effect', async () => {
    const outcome = await service.run(
      { ...createInputs({ push_config_branch: 'true' }), pushConfigBranch: true },
      {},
    );

    expect(core.requests[0]).not.toHaveProperty('isPushingConfigBranch');
    expect(outcome.diagnostics.map(({ code, message }) => [code, message])).toEqual([
      ['Action/InputNotUsed', pushConfigBranchUnusedReason],
    ]);
  });

  it('builds branch main, the upstream default, onto the integrated branch with --push and no config branch', async () => {
    await service.run(createInputs({ branch: 'main' }), {});

    expect(core.requests).toHaveLength(1);
    expect(core.requests[0]).toEqual(expect.objectContaining({ isPushing: true }));
    expect(core.requests[0]).not.toHaveProperty('configBranch');
  });

  it('raises a Note for spec_url, the sync mode input that every sub-action declares', async () => {
    const outcome = await service.run(
      createInputs({ spec_url: 'https://example.invalid/a.yml' }),
      {},
    );

    expect(outcome.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.message])).toEqual([
      ['Action/InputNotUsed', expect.stringContaining('`spec_url`')],
    ]);
  });

  it('raises no Note when only the inputs build mode uses are set', async () => {
    const outcome = await service.run(
      createInputs({ config_path: 'a', oas_path: 'b', fail_on: 'error', guess_config: 'false' }),
      {},
    );

    expect(outcome.diagnostics).toEqual([]);
  });

  it('uses github_token, so it raises no Note', async () => {
    const outcome = await service.run(createInputs({ github_token: 'ghs_secret' }), {});

    expect(outcome.diagnostics).toEqual([]);
  });

  it('passes no review host when neither GitHub nor GitLab CI is configured, so the CLI keeps the local host', async () => {
    await service.run(createInputs(), {});

    expect(core.requests[0]).not.toHaveProperty('reviewHost');
  });

  it('passes the GitHub host when the workflow names its repository', async () => {
    await service.run(createInputs({ github_token: 't' }), { GITHUB_REPOSITORY: 'acme/acme-sdk' });

    expect(core.requests[0]?.reviewHost).toBeInstanceOf(GithubGitHost);
  });

  it('under GitLab CI raises a typed error naming CI_PROJECT_PATH before any build, when it is unset', async () => {
    const failure = await service.run(createInputs(), { GITLAB_CI: 'true' }).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(BuildSettingMissingException);
    expect(failure).toHaveProperty('setting', 'CI_PROJECT_PATH');
    expect(core.requests).toEqual([]);
  });

  it('under GitLab CI raises the InputNotUsed Note for a set github_token, and never reads it', async () => {
    const outcome = await service.run(createInputs({ github_token: 'ghs_secret' }), {
      GITLAB_CI: 'true',
      CI_PROJECT_PATH: 'acme/acme-sdk',
    });

    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Action/InputNotUsed',
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('`github_token`');
    expect(outcome.diagnostics[0]?.message).toContain('GITLAB_TOKEN');
    expect(JSON.stringify(outcome.diagnostics)).not.toContain('ghs_secret');
  });

  it('passes the GitLab host under GitLab CI, even when GITHUB_REPOSITORY is set', async () => {
    await service.run(createInputs(), {
      GITLAB_CI: 'true',
      CI_PROJECT_PATH: 'acme/acme-sdk',
      GITHUB_REPOSITORY: 'acme/acme-sdk',
    });

    expect(core.requests[0]?.reviewHost).toBeInstanceOf(GitlabReviewRequestHost);
  });

  it('hands back the diagnostics and the error of a build that stopped, so both are reported', async () => {
    const failure = new ActionInputInvalidException('fail_on', 'x', ['y']);
    core.outcome = { ...emptyOutcome, diagnostics: [noteOfBuild], error: failure, isFailing: true };

    const outcome = await service.run(createInputs(), {});

    expect(outcome).toEqual({ diagnostics: [noteOfBuild], error: failure });
  });
});

describe('BuildModeService: the commit message (F38)', () => {
  let core: RecordingCore;
  let service: BuildModeService;

  beforeEach(() => {
    core = new RecordingCore();
    service = createService(core);
  });

  it('commits an added endpoint as feat, computed from the SDK-model diff between the checkout first parent and the checkout', async () => {
    core.modelDiff = {
      ...emptyModelDiff,
      addedMethods: [
        { methodKey: 'cards.delete', configKeyPath: 'resources.cards.methods.delete' },
      ],
    };

    const outcome = await service.run(createInputs(), {});

    expect(outcome.error).toBeNull();
    expect(core.diffRequests).toEqual([
      expect.objectContaining({
        startDirectory: '/checkout',
        base: 'HEAD^1',
        head: null,
        isBreaking: true,
        sdkRepository: null,
        sdkRepositoryByTarget: new Map([
          ['typescript', '/sdks/typescript'],
          ['python', '/sdks/python'],
        ]),
      }),
    ]);
    const added = 'feat(api): api update\n\nAdded methods:\n- cards.delete';
    expect(Object.fromEntries(core.messages)).toEqual({ typescript: added, python: added });
  });

  it('commits a build with no public change as feat(api): api update, 574’s message for an empty diff', async () => {
    await service.run(createInputs(), {});

    expect(Object.fromEntries(core.messages)).toEqual({
      typescript: 'feat(api): api update',
      python: 'feat(api): api update',
    });
  });

  it('commits a removed method as fix, never the fixed chore text', async () => {
    core.modelDiff = {
      ...emptyModelDiff,
      removedMethods: [{ methodKey: 'cards.list', configKeyPath: null }],
    };

    await service.run(createInputs(), {});

    expect(core.messages.get('typescript')).toBe(
      'fix(api): api update\n\nRemoved methods:\n- cards.list',
    );
    expect(JSON.stringify(Object.fromEntries(core.messages))).not.toContain('chore');
  });

  it('diffs once for every built target, and never when the loop guard skips the run', async () => {
    await service.run(createInputs(), {});
    const skipped = join(mkdtempSync(join(tmpdir(), 'stainlex-build-mode-spec-')), 'event.json');
    writeFileSync(skipped, JSON.stringify({ head_commit: { message: generatedMessage } }));
    await service.run(createInputs(), { [eventPathVariable]: skipped });

    expect(core.diffRequests).toHaveLength(1);
    rmSync(join(skipped, '..'), { recursive: true, force: true });
  });

  it('honours multiple_commit_messages: false, one shared message computed for every target', async () => {
    const outcome = await service.run(
      { ...createInputs({ multiple_commit_messages: 'false' }), multipleCommitMessages: false },
      {},
    );

    expect(outcome.diagnostics).toEqual([]);
    expect(previewCommentService.messageTargets).toEqual([null, null]);
  });

  it('computes each target its own message by default', async () => {
    await service.run(createInputs(), {});

    expect(previewCommentService.messageTargets).toEqual(['typescript', 'python']);
  });

  it('raises BuildBaseMissingException naming fetch-depth when the first parent is not checked out, committing nothing', async () => {
    core.diffFailure = new RevisionNotFoundException('/checkout', 'HEAD^1');

    const outcome = await service.run(createInputs(), {});

    expect(outcome.error).toBeInstanceOf(BuildBaseMissingException);
    expect(outcome.error?.message).toContain('fetch-depth: 2');
    expect(core.messages).toEqual(new Map());
  });

  it('on a full checkout of the first commit keeps the fixed text and raises the CommitMessageNotComputed Note', async () => {
    core.diffFailure = new RevisionNotFoundException('/checkout', 'HEAD^1');
    gitRepository.isShallowClone = false;

    const outcome = await service.run(createInputs(), {});

    expect(outcome.error).toBeNull();
    expect(core.messages).toEqual(new Map());
    expect(gitRepository.askedPaths).toEqual(['/checkout-top']);
    expect(outcome.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Action/CommitMessageNotComputed', DiagnosticSeverity.note],
    ]);
    expect(outcome.diagnostics[0]?.message).toContain("the repository's first commit");
  });

  it('diffs nothing when no target was built, as when the build blocked every target', async () => {
    core.builtTargets = [];

    const outcome = await service.run(createInputs(), {});

    expect(outcome).toEqual({ diagnostics: [], error: null });
    expect(core.diffRequests).toEqual([]);
    expect(core.messages).toEqual(new Map());
  });

  it('raises the located CommitMessageNotComputed Warning when the parent side of the diff does not build, and still commits', async () => {
    const failure: IDiagnostic = {
      ...noteOfBuild,
      code: 'Unsupported/NotYetWritten',
      severity: DiagnosticSeverity.error,
      message: 'python is not built',
      location: {
        spec: { file: 'openapi.yml', line: 12, column: 9, jsonPointer: '/paths/~1cards/post' },
        config: null,
        surface: null,
      },
      target: 'python',
    };
    core.diffFailure = new DiffBuildFailedException('base', 'HEAD^1', [failure]);

    const outcome = await service.run(createInputs(), {});

    expect(outcome.error).toBeNull();
    expect(core.messages).toEqual(new Map());
    expect(outcome.diagnostics).toEqual([
      {
        code: 'Action/CommitMessageNotComputed',
        severity: DiagnosticSeverity.warning,
        message: expect.stringContaining('python is not built') as string,
        location: failure.location,
        target: 'python',
        fix: commitMessageNotComputedFix,
      },
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('HEAD^1');
    expect(commitMessageNotComputedFix).toContain('codeflow.detect_breaking_changes');
  });

  it('keeps the Note when the checkout side of the diff does not build', async () => {
    core.diffFailure = new DiffBuildFailedException('head', null, [
      { ...noteOfBuild, severity: DiagnosticSeverity.error, message: 'python is not built' },
    ]);

    const outcome = await service.run(createInputs(), {});

    expect(outcome.error).toBeNull();
    expect(outcome.diagnostics.map(({ code, severity, fix }) => [code, severity, fix])).toEqual([
      ['Action/CommitMessageNotComputed', DiagnosticSeverity.note, null],
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('python is not built');
  });

  it('passes on a revision error about any other revision unchanged', async () => {
    const failure = new RevisionNotFoundException('/checkout', 'elsewhere');
    core.diffFailure = failure;

    expect((await service.run(createInputs(), {})).error).toBe(failure);
  });
});

describe('BuildModeService guess_config', () => {
  let core: RecordingCore;
  let service: BuildModeService;

  beforeEach(() => {
    core = new RecordingCore();
    service = createService(core);
  });

  const guessInputs = (values: Record<string, string> = {}): IActionInputs => ({
    ...createInputs(values),
    guessConfig: true,
  });

  it('runs init, then builds, when no config exists', async () => {
    discovery.failure = new ConfigFileNotFoundException('/checkout');

    const outcome = await service.run(guessInputs({ oas_path: 'api/openapi.yml' }), {});

    expect(core.initRequests).toEqual([
      expect.objectContaining({
        startDirectory: '/checkout',
        specOverrides: ['api/openapi.yml'],
        org: null,
        isIntegrating: false,
        isPushing: false,
      }),
    ]);
    expect(core.requests).toHaveLength(1);
    const [note] = outcome.diagnostics;
    expect(note?.code).toBe('Action/GuessConfigWithoutAssist');
    expect(note?.severity).toBe(DiagnosticSeverity.note);
    expect(note?.message).toContain('`stainlex init` drafted `stainlex.yml`');
    expect(note?.message).toContain('TypeScript target only');
  });

  it('keeps the existing config, with a Note, and does not run init', async () => {
    const outcome = await service.run(guessInputs(), {});

    expect(core.initRequests).toEqual([]);
    expect(core.requests).toHaveLength(1);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual([
      'Action/GuessConfigWithoutAssist',
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('a config exists');
  });

  it('treats config_path as an existing config without discovering', async () => {
    discovery.failure = new ConfigFileNotFoundException('/checkout');

    await service.run(guessInputs({ config_path: 'sdk/stainless.yml' }), {});

    expect(core.initRequests).toEqual([]);
    expect(core.requests).toHaveLength(1);
  });

  it('surfaces Migration/NotMigrated and its fix when the build stops on an unmigrated checkout', async () => {
    const notMigrated: IDiagnostic = {
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.fatal,
      message: 'This project has Stainless files (stainless.yml) and no stainlex.yml.',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: 'Run `stainlex init` once in the project root. To keep building until then, pass `--config stainless.yml` (in the GitHub Action, `config_path: stainless.yml`).',
    };
    core.outcome = {
      ...emptyOutcome,
      diagnostics: [notMigrated],
      error: new PipelineStoppedException(notMigrated),
      isFailing: true,
    };

    const outcome = await service.run(createInputs(), {});

    expect(outcome.diagnostics).toEqual([notMigrated]);
    expect(outcome.diagnostics[0]?.fix).toContain('config_path: stainless.yml');
  });

  it('does not draft a config over an unmigrated checkout, which the build reports instead', async () => {
    discovery.failure = new PipelineStoppedException({
      code: 'Migration/NotMigrated',
      severity: DiagnosticSeverity.fatal,
      message: 'unmigrated',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    });

    await service.run(guessInputs(), {});

    expect(core.initRequests).toEqual([]);
    expect(core.requests).toHaveLength(1);
  });

  it('builds with config_path: stainless.yml as the pointer, without discovering', async () => {
    discovery.failure = new ConfigFileNotFoundException('/checkout');

    await service.run(createInputs({ config_path: 'stainless.yml' }), {});

    expect(core.requests).toEqual([expect.objectContaining({ configOverride: 'stainless.yml' })]);
  });

  it('treats a directory the discovery stops on, such as one with several configs, as having one', async () => {
    discovery.failure = new PipelineStoppedException({
      code: 'Migration/AmbiguousConfigFile',
      severity: DiagnosticSeverity.fatal,
      message: 'several configs',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    });

    await service.run(guessInputs(), {});

    expect(core.initRequests).toEqual([]);
    expect(core.requests).toHaveLength(1);
  });

  it('returns init’s diagnostics and builds nothing when init wrote no config', async () => {
    discovery.failure = new ConfigFileNotFoundException('/checkout');
    core.initOutcome = {
      ...core.initOutcome,
      configPath: null,
      workspaceFilePath: null,
      isFailing: true,
      diagnostics: [{ ...noteOfBuild, code: 'OAS/Invalid', severity: DiagnosticSeverity.fatal }],
    };

    const outcome = await service.run(guessInputs(), {});

    expect(core.requests).toEqual([]);
    expect(outcome).toEqual({
      diagnostics: [expect.objectContaining({ code: 'OAS/Invalid' })],
      error: null,
    });
  });

  it('does not discover or run init when guess_config is unset', async () => {
    discovery.failure = new ConfigFileNotFoundException('/checkout');

    const outcome = await service.run(createInputs(), {});

    expect(core.initRequests).toEqual([]);
    expect(outcome.diagnostics).toEqual([]);
  });
});
