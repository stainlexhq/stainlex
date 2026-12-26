import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { pythonGoldenInterpreterVersion } from '@stainlex/surface';

import {
  releaseWorkflowTemplate,
  renderReleaseWorkflow,
} from '../../tools/render-release-workflow.mjs';
import { honouredActionInputs } from '../constants/action-inputs.constant.js';
import { releaseModeInputs } from '../constants/release-mode.constant.js';
import type { IWorkflowTemplate } from '../interfaces/i-workflow-template.js';

const template = readFileSync(
  fileURLToPath(new URL('../../templates/release-workflow.yml', import.meta.url)),
  'utf8',
);
const workflow = parse(template) as IWorkflowTemplate;

describe('the release workflow template', () => {
  it('owns exactly a push to next and the edited and closed pull request actions', () => {
    expect(workflow.on).toEqual({
      push: { branches: ['next'] },
      pull_request: { types: ['edited', 'closed'] },
    });
  });

  it('can write contents and pull requests, and lets only a merged release PR join the publish group, on the job', () => {
    expect(workflow.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
    expect(workflow.concurrency).toBeUndefined();
    const concurrency = workflow.jobs.release?.concurrency;
    expect(concurrency).toMatchObject({ 'cancel-in-progress': false, queue: 'max' });
    const publishCondition = (concurrency?.group ?? '').split("&& 'publish'")[0] ?? '';
    expect(publishCondition).toContain("github.event.action == 'closed'");
    expect(publishCondition).toContain('github.event.pull_request.merged');
    expect(publishCondition).toContain(
      "startsWith(github.event.pull_request.head.ref, 'release-please--branches--')",
    );
    expect(concurrency?.group).toMatch(/^stainlex-release-\$\{\{ .*'publish' \|\| 'update' \}\}$/);
  });

  it("gates pull request runs on the release head branch in this repository, not a fork's, and a merge or a title edit", () => {
    const condition = workflow.jobs.release?.if ?? '';
    expect(condition).toContain(
      "startsWith(github.event.pull_request.head.ref, 'release-please--branches--')",
    );
    expect(condition).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository',
    );
    expect(condition).toContain('github.event.pull_request.merged');
    expect(condition).toContain('github.event.changes.title');
  });

  it('passes only inputs the release mode reads, and its token is not GITHUB_TOKEN', () => {
    const steps = workflow.jobs.release?.steps ?? [];
    const actionStep = steps.find((step) => step.uses?.endsWith('/release@<ref>') === true);
    const keys = Object.keys(actionStep?.with ?? {});
    expect(keys.sort()).toEqual(['config_path', 'github_token']);
    keys.forEach((key) => {
      expect(releaseModeInputs).toContain(key);
      expect(honouredActionInputs.map((input) => input.name)).toContain(key);
    });
    expect(template).not.toContain('secrets.GITHUB_TOKEN');
  });

  it('says which file a CLI copies, and what starts its publish workflow (M10 release review, M6)', () => {
    const comments = template.replaceAll(/\n# ?/gu, ' ');

    expect(comments).toContain('A CLI copies this file');
    expect(comments).toContain("a CLI's runs on the version tag");
  });

  describe("rendered for the SDK's targets", () => {
    /** The steps of the rendered workflow's job, by what each uses or runs. */
    function listSteps(text: string): string[] {
      const rendered = parse(text) as IWorkflowTemplate;
      return (rendered.jobs.release?.steps ?? []).map(
        (step) => step.uses ?? step.run?.split('\n')[0] ?? '',
      );
    }

    it.each([[['typescript']], [['node']], [['typescript', 'java']]])(
      'adds no toolchain step for %j, whose readers need none: the committed template',
      (targets) => {
        const text = renderReleaseWorkflow(targets);

        expect(text).toBe(releaseWorkflowTemplate);
        expect(text).not.toContain('setup-uv');
        expect(text).not.toContain('setup-go');
      },
    );

    it('adds the pinned uv, Python and Go setup before the release step for a TypeScript, Python and Go SDK', () => {
      const steps = listSteps(renderReleaseWorkflow(['go', 'typescript', 'python']));

      expect(steps).toEqual([
        'actions/checkout@v4',
        'actions/checkout@v4',
        'astral-sh/setup-uv@68559e99cc807c1eb7e9238fd43a15bba460eec2',
        `uv python install ${pythonGoldenInterpreterVersion}`,
        'actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e',
        '<owner>/<repository>/release@<ref>',
      ]);
      expect(renderReleaseWorkflow(['python', 'go'])).toContain(
        `STAINLEX_TOOLCHAIN_PYTHON=$(uv python find ${pythonGoldenInterpreterVersion})`,
      );
      expect(renderReleaseWorkflow(['go'])).toContain("go-version: '1.27.3'");
    });

    it('checks the CLI out for its Go SDK, and tells the release mode where (M10 task 833)', () => {
      const text = renderReleaseWorkflow(['cli', 'go']);
      const { steps = [] } = (parse(text) as IWorkflowTemplate).jobs.release ?? {};

      expect(steps.filter(({ uses }) => uses === 'actions/checkout@v4').at(-1)?.with).toEqual({
        repository: '<owner>/<cli-repository>',
        path: '.stainlex-cli',
        'fetch-depth': 0,
        token: `\${{ secrets.STAINLEX_RELEASE_TOKEN }}`,
      });
      // A repository that is empty, misnamed or closed to the token must not stop the SDK's own release.
      expect(steps.filter((step) => step['continue-on-error'] === true)).toEqual([steps.at(-2)]);
      expect(steps.at(-1)?.with).toEqual({
        config_path: '.stainlex-config/stainlex.yml',
        github_token: `\${{ secrets.STAINLEX_RELEASE_TOKEN }}`,
        cli_path: '.stainlex-cli',
      });
      expect(renderReleaseWorkflow(['cli'])).toBe(releaseWorkflowTemplate);
    });
  });
});
