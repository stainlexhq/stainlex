import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  DiagnosticsDeltaService,
  type DiffBuildFailedException,
  DiffReportService,
  EnvService,
  type IBuildRequest,
  type IDiffOutcome,
  type IDiffRequest,
  type IStainlexCore,
  type IWorkspaceStatus,
  ToolchainService,
} from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { CommitMessageService } from '@stainlex/release';
import { GeneratedBranchService, GitBranchService, GitRepositoryService } from '@stainlex/repo';
import { expect } from 'vitest';

import type { IArtefactPackOutcome } from '../interfaces/i-artefact-pack-outcome.js';
import type { IArtefactPackRequest } from '../interfaces/i-artefact-pack-request.js';
import { ActionInputService } from './action-input.service.js';
import { ArtefactPackService } from './artefact-pack.service.js';
import { CommitMessageBlockService } from './commit-message-block.service.js';
import { GitlabPreviewNoteService } from './gitlab-preview-note.service.js';
import { PreviewCommentRendererService } from './preview-comment-renderer.service.js';
import { PreviewCommentService } from './preview-comment.service.js';
import { PreviewModeService } from './preview-mode.service.js';

const runner = new ChildProcessService(new EnvService(), childProcessKillGraceMs);

/** A pipeline that records the diff request and answers from a fixed workspace and outcome. */
export class StubCore implements Pick<IStainlexCore, 'diff' | 'describeWorkspace'> {
  readonly diffRequests: IDiffRequest[] = [];

  /** What the diff throws, when set: a side that does not build. */
  diffFailure: DiffBuildFailedException | null = null;

  constructor(private readonly status: IWorkspaceStatus) {}

  diff(request: IDiffRequest): Promise<IDiffOutcome> {
    this.diffRequests.push(request);
    if (this.diffFailure !== null) {
      return Promise.reject(this.diffFailure);
    }
    return Promise.resolve({
      base: request.base,
      head: request.head,
      targets: ['go', 'python', 'typescript'].map((target) => ({ target, changes: [] })),
      modelDiff: { addedMethods: [], removedMethods: [], changedMethods: [], changedDefaults: [] },
      baselines: [],
      diagnostics: [],
      acknowledged: [],
      isFailing: false,
      baseBuildDiagnostics: [],
      headBuildDiagnostics: [],
    });
  }

  describeWorkspace(request: IBuildRequest): IWorkspaceStatus {
    expect(request.startDirectory).toBeTruthy();
    return this.status;
  }
}

/** A packer that records each request and packs nothing. */
export class RecordingPacker extends ArtefactPackService {
  readonly requests: IArtefactPackRequest[] = [];

  override pack(request: IArtefactPackRequest): Promise<IArtefactPackOutcome> {
    this.requests.push(request);
    return Promise.resolve({ artefact: null, diagnostics: [] });
  }
}

/**
 * Lays out the fixture workspace under `root`: two SDK clones and one plain output directory, under
 * a workspace root above the start directory.
 *
 * @param root - the scratch directory.
 * @returns a pipeline stub that answers from that workspace.
 */
export function prepareWorkspace(root: string): StubCore {
  for (const target of ['typescript', 'python']) {
    mkdirSync(join(root, 'repository/sdks', target, '.git'), { recursive: true });
  }
  mkdirSync(join(root, 'repository/sdks/go'), { recursive: true });
  return new StubCore({
    workspace: {
      workspaceFilePath: '.stainless/workspace.json',
      configPath: 'stainless.yml',
      specPaths: ['openapi.yml'],
      targetOutputPaths: ['typescript', 'python', 'go'].map((target) => ({
        target,
        outputPath: `sdks/${target}`,
      })),
      generatorVersion: null,
    },
    rootDirectory: join(root, 'repository'),
    diagnostics: [],
  });
}

/** @returns a packer that packs nothing and records each request. */
export function createRecordingPacker(): RecordingPacker {
  return new RecordingPacker({
    childProcessService: runner,
    toolchain: new ToolchainService(new EnvService()),
    gitBranchService: new GitBranchService(runner, 'git'),
    gitRepositoryService: new GitRepositoryService(runner, 'git'),
    generatedBranchService: new GeneratedBranchService(runner, 'git'),
  });
}

/**
 * Wires the preview mode over a stubbed pipeline and packer.
 *
 * @param core - the pipeline stub.
 * @param packer - the packer stub.
 * @param knownRefs - the full refs the checkout has.
 * @returns the mode.
 */
export function createStubbedPreviewMode(
  core: StubCore,
  packer: RecordingPacker,
  knownRefs: readonly string[] = ['refs/heads/main'],
): PreviewModeService {
  const { diagnosticJsonService } = createDiagnosticsModule();
  const diffReportService = new DiffReportService(diagnosticJsonService);
  return new PreviewModeService({
    stainlexCore: core,
    diffReportService,
    previewCommentService: new PreviewCommentService(
      new DiagnosticsDeltaService(diagnosticJsonService),
      diffReportService,
      new CommitMessageService(),
    ),
    artefactPackService: packer,
    actionInputService: new ActionInputService(),
    gitBranchService: {
      findTip: (_repositoryPath, ref) =>
        Promise.resolve(knownRefs.includes(ref) ? 'a'.repeat(40) : null),
    },
    gitlabPreviewNoteService: new GitlabPreviewNoteService(
      new PreviewCommentRendererService(new CommitMessageBlockService()),
    ),
  });
}
