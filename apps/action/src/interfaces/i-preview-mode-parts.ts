import type { DiffReportService, IStainlexCore } from '@stainlex/core';
import type { GitBranchService } from '@stainlex/repo';

import type { ActionInputService } from '../services/action-input.service.js';
import type { ArtefactPackService } from '../services/artefact-pack.service.js';
import type { GitlabPreviewNoteService } from '../services/gitlab-preview-note.service.js';
import type { PreviewCommentService } from '../services/preview-comment.service.js';

/**
 * What the `preview` mode runs on (M6 task 587).
 */
export interface IPreviewModeParts {
  /** Builds and diffs base and head, and discovers the workspace. */
  stainlexCore: Pick<IStainlexCore, 'diff' | 'describeWorkspace'>;
  /** Writes F41's result, the same bytes `stainlex diff --breaking --format json` prints. */
  diffReportService: DiffReportService;
  /** Composes the comment document and each target's commit message. */
  previewCommentService: PreviewCommentService;
  /** Packs each target's artefact. */
  artefactPackService: ArtefactPackService;
  /** Posts the preview's one note on a GitLab merge request (M6b task 594). */
  gitlabPreviewNoteService: GitlabPreviewNoteService;
  /** Tells whether the base branch is a local branch or `origin`'s only. */
  gitBranchService: Pick<GitBranchService, 'findTip'>;
  /** Raises the Notes for set inputs preview mode does not use. */
  actionInputService: ActionInputService;
}
