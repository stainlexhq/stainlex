import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  EnvService,
  type IChildProcessOutcome,
  type IChildProcessRequest,
} from '@stainlex/core';
import type { IProcessRunner } from '@stainlex/writer-kit';
import { expect } from 'vitest';

import { findPushArguments } from '../support/forced-push-arguments.mjs';
import { replaceOnce } from '../support/replace-once.mjs';
import { repositoryRoot, runJson } from './e2e-support.js';
import type { IAcmeWorkspace } from './interfaces/i-acme-workspace.js';
import type { IF37Build } from './interfaces/i-f37-build.js';

/**
 * What the F37 suites share (M6b task 570): the SDK builds every scenario commits, git run in an
 * isolated environment, a record of every git command stainlex ran, and the force-push literal scan.
 */

/** The acme fixture every build starts from. */
const acmeFixture = join(repositoryRoot, 'test/fixtures/acme/m0');

/** The ten spec variants (`test/fixtures/repo/spec-variants`). */
const variantsDirectory = join(repositoryRoot, 'test/fixtures/repo/spec-variants');

/** The acme config's line the `health` resource is added after. */
const healthAnchor = '      create: post /accounts\n';

/** The `health` resource that binds the acme spec's `get /internal/health`. */
const healthResource = '  health:\n    methods:\n      retrieve: get /internal/health\n';

/** The fixed identity every setup or human commit gets, with no system gitconfig read. */
const humanIdentity: Readonly<Record<string, string>> = {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'f37 human',
  GIT_AUTHOR_EMAIL: 'human@example.invalid',
  GIT_COMMITTER_NAME: 'f37 human',
  GIT_COMMITTER_EMAIL: 'human@example.invalid',
};

/** The isolated environment every setup git command runs in: no `GIT_DIR` a hook exported. */
const isolatedGitEnvironment = new EnvService().resolveIsolatedEnvironment(humanIdentity);

/**
 * Runs one setup or human git command, isolated, with `core.autocrlf=false`.
 *
 * @param cwd - where it runs.
 * @param args - the subcommand and its arguments.
 * @param isFailureExpected - when `true` a non-zero exit is allowed (a merge that conflicts).
 * @returns what it printed on stdout, trimmed.
 */
export function runGit(cwd: string, args: readonly string[], isFailureExpected = false): string {
  const child = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: isolatedGitEnvironment,
  });
  if (!isFailureExpected) {
    expect(child.status, `git ${args.join(' ')}: ${child.stderr}`).toBe(0);
  }
  return child.stdout.trim();
}

/**
 * Records every child stainlex's repo services start, then runs it through core's production runner,
 * so acceptance 5 can read the arguments of every push the scenarios made.
 */
export class RecordingGitRunner implements IProcessRunner {
  /** Every request, in the order it ran. */
  readonly requests: IChildProcessRequest[] = [];

  /** Core's one spawn path. */
  private readonly runner = new ChildProcessService(new EnvService(), childProcessKillGraceMs);

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    return this.runner.run(request);
  }

  /**
   * Lists the arguments of every `git push` recorded.
   *
   * @returns each push's arguments after the `-c` options.
   */
  listPushArguments(): ReadonlyArray<readonly string[]> {
    return this.requests.map(({ args }) => findPushArguments(args)).filter((args) => args !== null);
  }
}

/** The one recorder every F37 scenario in a run shares. */
export const recordedGit = new RecordingGitRunner();

/**
 * Hashes text the way `.stats.yml` does (D24).
 *
 * @param text - the spec or the config.
 * @returns its MD5, as hex.
 */
function hashText(text: string): string {
  return createHash('md5').update(text).digest('hex');
}

/**
 * Writes an acme workspace: the acme fixture, its spec replaced by a variant, its config derived
 * from the acme config (so it never drifts from it), and `.stainlex/workspace.json`.
 *
 * @param workspace - the directory; it is created, and files already there are overwritten.
 * @param options - the spec variant, the config's variations and the output path.
 */
export function writeAcmeWorkspace(workspace: string, options: IAcmeWorkspace): void {
  mkdirSync(join(workspace, '.stainless'), { recursive: true });
  cpSync(acmeFixture, workspace, { recursive: true });
  if (options.specVariant !== '00') {
    const variantSpec = join(variantsDirectory, `openapi-${options.specVariant}.yml`);
    cpSync(variantSpec, join(workspace, 'openapi.yml'));
  }
  const acmeConfig = readFileSync(join(acmeFixture, 'stainlex.yml'), 'utf8');
  const withHealth = options.isBindingHealth
    ? replaceOnce(acmeConfig, healthAnchor, `${healthAnchor}${healthResource}`)
    : acmeConfig;
  const config = replaceOnce(
    withHealth,
    'typescript: { package_name: acme }',
    `typescript: { package_name: acme${options.typescriptKeys} }`,
  );
  writeFileSync(join(workspace, 'stainlex.yml'), config);
  writeFileSync(
    join(workspace, '.stainlex/workspace.json'),
    JSON.stringify({ targets: { typescript: { output_path: options.outputPath } } }),
  );
}

/**
 * Builds the acme TypeScript SDK from one variant with the built CLI (`stainlex build
 * --skip-tests`), into its own workspace.
 *
 * @param scratchRoot - the suite's scratch directory.
 * @param variant - `00` for the acme spec as it is, `01` to `10` for `openapi-<variant>.yml`, or
 *   `health` for the acme spec with a config that also binds `get /internal/health`.
 * @returns the output tree and the hashes its generated commit records.
 */
export async function buildSpecVariant(scratchRoot: string, variant: string): Promise<IF37Build> {
  const workspace = join(scratchRoot, 'builds', variant);
  const isBindingHealth = variant === 'health';
  writeAcmeWorkspace(workspace, {
    specVariant: isBindingHealth ? '00' : variant,
    isBindingHealth,
    typescriptKeys: '',
    outputPath: '../out/typescript',
  });
  const { result } = await runJson(workspace, ['build', '--skip-tests']);
  expect(result.error, `the ${variant} build`).toBeNull();
  expect(result.writtenTargets).toHaveLength(1);
  return {
    tree: join(workspace, 'out/typescript'),
    specHash: hashText(readFileSync(join(workspace, 'openapi.yml'), 'utf8')),
    configHash: hashText(readFileSync(join(workspace, 'stainlex.yml'), 'utf8')),
  };
}

/**
 * Removes the comments that start a line from TypeScript source, so a literal is never matched
 * inside documentation. A `/*` inside a string (such as `'+refs/*:refs/*'`) never starts one.
 *
 * @param source - the file's text.
 * @returns the text with block and line comments blanked.
 */
function stripComments(source: string): string {
  return source.replace(/^\s*\/\*[\s\S]*?\*\//gmu, '').replace(/^\s*\/\/.*$/gmu, '');
}

/**
 * Lists every production source file of a directory, recursively, specs and spec support left out.
 *
 * @param directory - the directory.
 * @returns each `.ts` file's path.
 */
function listProductionSources(directory: string): readonly string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .filter((entry) => !/\.(?:spec|spec-support|fuzz\.spec)\.ts$/u.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

/**
 * Finds every string or template literal in `packages/repo/src`'s production code that holds
 * `--force` or `+refs/` (F37 acceptance 5).
 *
 * The scan sees single-line literals only: a multi-line template literal, or a string with an
 * escaped quote, is not matched. None exists in `packages/repo/src` today, and the pinned allowlist
 * keeps a new single-line one from passing unnoticed.
 *
 * @returns each as `<repo-relative path>: <literal>`, in path order.
 */
export function listForceLiterals(): readonly string[] {
  const sourceRoot = join(repositoryRoot, 'packages/repo/src');
  return listProductionSources(sourceRoot)
    .flatMap((path) =>
      (stripComments(readFileSync(path, 'utf8')).match(/'[^'\n]*'|`[^`\n]*`|"[^"\n]*"/gu) ?? [])
        .filter((literal) => literal.includes('--force') || literal.includes('+refs/'))
        .map((literal) => `${relative(repositoryRoot, path).replaceAll('\\', '/')}: ${literal}`),
    )
    .sort();
}
