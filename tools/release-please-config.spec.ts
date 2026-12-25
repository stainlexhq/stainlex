import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { stainlexVersion } from '../packages/core/src/constants/stainlex-version.constant.js';

const repositoryRoot = join(import.meta.dirname, '..');

/**
 * Reads a repository file as text.
 *
 * @param relativePath - the path from the repository root.
 * @returns the file's text.
 */
function readRepositoryFile(relativePath: string): string {
  return readFileSync(join(repositoryRoot, relativePath), 'utf8');
}

/** The options of one package in `release-please-config.json` that the release relies on. */
interface IReleasePleasePackage {
  readonly 'release-type': string;
  readonly 'package-name': string;
  readonly 'include-component-in-tag': boolean;
  readonly draft: boolean;
  readonly 'force-tag-creation': boolean;
  readonly 'bump-minor-pre-major': boolean;
  readonly 'bump-patch-for-minor-pre-major'?: boolean;
  readonly 'extra-files': readonly string[];
}

/** The part of `release-please-config.json` the release relies on. */
interface IReleasePleaseConfig {
  readonly packages: Readonly<Record<string, IReleasePleasePackage>>;
}

/** One step of a workflow job. */
interface IWorkflowStep {
  readonly name?: string;
  readonly id?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly env?: Readonly<Record<string, string>>;
}

/** The part of the release-please workflow the checks read. */
interface IReleasePleaseWorkflow {
  readonly on: { readonly push: { readonly branches: readonly string[] } };
  readonly permissions: Readonly<Record<string, string>>;
  readonly jobs: Readonly<Record<string, { readonly steps: readonly IWorkflowStep[] }>>;
}

const config = JSON.parse(readRepositoryFile('release-please-config.json')) as IReleasePleaseConfig;
const rootPackage = config.packages['.'];
const manifest = JSON.parse(readRepositoryFile('.release-please-manifest.json')) as Record<
  string,
  string
>;
const versionConstantPath = 'packages/core/src/constants/stainlex-version.constant.ts';
const workflowText = readRepositoryFile('.github/workflows/release-please.yml');
const workflow = parse(workflowText) as IReleasePleaseWorkflow;
const workflowSteps = Object.values(workflow.jobs).flatMap((job) => job.steps);
const releasePleaseUses = workflowSteps
  .map((step) => step.uses ?? '')
  .find((uses) => uses.startsWith('googleapis/release-please-action@'));

describe('the release-please configuration', () => {
  it('keeps version.txt, the manifest and stainlexVersion equal', () => {
    expect(readRepositoryFile('version.txt').trim()).toBe(stainlexVersion);
    expect(manifest['.']).toBe(stainlexVersion);
  });

  it('updates the one version constant and the pinned install lines through extra-files', () => {
    expect(rootPackage?.['extra-files']).toEqual([
      versionConstantPath,
      'docs/cli/commands/mcp.md',
      'skills/stainlex/SKILL.md',
    ]);
    const markerLines = readRepositoryFile(versionConstantPath)
      .split('\n')
      .filter((line) => line.startsWith('export ') && line.includes('x-release-please-version'));
    expect(markerLines).toEqual([
      `export const stainlexVersion = '${stainlexVersion}'; // x-release-please-version`,
    ]);
  });

  it('bumps the minor for a feat and the patch for a fix before 1.0', () => {
    expect(rootPackage?.['release-type']).toBe('simple');
    expect(rootPackage?.['bump-minor-pre-major']).toBe(true);
    expect(rootPackage).not.toHaveProperty('bump-patch-for-minor-pre-major');
  });

  it('creates a draft release with a plain v tag', () => {
    expect(rootPackage?.['package-name']).toBe('@stainlex/cli');
    expect(rootPackage?.draft).toBe(true);
    expect(rootPackage?.['force-tag-creation']).toBe(true);
    expect(rootPackage?.['include-component-in-tag']).toBe(false);
  });

  it('runs on push to main with the write permissions it needs, actions included for the dispatches', () => {
    expect(workflow.on.push.branches).toEqual(['main']);
    expect(workflow.permissions).toEqual({
      contents: 'write',
      'pull-requests': 'write',
      actions: 'write',
    });
  });

  it('dispatches the required checks on the release PR branch, never after a release, from the environment only', () => {
    const step = workflowSteps.find(
      (candidate) => candidate.name === 'Run the required checks on the release PR',
    );
    expect(step?.if).toMatch(
      /^\$\{\{ steps\.release\.outputs\.pr != '' && steps\.release\.outputs\.release_created != 'true' \}\}$/u,
    );
    expect(step?.env?.RELEASE_PR).toMatch(/^\$\{\{ steps\.release\.outputs\.pr \}\}$/u);
    expect(step?.run).toContain('gh workflow run ci.yml');
    expect(step?.run).toContain('gh workflow run pr-source-branch.yml');
    expect(step?.run).not.toMatch(/\$\{\{/u);
  });

  it('dispatches a real release on the new tag only when release-please created one', () => {
    const step = workflowSteps.find((candidate) => candidate.name === 'Start the release');
    expect(step?.if).toMatch(/^\$\{\{ steps\.release\.outputs\.release_created == 'true' \}\}$/u);
    expect(step?.env?.TAG_NAME).toMatch(/^\$\{\{ steps\.release\.outputs\.tag_name \}\}$/u);
    expect(step?.run).toContain('gh workflow run release.yml');
    expect(step?.run).toContain('-f dry-run=false');
    expect(step?.run).not.toMatch(/\$\{\{/u);
  });

  it('pins the release-please action by SHA', () => {
    expect(releasePleaseUses).toMatch(/^googleapis\/release-please-action@[0-9a-f]{40}$/u);
    expect(workflowText).toMatch(/release-please-action@[0-9a-f]{40} # v\d+\.\d+\.\d+/u);
  });
});
