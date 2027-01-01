import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GithubGitHost } from '@stainlex/repo';

import { previewCommentFileName } from '../../apps/action/src/constants/preview-comment.constant.js';
import type { IPreviewComment } from '../../apps/action/src/interfaces/i-preview-comment.js';
import { CommitMessageBlockService } from '../../apps/action/src/services/commit-message-block.service.js';
import { PreviewCommentRendererService } from '../../apps/action/src/services/preview-comment-renderer.service.js';
import type {
  IGithubPull,
  IScriptedGithubApi,
} from '../support/interfaces/i-scripted-github-api.js';
import type { IF40ActionRun } from './interfaces/i-f40-action-run.js';
import type { IF40Workspace } from './interfaces/i-f40-workspace.js';
import { addEndpointBranch, git, runReleasedMode, writeEvent } from './m6-f40-action-support.js';

/**
 * The F40 acceptance's side of the scripted forge (M6 task 596): the repository the action runs in,
 * the workflow token the comment and push jobs pass, opening the pull request, and running the
 * privileged comment job.
 */

/** The repository's owner on the scripted forge. */
export const repositoryOwner = 'o';

/** The repository's name on the scripted forge. */
export const repositoryName = 'r';

/** The token the comment and push jobs pass, which the forge attributes to the workflow's bot. */
export const botToken = 'workflow-token';

/**
 * Finds the open pull request from `headOwner`'s copy of the endpoint branch, or opens it: the forge,
 * like GitHub, refuses a second open pull request from one head, so a test that runs alone opens it
 * and one that runs after another reuses it.
 *
 * @returns its number.
 */
export async function openPull(api: IScriptedGithubApi, headOwner: string): Promise<number> {
  const label = `${headOwner}:${addEndpointBranch}`;
  const existing = api
    .listPulls(repositoryOwner, repositoryName)
    .find(({ head, state }) => head.label === label && state === 'open');
  if (existing !== undefined) {
    return existing.number;
  }
  const response = await fetch(`${api.origin}/repos/${repositoryOwner}/${repositoryName}/pulls`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: 'Add cards.delete',
      head: label,
      base: 'main',
    }),
  });
  return ((await response.json()) as IGithubPull).number;
}

/**
 * Checks out a pull request's branch and makes the variables its `pull_request` run gets.
 *
 * @param branch - the head branch.
 * @param headOwner - the owner of the repository the pull request comes from: a fork, or the base's.
 * @returns the runner's variables, with a fresh output directory for the preview.
 */
export function createPreviewVariables(
  workspace: IF40Workspace,
  api: IScriptedGithubApi,
  branch: string,
  headOwner: string,
): Record<string, string> {
  git(workspace.api, ['checkout', '--quiet', branch]);
  const eventPath = writeEvent(workspace.root, 'pull-request', {
    pull_request: {
      head: { repo: { full_name: `${headOwner}/${repositoryName}` } },
      base: { repo: { full_name: `${repositoryOwner}/${repositoryName}` } },
    },
  });
  return {
    GITHUB_WORKSPACE: workspace.api,
    GITHUB_REPOSITORY: `${repositoryOwner}/${repositoryName}`,
    GITHUB_API_URL: api.origin,
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_BASE_REF: 'main',
    GITHUB_HEAD_REF: branch,
    INPUT_OUTPUT_DIR: mkdtempSync(join(workspace.root, 'preview-')),
  };
}

/**
 * Writes the event that starts the comment workflow once a preview run on `headOwner`'s endpoint
 * branch has completed.
 *
 * @returns the event file's path.
 */
export function writeWorkflowRunEvent(workspace: IF40Workspace, headOwner: string): string {
  return writeEvent(workspace.root, 'workflow-run', {
    workflow_run: {
      event: 'pull_request',
      head_branch: addEndpointBranch,
      head_sha: git(workspace.api, ['rev-parse', addEndpointBranch]),
      head_repository: { full_name: `${headOwner}/${repositoryName}`, owner: { login: headOwner } },
    },
  });
}

/**
 * Runs the privileged comment job for a completed preview run on `headOwner`'s endpoint branch.
 *
 * @param documentDirectory - where the preview wrote its comment document.
 * @returns how the released `comment` sub-action ended.
 */
export function runComment(
  workspace: IF40Workspace,
  api: IScriptedGithubApi,
  headOwner: string,
  documentDirectory: string,
): Promise<IF40ActionRun> {
  const eventPath = writeWorkflowRunEvent(workspace, headOwner);
  return runReleasedMode(workspace, 'comment', {
    GITHUB_REPOSITORY: `${repositoryOwner}/${repositoryName}`,
    GITHUB_API_URL: api.origin,
    GITHUB_EVENT_PATH: eventPath,
    INPUT_OUTPUT_DIR: documentDirectory,
    INPUT_GITHUB_TOKEN: botToken,
  });
}

/**
 * Posts a preview document's comment on a pull request as the workflow's bot, exactly as the
 * `comment` sub-action renders it, so a test can start from a posted comment without depending on
 * another test's run.
 *
 * @param documentDirectory - where a preview wrote its comment document.
 * @returns the comment's id.
 */
export async function postPreviewComment(
  api: IScriptedGithubApi,
  pull: number,
  documentDirectory: string,
): Promise<number> {
  const document = JSON.parse(
    readFileSync(join(documentDirectory, previewCommentFileName), 'utf8'),
  ) as IPreviewComment;
  const host = new GithubGitHost({
    owner: repositoryOwner,
    repository: repositoryName,
    tokenInput: botToken,
    environmentToken: undefined,
    apiBaseUrl: api.origin,
  });
  const renderer = new PreviewCommentRendererService(new CommitMessageBlockService());
  return Number((await renderer.upsert(host, String(pull), document)).id);
}

/**
 * Replaces text in a comment's body as a person editing it on the forge does.
 *
 * @throws Error when the comment is not on the forge, the text is not in it, or the edit is refused,
 *   so a drift in the proposed message fails here rather than as a later subject mismatch.
 */
export async function editComment(
  api: IScriptedGithubApi,
  commentId: number,
  search: string,
  replacement: string,
): Promise<void> {
  const comment = api
    .listPulls(repositoryOwner, repositoryName)
    .flatMap(({ number }) => api.listComments(repositoryOwner, repositoryName, number))
    .find(({ id }) => id === commentId);
  if (comment === undefined) {
    throw new Error(`No comment ${String(commentId)} on the scripted forge.`);
  }
  if (!comment.body.includes(search)) {
    throw new Error(`Comment ${String(commentId)} does not contain '${search}':\n${comment.body}`);
  }
  const response = await fetch(
    `${api.origin}/repos/${repositoryOwner}/${repositoryName}/issues/comments/${String(commentId)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ body: comment.body.replace(search, replacement) }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Editing comment ${String(commentId)} failed with status ${String(response.status)}.`,
    );
  }
}
