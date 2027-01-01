import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { actionTag, renderActionReference } from '../../tools/published-action.mjs';
import { commentModeInputs, previewCommentAuthor } from '../constants/comment-mode.constant.js';
import { sdkRepoConcurrencyGroupPrefix } from '../constants/build-mode.constant.js';
import {
  previewCommentArtefactName,
  previewCommentWorkflowName,
  previewCommentWorkflowPath,
  previewPackagesArtefactName,
  previewWorkflowName,
  previewWorkflowPath,
} from '../constants/preview-workflow.constant.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { pushWorkflowName, pushWorkflowPath } from '../constants/push-workflow.constant.js';
import type { IWorkflowFile, IWorkflowStep } from '../interfaces/i-workflow-file.js';

/**
 * M6 task 589: the generated workflows. The two of a fork-safe preview: the `pull_request` workflow
 * can only read and holds no secret; the `workflow_run` workflow may write a comment and never
 * checks out or runs the pull request's code, and posts only what the preview uploaded. The push
 * workflow owns every push to the base branch, merged pull request or not, and every event has
 * exactly one owning workflow.
 */

const generator = fileURLToPath(
  new URL('../../tools/generate-action-metadata.mjs', import.meta.url),
);

let distDirectory = '';
let previewText = '';
let preview: IWorkflowFile;
let comment: IWorkflowFile;
let push: IWorkflowFile;

beforeAll(() => {
  distDirectory = mkdtempSync(join(tmpdir(), 'stainlex-589-workflows-'));
  const child = spawnSync(process.execPath, [generator, '--out', distDirectory], {
    encoding: 'utf8',
  });
  expect(child.status, child.stderr).toBe(0);
  previewText = readFileSync(join(distDirectory, previewWorkflowPath), 'utf8');
  preview = parse(previewText) as IWorkflowFile;
  comment = parse(
    readFileSync(join(distDirectory, previewCommentWorkflowPath), 'utf8'),
  ) as IWorkflowFile;
  push = parse(readFileSync(join(distDirectory, pushWorkflowPath), 'utf8')) as IWorkflowFile;
});

afterAll(() => {
  rmSync(distDirectory, { recursive: true, force: true });
});

/**
 * A workflow expression, as GitHub Actions writes one.
 *
 * @param body - what goes between the braces.
 */
function toExpression(body: string): string {
  return `\${{ ${body} }}`;
}

/** Every step of every job. */
function listSteps(workflow: IWorkflowFile): IWorkflowStep[] {
  return Object.values(workflow.jobs).flatMap((job) => job.steps);
}

describe('the generated preview workflow', () => {
  it('runs on pull_request, never pull_request_target, and may only read the contents', () => {
    expect(preview.name).toBe(previewWorkflowName);
    expect(preview.on).toEqual({
      pull_request: { types: ['opened', 'synchronize', 'reopened'] },
    });
    expect(preview.permissions).toEqual({ contents: 'read' });
    Object.values(preview.jobs).forEach((job) => {
      expect(job.permissions).toBeUndefined();
    });
  });

  it('names no secret and passes no token', () => {
    expect(previewText).not.toMatch(/secrets\./);
    expect(previewText).not.toMatch(/github_token|GITHUB_TOKEN/);
    const checkout = listSteps(preview).find(
      ({ uses }) => uses?.startsWith('actions/checkout@') === true,
    );
    expect(checkout?.with?.['persist-credentials']).toBe(false);
  });

  it('uploads the comment document on its own, and the packages, even when the preview failed', () => {
    const uploads = listSteps(preview).filter(
      ({ uses }) => uses?.startsWith('actions/upload-artifact@') === true,
    );

    expect(uploads.map((step) => step.with?.name)).toEqual([
      previewCommentArtefactName,
      previewPackagesArtefactName,
    ]);
    uploads.forEach((step) => {
      expect(step.if).toBe(toExpression('!cancelled()'));
    });
    expect(uploads[0]?.with?.path).toBe('stainlex-preview/preview-comment.json');
  });
});

describe('the generated comment workflow', () => {
  it('runs after the preview workflow completes, and only for a pull_request run', () => {
    expect(comment.name).toBe(previewCommentWorkflowName);
    expect(comment.on).toEqual({
      workflow_run: { workflows: [previewWorkflowName], types: ['completed'] },
    });
    Object.values(comment.jobs).forEach((job) => {
      expect(job.if).toBe(toExpression("github.event.workflow_run.event == 'pull_request'"));
    });
  });

  it('may read the run and write the comment, and nothing else', () => {
    expect(comment.permissions).toEqual({ actions: 'read', 'pull-requests': 'write' });
  });

  it('never checks out or runs code: it probes for the artefact, downloads the document and runs the comment action', () => {
    const steps = listSteps(comment);

    steps.forEach((step) => {
      expect(step.run).toBeUndefined();
      expect(step.uses).not.toMatch(/^actions\/checkout@/);
    });
    expect(steps.map(({ uses }) => uses)).toEqual([
      'actions/github-script@v7',
      'actions/download-artifact@v4',
      renderActionReference('comment'),
    ]);
  });

  it('downloads and posts only when the preview uploaded the comment artefact (none under make_comment: false), and tolerates no failed download', () => {
    const [probe, download, post] = listSteps(comment);
    const script = String(probe?.with?.script);

    expect(probe?.id).toBe('probe');
    expect(script).toContain('github.rest.actions.listWorkflowRunArtifacts(');
    expect(script).toContain('run_id: context.payload.workflow_run.id,');
    expect(script).toContain(`name: ${JSON.stringify(previewCommentArtefactName)},`);
    expect(script).toContain("core.setOutput('uploaded', String(data.total_count > 0));");
    expect(script).not.toContain('${{');
    [download, post].forEach((step) => {
      expect(step?.if).toBe(toExpression("steps.probe.outputs.uploaded == 'true'"));
      expect(Object.keys(step ?? {})).not.toContain('continue-on-error');
    });
  });

  it('downloads only the comment artefact of the run that completed, and hands the action its directory', () => {
    const [, download, post] = listSteps(comment);

    expect(download?.with).toEqual({
      name: previewCommentArtefactName,
      path: `${toExpression('runner.temp')}/${previewCommentArtefactName}`,
      'run-id': toExpression('github.event.workflow_run.id'),
      'github-token': toExpression('secrets.GITHUB_TOKEN'),
    });
    expect(post?.with).toEqual({
      output_dir: download?.with?.path,
      github_token: toExpression('secrets.GITHUB_TOKEN'),
      preview_comment_author: previewCommentAuthor,
    });
    expect(Object.keys(post?.with ?? {}).every((key) => commentModeInputs.includes(key))).toBe(
      true,
    );
  });
});

describe('the generated push workflow', () => {
  it('runs on a push to the base branch, the branch input’s default', () => {
    expect(push.name).toBe(pushWorkflowName);
    expect(push.on).toEqual({ push: { branches: ['main'] } });
    Object.values(push.jobs).forEach((job) => {
      expect(job.if).toBeUndefined();
    });
  });

  it('may push the build and read the comment, and nothing else', () => {
    expect(push.permissions).toEqual({ contents: 'write', 'pull-requests': 'read' });
  });

  it('queues every run for one SDK repository and branch (queue: max), never cancelling one in progress', () => {
    expect(push.concurrency).toEqual({
      group: `${sdkRepoConcurrencyGroupPrefix}/your-org/your-sdk/${toExpression('github.ref_name')}`,
      'cancel-in-progress': false,
      queue: 'max',
    });
  });

  it('checks out the SDK repository at the output path with every branch, with the token of the user', () => {
    const checkouts = listSteps(push).filter(({ uses }) => uses === 'actions/checkout@v4');

    expect(checkouts).toHaveLength(2);
    expect(checkouts[1]?.with).toEqual({
      repository: 'your-org/your-sdk',
      path: 'out/typescript',
      'fetch-depth': '0',
      token: toExpression('secrets.STAINLEX_SDK_TOKEN'),
    });
  });

  it('checks out the pushed commit with its first parent, installs the check toolchain, then runs the push action', () => {
    const steps = listSteps(push);
    const [checkout] = steps;
    const [install, run] = steps.slice(-2);

    expect(checkout?.uses).toBe('actions/checkout@v4');
    expect(checkout?.with?.ref).toBeUndefined();
    expect(Number(checkout?.with?.['fetch-depth'])).toBeGreaterThanOrEqual(2);
    expect(install?.run).toContain('npm install');
    expect(run?.uses).toBe(renderActionReference('push'));
    expect(run?.with).toEqual({
      github_token: toExpression('secrets.GITHUB_TOKEN'),
      preview_comment_author: previewCommentAuthor,
    });
  });
});

describe('the generated workflows together', () => {
  /** Every file for a user's repository: the GitHub workflows and the GitLab template. */
  const listShippedFiles = (): Array<[string, string]> =>
    ['workflows', 'gitlab'].flatMap((folder) =>
      readdirSync(join(distDirectory, folder)).map((name): [string, string] => [
        name,
        readFileSync(join(distDirectory, folder, name), 'utf8'),
      ]),
    );

  it('name the published action at the tag of this release, and leave no placeholder for it', () => {
    const files = listShippedFiles();

    expect(files.length).toBeGreaterThanOrEqual(9);
    for (const [name, text] of files) {
      // `<owner>` or `{{tag}}`. STAINLEX_<NAME> and `v<version>` explain a form, in a comment.
      const values = text.replaceAll(/^\s*#.*$/gmu, '');
      expect(values, name).not.toMatch(/<[a-z][a-z-]*>|(?<!\$)\{\{/iu);
      expect(text, name).toContain(actionTag);
      const references = [...values.matchAll(/stainlexhq\/stainlex\/[^\s"]*/gu)].map(
        ([use]) => use,
      );
      references.forEach((use) => {
        expect(use, name).toMatch(
          new RegExp(`/(?:${Object.values(ActionMode).join('|')})@${actionTag}$`, 'u'),
        );
      });
    }
  });

  it('explain in their header each value the user has to put in', () => {
    for (const [name, text] of listShippedFiles()) {
      const comments = [...text.matchAll(/^\s*#.*$/gmu)].join('\n');
      const examples = new Set(
        text.replaceAll(/^\s*#.*$/gmu, '').match(/your-(?:org|group)\/[\w-]+/gu),
      );
      const secrets = new Set(text.match(/STAINLEX_[A-Z]+_TOKEN/gu));
      examples.forEach((example) => {
        const isExplained =
          comments.includes(example) || /SDK_URL|put its repository here/u.test(comments);
        expect(isExplained, `${name}: ${example}`).toBe(true);
      });
      secrets.forEach((secret) => {
        expect(comments, name).toContain(secret);
      });
    }
  });

  it('hold no remark that is for the people who write stainlex', () => {
    for (const [name, text] of listShippedFiles()) {
      expect(text, name).not.toMatch(
        /UNCONFIRMED|\b[FDM]\d{2,3}\b|\b[Tt]ask \d|\bON-\d|pinned read|coordinator|apps\/action/u,
      );
    }
  });

  // M6 task 596, carry 1: a runner has no node_modules beside the action, so each job whose mode runs
  // the TypeScript lint or test step installs the toolchain, at the lockfile's versions, and names it.
  it('install the pinned check toolchain right before the preview and push actions, and the comment job installs nothing', () => {
    const lockfile = readFileSync(new URL('../../../../pnpm-lock.yaml', import.meta.url), 'utf8');
    for (const workflow of [preview, push]) {
      const steps = listSteps(workflow);
      const actionIndex = steps.findIndex(
        ({ uses }) => uses?.startsWith('stainlexhq/stainlex/') === true,
      );
      const install = steps[actionIndex - 1]?.run ?? '';

      expect(install).toMatch(
        /^npm install --ignore-scripts --no-audit --no-fund --prefix "\$RUNNER_TEMP\/stainlex-toolchain" /,
      );
      expect(install).toContain(
        'echo "STAINLEX_TOOLCHAIN_NODE_MODULES=$RUNNER_TEMP/stainlex-toolchain/node_modules" >> "$GITHUB_ENV"',
      );
      for (const specifier of [
        'typescript@5.',
        'jest@29.7.0',
        'ts-jest@29.4.15',
        '@stoplight/prism-cli@5.16.0',
      ]) {
        expect(install).toContain(` ${specifier}`);
      }
      expect(lockfile).toContain(/ typescript@(\S+)/.exec(install)?.[1] ?? 'missing');
    }
    expect(listSteps(comment).some(({ run }) => run !== undefined)).toBe(false);
  });

  it('set up uv, Python and Go for the preview and the push, as the release workflows do, and not for the comment', () => {
    for (const workflow of [preview, push]) {
      const steps = listSteps(workflow);
      const used = steps.map(({ uses }) => uses?.replace(/@.*$/u, ''));

      expect(used).toContain('astral-sh/setup-uv');
      expect(used).toContain('actions/setup-go');
      expect(steps.some(({ run }) => run?.includes('uv python install') === true)).toBe(true);
    }
    expect(listSteps(comment).some(({ uses }) => uses?.includes('setup-') === true)).toBe(false);
  });

  it('name the same preview_comment_author in the comment workflow that writes the comment and the push workflow that trusts it', () => {
    const [, , post] = listSteps(comment);
    const run = listSteps(push).at(-1);

    expect(post?.with?.preview_comment_author).toBe(previewCommentAuthor);
    expect(run?.with?.preview_comment_author).toBe(post?.with?.preview_comment_author);
  });

  it('give each event exactly one owning workflow: one owns the push, and no merge runs on a closed pull request', () => {
    const owners = [preview, comment, push].flatMap((workflow) =>
      Object.entries(workflow.on).flatMap(([event, trigger]) =>
        (trigger?.types ?? ['*']).map((type) => `${event}:${type}`),
      ),
    );

    expect(new Set(owners).size).toBe(owners.length);
    expect(owners.filter((owner) => owner.startsWith('push:'))).toEqual(['push:*']);
    expect(owners).not.toContain('pull_request:closed');
    expect(owners.some((owner) => owner.startsWith('pull_request_target'))).toBe(false);
  });
});
