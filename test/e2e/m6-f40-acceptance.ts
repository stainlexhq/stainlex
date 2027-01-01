import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { IDiagnostic } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { previewCommentAuthor } from '../../apps/action/src/constants/comment-mode.constant.js';
import { previewCommentFileName } from '../../apps/action/src/constants/preview-comment.constant.js';
import {
  previewCommentWorkflowPath,
  previewWorkflowPath,
} from '../../apps/action/src/constants/preview-workflow.constant.js';
import { pushWorkflowPath } from '../../apps/action/src/constants/push-workflow.constant.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { testTimeoutMs } from './e2e-support.js';
import type { IF40ActionRun } from './interfaces/i-f40-action-run.js';
import type { IF40Language } from './interfaces/i-f40-language.js';
import type { IF40WorkflowRun } from './interfaces/i-f40-workflow-run.js';
import type { IF40Workspace } from './interfaces/i-f40-workspace.js';
import {
  addEndpointBranch,
  git,
  prepareF40Workspace,
  runReleasedMode,
  warningBranch,
  writeEvent,
} from './m6-f40-action-support.js';
import {
  botToken,
  createPreviewVariables,
  editComment,
  openPull,
  postPreviewComment,
  repositoryName,
  repositoryOwner,
  runComment,
  writeWorkflowRunEvent,
} from './m6-f40-forge-support.js';
import { F40WorkflowRunner } from './m6-f40-workflow-runner.js';

/** The Stainless preview job's inputs, unchanged (F40's list; the upstream example's exact set is UNCONFIRMED). */
const stainlessPreviewInputs: Readonly<Record<string, string>> = {
  INPUT_STAINLESS_API_KEY: 'unused-key',
  INPUT_ORG: 'acme',
  INPUT_PROJECT: 'acme',
  INPUT_OAS_PATH: 'openapi.yml',
  INPUT_CONFIG_PATH: 'stainlex.yml',
  INPUT_GITHUB_TOKEN: botToken,
  INPUT_MAKE_COMMENT: 'true',
  INPUT_MULTIPLE_COMMIT_MESSAGES: 'true',
  INPUT_FAIL_ON: 'error',
};

/**
 * Reads a run's diagnostics from its standard output, failing with everything it printed.
 *
 * @param run - a run of the released action.
 * @returns its diagnostics.
 */
export function readDiagnostics(run: IF40ActionRun): IDiagnostic[] {
  expect(run.stdout.trim().startsWith('['), `${run.stdout}\n${run.stderr}`).toBe(true);
  return JSON.parse(run.stdout) as IDiagnostic[];
}

/**
 * Checks that a generated workflow ran the action once and that it passed, else shows its output.
 *
 * @param run - the workflow's run.
 */
export function expectPassed({ actions }: IF40WorkflowRun): void {
  const output = actions.map(({ stdout, stderr }) => `${stdout}\n${stderr}`).join('\n');
  expect(
    actions.map(({ exitCode }) => exitCode),
    output,
  ).toEqual([0]);
}

/**
 * Describes F40's acceptance 1 to 5 for one language, through the released action on local
 * repositories and the scripted GitHub API. One description, so every language is held to the same
 * lines: `m6-f40-action` runs it for TypeScript, `m6-f40-python-go` for Python and Go.
 *
 * Order: tests 1 and 2 read the one preview `beforeAll` runs (a second preview would add a minute),
 * and test 5 merges the endpoint branch into `main`, so it runs last; every test opens its own pull
 * request and posts its own comment.
 *
 * @param language - the SDK's language.
 */
export function describeF40Acceptance(language: IF40Language): void {
  describe(`F40 acceptance through the released action: ${language.target}`, () => {
    let workspace: IF40Workspace;
    let api: IScriptedGithubApi;
    let previewDirectory = '';
    let firstPreview: IF40ActionRun;

    const previewVariables = (branch: string, headOwner: string): Record<string, string> =>
      createPreviewVariables(workspace, api, branch, headOwner);

    beforeAll(async () => {
      workspace = prepareF40Workspace(language);
      api = await startScriptedGithubApi();
      api.authenticateAs(botToken, previewCommentAuthor);
      api.trackBranchTips((branch) => git(workspace.api, ['rev-parse', branch]));
      const variables = previewVariables(addEndpointBranch, repositoryOwner);
      previewDirectory = variables.INPUT_OUTPUT_DIR ?? '';
      firstPreview = await runReleasedMode(workspace, 'preview', {
        ...variables,
        ...stainlessPreviewInputs,
      });
    }, testTimeoutMs);

    afterAll(async () => {
      await api.stop();
      rmSync(workspace.root, { recursive: true, force: true });
    }, testTimeoutMs);

    // Through the two workflow files a user copies, so the line holds for them as they are written.
    it(
      'f40-acceptance-1: one comment with success, one new method, no break, and an artefact that installs',
      async () => {
        const workflows = new F40WorkflowRunner(workspace, api);
        const pull = await openPull(api, repositoryOwner);
        const {
          GITHUB_EVENT_PATH = '',
          GITHUB_BASE_REF = '',
          GITHUB_HEAD_REF = '',
        } = previewVariables(addEndpointBranch, repositoryOwner);
        const commit = git(workspace.api, ['rev-parse', addEndpointBranch]);
        const repository = [`${repositoryOwner}/${repositoryName}`, workspace.api] as const;
        const preview = await workflows.run(previewWorkflowPath, {
          eventPath: GITHUB_EVENT_PATH,
          repository,
          commit,
          values: {},
          variables: { GITHUB_BASE_REF, GITHUB_HEAD_REF },
        });
        const comment = await workflows.run(previewCommentWorkflowPath, {
          eventPath: writeWorkflowRunEvent(workspace, repositoryOwner),
          repository,
          commit,
          values: {},
          variables: {},
        });
        expectPassed(preview);
        expectPassed(comment);
        expect(preview.usedActions).toEqual(expect.arrayContaining([...language.setupActions]));

        const comments = api.listComments(repositoryOwner, repositoryName, pull);
        expect(comments).toHaveLength(1);
        const body = comments[0]?.body ?? '';
        expect(comments[0]?.user.login).toBe(previewCommentAuthor);
        expect(body).toContain('Introduced: 0. Fixed: 0.');
        // One new method in the model diff; every surface change it makes to the SDK is additive.
        const sdkDiff = (/## SDK diff\n([\s\S]*?)\n\n/.exec(body)?.[1] ?? '').split('\n');
        const addedMethods = sdkDiff.filter((line) => line.startsWith('- added `'));
        const surfaceChanges = sdkDiff.filter((line) =>
          line.startsWith(`- \`${language.target}\` `),
        );
        expect(addedMethods).toEqual(['- added `cards.delete`']);
        expect(surfaceChanges.length).toBeGreaterThan(0);
        expect(surfaceChanges.every((line) => line.endsWith(': additive'))).toBe(true);
        expect(addedMethods.length + surfaceChanges.length).toBe(sdkDiff.length);
        expect(body).toContain('The diff passes.\nAcknowledged breaks: 0.');
        const artefact = language.artefactLine.exec(body);
        expect(artefact, body).not.toBeNull();
        const installed = language.install(
          workspace.root,
          join(workflows.packagesDirectory, (artefact?.[1] ?? '').replace('artefacts/', '')),
        );
        expect(installed.exitCode, `${installed.stdout}\n${installed.stderr}`).toBe(0);
        expect(installed.stdout.trim()).toBe('acme');
      },
      testTimeoutMs,
    );

    // `github_token` is the upload action's token for its own comment; stainlex's preview posts none
    // (the comment workflow does), so the input is ignored with its Note. F40 acceptance 2 asks for a
    // working preview and a Note per ignored input, not a comment from this job (coordinator ruling).
    it('f40-acceptance-2: the Stainless input set, unchanged, gives a working preview and one Note per ignored input', () => {
      expect(firstPreview.exitCode, firstPreview.stderr).toBe(0);
      expect(readFileSync(join(previewDirectory, previewCommentFileName), 'utf8')).toContain(
        '"headRef": "add-endpoint"',
      );
      const notes = readDiagnostics(firstPreview).map(({ code, message }) => `${code} ${message}`);
      expect(notes.filter((note) => note.startsWith('Migration/HostedServiceKey'))).toEqual(
        ['stainless_api_key', 'org', 'project'].map(
          (name) =>
            `Migration/HostedServiceKey \`${name}\` is accepted and ignored: stainlex runs in your CI and has no hosted service.`,
        ),
      );
      expect(notes.filter((note) => note.startsWith('Action/InputNotUsed'))).toHaveLength(1);
      expect(notes.find((note) => note.startsWith('Action/InputNotUsed'))).toContain(
        'github_token',
      );
      expect(notes).toHaveLength(4);
    });

    it(
      'f40-acceptance-3: fail_on warning fails a pull request that introduces a Warning, and never does not',
      async () => {
        const failing = await runReleasedMode(workspace, 'preview', {
          ...previewVariables(warningBranch, repositoryOwner),
          INPUT_FAIL_ON: 'warning',
        });
        expect(failing.exitCode, failing.stderr).toBe(1);
        expect(readDiagnostics(failing).map(({ code, severity }) => `${code} ${severity}`)).toEqual(
          ['Parameter/MissingSchema warning'],
        );
        const passing = await runReleasedMode(workspace, 'preview', {
          ...previewVariables(warningBranch, repositoryOwner),
          INPUT_FAIL_ON: 'never',
        });
        expect(passing.exitCode, passing.stderr).toBe(0);
        expect(readDiagnostics(passing).map(({ code }) => code)).toEqual([
          'Parameter/MissingSchema',
        ]);
      },
      // Two previews, each with a limit of its own.
      testTimeoutMs * 2,
    );

    it(
      'f40-acceptance-4: a fork pull request is commented, and its preview makes no forge request and holds no token',
      async () => {
        const before = api.listRecordedRequests().length;
        // The migrated workflow's inputs, `github_token` among them: even holding a token, the
        // unprivileged preview never calls the forge.
        const variables = previewVariables(addEndpointBranch, 'fork');
        const preview = await runReleasedMode(workspace, 'preview', {
          ...variables,
          ...stainlessPreviewInputs,
        });
        expect(preview.exitCode, `${preview.stdout}\n${preview.stderr}`).toBe(0);
        expect(api.listRecordedRequests().slice(before)).toEqual([]);
        // The reporter's order: by severity, then by code.
        expect(readDiagnostics(preview).map(({ code }) => code)).toEqual([
          'Action/ForkPreviewReadOnly',
          'Action/InputNotUsed',
          'Migration/HostedServiceKey',
          'Migration/HostedServiceKey',
          'Migration/HostedServiceKey',
        ]);
        const pull = await openPull(api, 'fork');
        const comment = await runComment(workspace, api, 'fork', variables.INPUT_OUTPUT_DIR ?? '');
        expect(comment.exitCode, comment.stderr).toBe(0);
        expect(api.listComments(repositoryOwner, repositoryName, pull)).toHaveLength(1);
      },
      testTimeoutMs,
    );

    it(
      'f40-acceptance-5: after the merge, generated and next receive the commit message as edited in the comment',
      async () => {
        const pull = await openPull(api, repositoryOwner);
        const commentId = await postPreviewComment(api, pull, previewDirectory);
        const edited = 'feat(api): add cards.delete, as a person edited it';
        await editComment(api, commentId, 'feat(api): api update', edited);
        git(workspace.api, ['checkout', '--quiet', 'main']);
        git(workspace.api, ['merge', '--quiet', '--no-ff', addEndpointBranch, '-m', 'Merge']);
        const mergeCommit = git(workspace.api, ['rev-parse', 'HEAD']);
        api.mergePull(repositoryOwner, repositoryName, pull, mergeCommit);
        const branchTip = git(workspace.api, ['rev-parse', addEndpointBranch]);
        const eventPath = writeEvent(workspace.root, 'push', {
          ref: 'refs/heads/main',
          after: mergeCommit,
          commits: [{ id: branchTip }, { id: mergeCommit }],
        });
        const pushVariables = {
          GITHUB_WORKSPACE: workspace.api,
          GITHUB_REPOSITORY: `${repositoryOwner}/${repositoryName}`,
          GITHUB_API_URL: api.origin,
          GITHUB_EVENT_PATH: eventPath,
          INPUT_GITHUB_TOKEN: botToken,
        };
        // The merge runs the SDK's tests: given a toolchain with no test tool, it stops at the test
        // step, after the lint step passed, and pushes nothing.
        if (language.missingTestTool !== null) {
          const branchesBefore = git(workspace.sdkRemote, ['rev-parse', 'generated', 'next']);
          const withoutTool = await runReleasedMode(workspace, 'push', {
            ...pushVariables,
            ...language.missingTestTool.createVariables(workspace.root),
          });
          expect(withoutTool.exitCode).toBe(1);
          expect(withoutTool.stderr).toMatch(language.missingTestTool.message);
          expect(git(workspace.sdkRemote, ['rev-parse', 'generated', 'next'])).toBe(branchesBefore);
        }

        const push = await new F40WorkflowRunner(workspace, api).run(pushWorkflowPath, {
          eventPath,
          repository: [`${repositoryOwner}/${repositoryName}`, workspace.api],
          commit: mergeCommit,
          values: {
            'your-org/your-sdk': 'acme/acme-sdk',
            'out/typescript': `out/${language.target}`,
          },
          variables: {},
        });

        expectPassed(push);
        expect(push.usedActions).toEqual(expect.arrayContaining([...language.setupActions]));
        for (const branch of ['generated', 'next']) {
          expect(git(workspace.sdkRemote, ['log', '-1', '--format=%s', branch])).toBe(edited);
        }
        const [customPath, customContent] = language.customFile;
        expect(git(workspace.sdkRemote, ['show', `next:${customPath}`])).toBe(customContent.trim());
      },
      testTimeoutMs,
    );
  });
}
