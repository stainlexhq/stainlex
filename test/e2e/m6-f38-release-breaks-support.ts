import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  type ISuppressionRule,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';

import type { IDiffJsonReport } from '../../packages/core/src/index.js';
import type { IBreakingChangeAcknowledgement } from '../../packages/release/src/interfaces/i-breaking-change-acknowledgement.js';
import { replaceOnce } from '../support/replace-once.mjs';
import { renameModel } from '../support/spec-edits.mjs';
import type { IF38DiffRun } from './interfaces/i-f38-diff-run.js';
import { copyFixture, repositoryRoot, runCli, runJson } from './e2e-support.js';
import { git } from './m6-f38-release-support.js';

const acmeFixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m0');
const breakingSdkFixtureDirectory = join(repositoryRoot, 'test/fixtures/breaking/sdk-repo');

/** The locations of every break renaming `Account` to `Customer` causes in the acme TypeScript SDK. */
export const renameBreakSymbols: readonly string[] = [
  'typescript:Acme.Accounts#create',
  'typescript:Acme.Accounts#retrieve',
  'typescript:Acme.Accounts.Customer',
  'typescript:Acme.Customer',
  'typescript:Acme.accounts.create',
  'typescript:Acme.accounts.retrieve',
];

/**
 * The reason acknowledging one break gives; distinct per symbol, so a reason found in an output names its break.
 *
 * @param symbol - a break's `<target>:<symbol>` location.
 * @returns the reason.
 */
export const acknowledgedReasonFor = (symbol: string): string => `renamed on purpose (${symbol})`;

/** The reason the blanket baseline-test acknowledgement gives. */
const baselineReason = 'renamed on purpose';

/**
 * Every break renaming `Account` to `Customer` causes in the acme TypeScript SDK, acknowledged with a
 * reason: the entries `m6-f41-breaking` (task 546) found the rename to need.
 */
const acknowledgeRename = `diagnostics:
  ignored:
    Breaking/SurfaceChanged:
${renameBreakSymbols
  .map((symbol) => `      - { location: '${symbol}', reason: '${acknowledgedReasonFor(symbol)}' }`)
  .join('\n')}
    Breaking/BaselineTestFailed:
      - { reason: '${baselineReason}' }
`;

/**
 * The head config's edit: the model renamed, and every break it causes acknowledged.
 *
 * @param text - the acme `stainlex.yml`.
 * @returns the edited text.
 */
export const renameAcknowledged = (text: string): string =>
  `${renameModel(text)}${acknowledgeRename}`;

/**
 * Builds the acme fixture's SDK in one language with the CLI, after an edit to its config.
 *
 * @param directory - a scratch directory for the workspace; anything there is removed first.
 * @param target - the one target the workspace builds.
 * @param editConfig - the edit to `stainlex.yml`.
 * @returns the directory the SDK was written to.
 * @throws Error when the build does not exit 0.
 */
export async function buildAcmeSdk(
  directory: string,
  target: string,
  editConfig: (text: string) => string,
): Promise<string> {
  copyFixture(acmeFixtureDirectory, directory);
  const configPath = join(directory, 'stainlex.yml');
  const config = replaceOnce(
    readFileSync(configPath, 'utf8'),
    'typescript: { package_name: acme }',
    `${target}: { package_name: acme, production_repo: acme/acme-sdk }`,
  );
  writeFileSync(configPath, editConfig(config));
  writeFileSync(
    join(directory, '.stainlex', 'workspace.json'),
    JSON.stringify({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainlex.yml',
      targets: { [target]: { output_path: `../out/${target}` } },
    }),
  );
  const { outcome } = await runJson(directory, ['build', '--skip-tests']);
  if (outcome.exitCode !== 0) {
    throw new Error(`build of ${directory} exited ${String(outcome.exitCode)}:\n${outcome.stdout}`);
  }
  return join(directory, 'out', target);
}

/**
 * Reads a workspace's `diagnostics.ignored` rules as release mode reads them from the config repo.
 *
 * @param workspace - the directory holding `stainlex.yml`.
 * @returns the rules.
 * @throws Error when the config does not validate.
 */
export function readSuppressionRules(workspace: string): ISuppressionRule[] {
  const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(workspace, 'stainlex.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(document, collector);
  if (config === null) {
    throw new Error(`${workspace}/stainlex.yml does not validate`);
  }
  return configModule.diagnosticIgnoreRuleService.toSuppressionRules(
    config,
    document.positions,
    collector,
  );
}

/**
 * Commits a fixture to `main` of a fresh repository.
 *
 * @param fixture - the fixture directory.
 * @param directory - the repository's directory.
 * @returns the directory.
 */
function commitFixture(fixture: string, directory: string): string {
  copyFixture(fixture, directory);
  git(directory, ['init', '--quiet', '--initial-branch=main']);
  git(directory, ['add', '--all']);
  git(directory, ['commit', '--quiet', '-m', 'baseline']);
  return directory;
}

/**
 * Runs the config repository's build check, `stainlex diff main --breaking --sdk-repo`, with the
 * acknowledged rename in the working tree (F41, task 546).
 *
 * @param root - a scratch directory for the spec and SDK repositories.
 * @returns the exit code and the parsed result.
 */
export async function runAcknowledgedDiff(root: string): Promise<IF38DiffRun> {
  const specRepository = commitFixture(acmeFixtureDirectory, join(root, 'spec'));
  const sdkRepository = commitFixture(breakingSdkFixtureDirectory, join(root, 'sdk'));
  const configPath = join(specRepository, 'stainlex.yml');
  writeFileSync(configPath, renameAcknowledged(readFileSync(configPath, 'utf8')));
  const outcome = await runCli(specRepository, [
    'diff',
    'main',
    '--breaking',
    '--sdk-repo',
    sdkRepository,
    '--format',
    'json',
  ]);
  return { exitCode: outcome.exitCode, report: JSON.parse(outcome.stdout) as IDiffJsonReport };
}

/**
 * Maps the build's acknowledged surface breaks to what the commit message needs, as the
 * regeneration does (task 574).
 *
 * @param report - the `diff --breaking` result.
 * @returns each acknowledged `Breaking/SurfaceChanged` as `<target>:<symbol>` with its reason.
 */
export const toAcknowledgements = (report: IDiffJsonReport): IBreakingChangeAcknowledgement[] =>
  report.acknowledged.flatMap(({ diagnostic, reason }) => {
    const surface = diagnostic.location.surface;
    return surface === null ? [] : [{ symbol: `${surface.target}:${surface.symbol}`, reason }];
  });
