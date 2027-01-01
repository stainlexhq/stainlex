import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostedServiceActionInputs } from '@stainlex/repo';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import {
  actionTag,
  publishedRepositoryUrl,
  shippedFileHeader,
} from '../../tools/published-action.mjs';
import { honouredActionInputs } from '../constants/action-inputs.constant.js';
import { ActionMode } from '../enums/action-mode.enum.js';
import { ActionInputService } from './action-input.service.js';

/**
 * M6b task 594: the GitLab CI template the metadata generator writes to
 * `dist/gitlab/stainlex.gitlab-ci.yml`.
 */

const generator = fileURLToPath(
  new URL('../../tools/generate-action-metadata.mjs', import.meta.url),
);

/** The modes the template has a job for: those whose runner exists. Merge (590) and release (591) do not yet. */
const templatedModes = [ActionMode.preview, ActionMode.build];

/** A GitLab job as the template declares it. */
interface IJob {
  script: string[];
  rules: Array<{ if: string }>;
  variables?: Record<string, string>;
  artifacts?: { paths: string[]; when: string };
}

/** The template's document: `variables` and the jobs, which are every other top-level key. */
type ITemplate = Record<string, IJob> & { variables: Record<string, string> };

describe('the GitLab CI template', () => {
  let root = '';
  let text = '';
  let template: ITemplate;
  let jobs: Array<[string, IJob]>;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-594-template-'));
    const outcome = spawnSync(process.execPath, [generator, '--out', root], { encoding: 'utf8' });
    expect(outcome.status).toBe(0);
    text = readFileSync(join(root, 'gitlab', 'stainlex.gitlab-ci.yml'), 'utf8');
    template = parse(text) as ITemplate;
    jobs = Object.entries(template).filter(([name]) => name !== 'variables') as Array<
      [string, IJob]
    >;
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('is LF-only, generated, and checked by --check', () => {
    expect(text).not.toContain('\r');
    expect(text.startsWith(`${shippedFileHeader}\n`)).toBe(true);
    expect(spawnSync(process.execPath, [generator, '--out', root, '--check']).status).toBe(0);
  });

  it('has one job per mode that has a runner, each running that mode’s entry file', () => {
    const modes = jobs.map(
      ([, job]) => /\/(\w+)\/index\.mjs"?$/.exec(job.script.at(-1) ?? '')?.[1],
    );

    expect(modes).toEqual(templatedModes);
    modes.forEach((mode) => {
      const entryPath = join('/action', 'dist', mode ?? '', 'index.mjs');
      expect(new ActionInputService().resolveMode(entryPath)).toBe(mode);
    });
  });

  // M6 task 596, carry 1: the runner has no node_modules beside the action.
  it('installs the pinned check toolchain and names it before each job runs its entry file', () => {
    const toolchainDirectory = ['$', '{TMPDIR:-/tmp}/stainlex-toolchain'].join('');
    jobs.forEach(([, job]) => {
      const [install, name] = job.script.slice(0, 2);

      expect(
        install?.startsWith(
          `npm install --ignore-scripts --no-audit --no-fund --prefix "${toolchainDirectory}" typescript@`,
        ),
      ).toBe(true);
      expect(install).toContain(' @stoplight/prism-cli@5.16.0');
      expect(name).toBe(
        `export STAINLEX_TOOLCHAIN_NODE_MODULES="${toolchainDirectory}/node_modules"`,
      );
    });
  });

  it('clones the published action at its release tag in each job, and the SDK repository where the build commits', () => {
    jobs.forEach(([, job]) => {
      const clone = job.script.find((line) => line.includes(publishedRepositoryUrl));
      expect(clone).toContain(` --branch ${actionTag} `);
    });
    expect(template['stainlex-build']?.script).toContain(
      'git clone --quiet "$STAINLEX_SDK_URL" "$STAINLEX_SDK_PATH"',
    );
  });

  it('declares no merge, release or sync job, and says that the last two run on GitHub only', () => {
    expect(text).not.toMatch(/\/(merge|release|sync)\/index\.mjs/);
    expect(text).toContain('Releases and the spec sync run on GitHub only.');
  });

  it('names only STAINLEX_-prefixed upper-case variables that are declared inputs, plus GitLab’s own and the action path', () => {
    const declared = honouredActionInputs.map(({ name }) => `STAINLEX_${name.toUpperCase()}`);
    const own = ['STAINLEX_SDK_URL', 'STAINLEX_SDK_PATH', 'GIT_DEPTH'];
    const named = [
      ...Object.keys(template.variables),
      ...jobs.flatMap(([, job]) => Object.keys(job.variables ?? {})),
    ];

    expect(named.filter((name) => !declared.includes(name) && !own.includes(name))).toEqual([]);
    expect(Object.keys(template.variables)).toEqual(
      expect.arrayContaining([
        'STAINLEX_OAS_PATH',
        'STAINLEX_CONFIG_PATH',
        'STAINLEX_FAIL_ON',
        'STAINLEX_MAKE_COMMENT',
        'STAINLEX_OUTPUT_DIR',
      ]),
    );
  });

  it('leaves every input variable empty, so an untouched template sets nothing and raises no Note', () => {
    expect(Object.values(template.variables).every((value) => value === '')).toBe(true);
  });

  it('does not declare the hosted-service inputs, the sync-only SPEC_URL or the GitHub token', () => {
    const names = Object.keys(template.variables);

    hostedServiceActionInputs.forEach((name) => {
      expect(names).not.toContain(`STAINLEX_${name.toUpperCase()}`);
    });
    expect(names).not.toContain('STAINLEX_SPEC_URL');
    expect(names).not.toContain('STAINLEX_GITHUB_TOKEN');
  });

  it('runs preview on merge request pipelines only, with full history and its output kept as an artefact', () => {
    const preview = template['stainlex-preview'];

    expect(preview?.rules.map(({ if: condition }) => condition)).toEqual([
      '$CI_PIPELINE_SOURCE == "merge_request_event"',
    ]);
    expect(preview?.variables?.GIT_DEPTH).toBe('0');
    expect(preview?.script.join('\n')).toContain('CI_MERGE_REQUEST_TARGET_BRANCH_NAME');
    expect(preview?.artifacts?.paths).toEqual([
      `${preview?.variables?.STAINLEX_OUTPUT_DIR ?? ''}/`,
    ]);
    expect(preview?.artifacts?.when).toBe('always');
  });

  it('runs build on the default branch only', () => {
    expect(template['stainlex-build']?.rules.map(({ if: condition }) => condition)).toEqual([
      '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH',
    ]);
  });
});
