import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createStainlexCore } from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';

import type { AdoptableDrift } from '../../../../test/support/interfaces/adoptable-drift.js';
import type { IAdoptableRepository } from '../../../../test/support/interfaces/i-adoptable-repository.js';
import { renderReleasePleaseConfig } from '../../../../test/support/stainless-release-files.mjs';

/** The scripted export's spec: two operations, each bound to a method of `records`. */
export const adoptSpecText = [
  'openapi: 3.1.0',
  'info: { title: Records, version: 1.0.0 }',
  'paths:',
  '  /v1/records:',
  '    post:',
  '      operationId: createRecord',
  '      responses: { "200": { description: ok } }',
  '  /v1/records/{id}:',
  '    delete:',
  '      operationId: deleteRecord',
  '      parameters:',
  '        - { name: id, in: path, required: true, schema: { type: string } }',
  '      responses: { "200": { description: ok } }',
  '',
].join('\n');

/** The scripted export's config: one TypeScript target, whose `production_repo` is `o/r`. */
export const adoptConfigText = [
  'organization:',
  '  name: acme',
  'resources:',
  '  records:',
  '    methods:',
  '      create: post /v1/records',
  '      delete: delete /v1/records/{id}',
  'targets:',
  '  typescript:',
  '    package_name: acme',
  '    production_repo: o/r',
  '',
].join('\n');

/** The released version the repository's manifest and G0's version files hold. */
const releasedVersion = '1.4.0';

/** The version stainlex writes into a new SDK's version files, the released one in G0. */
const firstVersion = '0.1.0-alpha.1';

/**
 * The line Stainless's `scripts/mock` carried that stainlex's does not: scaffolding drift, which
 * adoption accepts and G1 removes (repo adoption §4, the scaffolding row).
 */
export const hostedMockLine = '# the mock server used to read the spec from a hosted URL';

/**
 * An unexported constant Stainless's internal helper carried that stainlex's does not: internal
 * drift, which adoption accepts only once parity checks 1 to 3 agree; check 1 compiles G0's tests
 * against T1 with the TypeScript writer check (task 633).
 */
const internalHelperLine = "const retryNote = 'waits between attempts';";

/** The field that an error of an older Stainless SDK does not have: accepted drift (D279). */
const errorRequestIdLine = '  readonly requestID: string | null | undefined;\n';

/** Git by absolute path, so a child gets an environment holding only what each call sets. */
const gitExecutable = join(
  spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim(),
  'git',
);

/**
 * Runs git as one identity, failing on a non-zero exit.
 *
 * @param cwd - where git runs.
 * @param name - the author and committer name.
 * @param gitArguments - the subcommand and its arguments.
 * @returns stdout, trimmed.
 */
export function gitAs(cwd: string, name: string, ...gitArguments: string[]): string {
  const email = `${name.replace(/\W/gu, '')}@example.invalid`;
  const child = spawnSync(gitExecutable, ['-c', 'core.autocrlf=false', ...gitArguments], {
    cwd,
    encoding: 'utf8',
    env: {
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: name,
      GIT_COMMITTER_EMAIL: email,
    },
  });
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/**
 * Writes the export's spec and config, then builds the TypeScript SDK stainlex generates for them
 * through core's real build: G0's tree, as if Stainless's last output were stainlex's own.
 *
 * @param scratchDirectory - where the export and the build go.
 * @returns the export's directory and the built SDK's directory.
 * @throws Error when the build wrote no TypeScript SDK.
 */
export async function buildBaselineTree(scratchDirectory: string): Promise<[string, string]> {
  const exportDirectory = join(scratchDirectory, 'export');
  mkdirSync(exportDirectory, { recursive: true });
  writeFileSync(join(exportDirectory, 'openapi.yml'), adoptSpecText);
  writeFileSync(join(exportDirectory, 'stainless.yml'), adoptConfigText);
  const outputRoot = join(scratchDirectory, 'baseline-output');
  const outcome = await createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  }).build({
    startDirectory: exportDirectory,
    configOverride: 'stainless.yml',
    specOverrides: ['openapi.yml'],
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.never,
    isTestStepSkipped: true,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
    scratchOutputRoot: outputRoot,
  });
  if (!outcome.writtenTargets.some(({ target }) => target === 'typescript')) {
    throw new Error(`the baseline build wrote no SDK: ${JSON.stringify(outcome.diagnostics)}`);
  }
  return [exportDirectory, join(outputRoot, 'typescript')];
}

/**
 * Replaces a text in a file of a tree, failing when it is not there.
 *
 * @param path - the file.
 * @param from - the text to replace.
 * @param to - its replacement.
 */
function replaceInFile(path: string, from: string, to: string): void {
  const text = readFileSync(path, 'utf8');
  if (!text.includes(from)) {
    throw new Error(`${path} does not hold ${from}`);
  }
  writeFileSync(path, text.replace(from, to));
}

/**
 * Builds an adoptable repository whose G0 is stainlex's own output at the released version, plus
 * the drift asked for (the hosted mock line Stainless's scaffolding carried, or a constant its
 * internal helper carried), or less the `requestID` of its errors. `next` holds G0, the customer's
 * custom code and the release files at `1.4.0`, tagged `v1.4.0`. The bare mirror refuses non-fast-forward updates and is the working
 * clone's `origin`.
 *
 * @param scratchDirectory - where the repository, its mirror and its start directory go.
 * @param baselineTree - the built SDK.
 * @param drift - the drift G0 carries; `conflict` also edits the mock line on `next`.
 * @returns the working clone, its mirror and where to run stainlex.
 */
export function buildAdoptableRepository(
  scratchDirectory: string,
  baselineTree: string,
  drift: AdoptableDrift,
): IAdoptableRepository {
  const parent = mkdtempSync(join(scratchDirectory, `${drift}-`));
  const workingPath = join(parent, 'r');
  mkdirSync(workingPath);
  writeGeneratedBranch(workingPath, baselineTree, drift);
  gitAs(workingPath, 'customer', 'checkout', '--quiet', '-b', 'next');
  writeCustomerCode(workingPath, drift === 'conflict');
  const mirrorPath = join(parent, 'r.git');
  gitAs(parent, 'customer', 'clone', '--quiet', '--mirror', workingPath, mirrorPath);
  gitAs(mirrorPath, 'customer', 'config', 'receive.denyNonFastForwards', 'true');
  gitAs(workingPath, 'customer', 'remote', 'add', 'origin', mirrorPath);
  gitAs(workingPath, 'customer', 'fetch', '--quiet', 'origin');
  const startDirectory = join(parent, 'start');
  mkdirSync(startDirectory);
  return { workingPath, mirrorPath, startDirectory };
}

/**
 * Writes the drift G0 carries over stainlex's output.
 *
 * @param workingPath - the working clone, holding the built SDK.
 * @param drift - which drift.
 */
function writeDrift(workingPath: string, drift: AdoptableDrift): void {
  if (drift === 'internal') {
    const sleepPath = join(workingPath, 'src', 'internal', 'utils', 'sleep.ts');
    writeFileSync(sleepPath, `${readFileSync(sleepPath, 'utf8')}\n${internalHelperLine}\n`);
  } else if (drift === 'accepted') {
    replaceInFile(join(workingPath, 'src', 'core', 'error.ts'), errorRequestIdLine, '');
  } else if (drift === 'countOnly') {
    const statsPath = join(workingPath, '.stats.yml');
    const [endpointLine = ''] = readFileSync(statsPath, 'utf8').split('\n');
    writeFileSync(statsPath, `${endpointLine}\n`);
  } else {
    const mockPath = join(workingPath, 'scripts', 'mock');
    writeFileSync(mockPath, readFileSync(mockPath, 'utf8').replace('\n', `\n${hostedMockLine}\n`));
  }
}

/**
 * Commits G0 on `generated` as the Stainless bot: the built SDK at the released version, with the
 * drift's line written in.
 *
 * @param workingPath - the empty working clone.
 * @param baselineTree - the built SDK.
 * @param drift - which line G0 carries over stainlex's output.
 */
function writeGeneratedBranch(
  workingPath: string,
  baselineTree: string,
  drift: AdoptableDrift,
): void {
  const bot = 'acme-stainless[bot]';
  gitAs(workingPath, bot, 'init', '--quiet', '--initial-branch=generated');
  cpSync(baselineTree, workingPath, { recursive: true });
  for (const versionFile of ['package.json', 'src/version.ts']) {
    replaceInFile(join(workingPath, versionFile), firstVersion, releasedVersion);
  }
  writeDrift(workingPath, drift);
  gitAs(workingPath, bot, 'add', '--all');
  gitAs(workingPath, bot, 'commit', '--quiet', '-m', 'chore: update generated SDK');
}

/**
 * Commits the customer's work on `next`: a custom file, an edit inside a generated file (and the
 * mock line when asked), then the release files, tagged.
 *
 * @param workingPath - the working clone, on `next`.
 * @param isEditingMock - whether the customer edits the hosted mock line.
 */
function writeCustomerCode(workingPath: string, isEditingMock: boolean): void {
  mkdirSync(join(workingPath, 'src', 'custom'), { recursive: true });
  writeFileSync(join(workingPath, 'src', 'custom', 'notes.ts'), 'export const note = 1;\n');
  writeFileSync(
    join(workingPath, 'README.md'),
    `${readFileSync(join(workingPath, 'README.md'), 'utf8')}\nInstall it from the registry.\n`,
  );
  if (isEditingMock) {
    replaceInFile(
      join(workingPath, 'scripts', 'mock'),
      hostedMockLine,
      '# the mock server reads the spec from our own mirror',
    );
  }
  gitAs(workingPath, 'customer', 'add', '--all');
  gitAs(workingPath, 'customer', 'commit', '--quiet', '-m', 'feat: custom code');
  writeFileSync(
    join(workingPath, '.release-please-manifest.json'),
    `${JSON.stringify({ '.': releasedVersion }, null, 2)}\n`,
  );
  writeFileSync(join(workingPath, 'release-please-config.json'), renderReleasePleaseConfig('node'));
  gitAs(workingPath, 'customer', 'add', '--all');
  gitAs(workingPath, 'customer', 'commit', '--quiet', '-m', `release: ${releasedVersion}`);
  gitAs(workingPath, 'customer', 'tag', '--annotate', `v${releasedVersion}`, '-m', 'release');
}
