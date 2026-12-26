import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity, FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import { ImportSource } from '@stainlex/migrate';
import { afterAll, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IInitOutcome } from '../interfaces/i-init-outcome.js';
import type { IMigrateOutcome } from '../interfaces/i-migrate-outcome.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';
import { CryptoRandom } from './crypto.random.js';
import { SystemClock } from './system.clock.js';
import { convertToStainlessLayout } from '../../../../test/support/stainless-layout-of-acme.mjs';

const importFixtures = fileURLToPath(new URL('../../../../test/fixtures/import/', import.meta.url));
const acmeFixture = fileURLToPath(new URL('../../../../test/fixtures/acme/m0/', import.meta.url));
const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-import-verdict-'));

/** One project to import, and the exact Errors its import leaves, each with why it is expected. */
interface IImportVerdictCase {
  name: string;
  source: ImportSource;
  /** Fills an empty directory with the project. */
  prepare(directory: string): void;
  specOverrides: readonly string[];
  /** The Error codes, sorted; empty when the imported config lints. */
  errors: readonly string[];
}

/** Copies a fixture folder in as the project. */
function copyProject(fixture: string): (directory: string) => void {
  return (directory) => {
    cpSync(join(importFixtures, fixture), directory, { recursive: true });
  };
}

/** Writes a Speakeasy project of one `gen.yaml` and the Petstore spec, which names no server. */
function copySpeakeasy(genFile: string): (directory: string) => void {
  return (directory) => {
    mkdirSync(join(directory, '.speakeasy'));
    cpSync(join(importFixtures, 'speakeasy', genFile), join(directory, '.speakeasy', 'gen.yaml'));
    cpSync(join(importFixtures, 'speakeasy', 'petstore.yaml'), join(directory, 'petstore.yaml'));
  };
}

/** Commits the acme Stainless project, with an entry added first under its `targets`. */
function commitStainless(targetEntry: string): (directory: string) => void {
  return (directory) => {
    cpSync(acmeFixture, directory, { recursive: true });
    convertToStainlessLayout(directory);
    const configPath = join(directory, 'stainless.yml');
    const [before = '', ...after] = readFileSync(configPath, 'utf8').split('targets:');
    writeFileSync(configPath, `${before}targets:${targetEntry}${after.join('targets:')}`);
    for (const gitArguments of [
      ['init', '--quiet', '--initial-branch=main'],
      ['add', '.'],
      ['commit', '--quiet', '-m', 'Stainless project'],
    ]) {
      execFileSync(
        'git',
        ['-c', 'user.name=stainlex', '-c', 'user.email=stainlex@example.invalid', ...gitArguments],
        { cwd: directory },
      );
    }
  };
}

const cases: readonly IImportVerdictCase[] = [
  {
    name: 'fern/sdk-config',
    source: ImportSource.fern,
    prepare: copyProject('fern/sdk-config'),
    specOverrides: [],
    errors: [],
  },
  {
    name: 'fern/overrides',
    source: ImportSource.fern,
    prepare: copyProject('fern/overrides'),
    specOverrides: [],
    errors: [],
  },
  {
    // The spec holds one operation TypeScript cannot write yet, and an MCP key stainlex does not
    // honour yet: both are true of the spec and the source, and no import could settle them.
    name: 'fern/annotations',
    source: ImportSource.fern,
    prepare: copyProject('fern/annotations'),
    specOverrides: [],
    errors: ['Config/NotYetHonoured', 'Unsupported/NotYetWritten'],
  },
  {
    // The CLI needs a Go SDK, which the Fern project does not have; adding one is the user's choice.
    name: 'fern/cli-generator',
    source: ImportSource.fern,
    prepare: copyProject('fern/cli-generator'),
    specOverrides: [],
    errors: ['Config/TargetDependencyMissing', 'Import/MissingValue'],
  },
  {
    // The spec names no server, which a Go client needs; and Go cannot write the untyped list yet.
    name: 'speakeasy/go-gen',
    source: ImportSource.speakeasy,
    prepare: copySpeakeasy('go-gen.yaml'),
    specOverrides: ['petstore.yaml'],
    errors: ['Import/MissingValue', 'Unsupported/NotYetWritten', 'Unsupported/NotYetWritten'],
  },
  {
    // As for Fern: the CLI needs a Go SDK the project does not have.
    name: 'speakeasy/cli-gen',
    source: ImportSource.speakeasy,
    prepare: copySpeakeasy('cli-gen.yaml'),
    specOverrides: ['petstore.yaml'],
    errors: ['Config/TargetDependencyMissing', 'Import/MissingValue'],
  },
  {
    name: 'mintlify/api-block',
    source: ImportSource.mintlify,
    prepare: copyProject('mintlify/api-block'),
    specOverrides: [],
    errors: [],
  },
  {
    name: 'stainless/acme',
    source: ImportSource.stainless,
    prepare: commitStainless(''),
    specOverrides: [],
    errors: [],
  },
  {
    // A documented Python option stainlex does not honour yet: true of the config, and kept as it is.
    name: 'stainless/unhonoured',
    source: ImportSource.stainless,
    prepare: commitStainless(
      [
        '',
        '  python:',
        '    package_name: acme',
        '    options: { use_eager_iterables: true }',
      ].join('\n'),
    ),
    specOverrides: [],
    errors: ['Config/NotYetHonoured'],
  },
];

/** A core over the real pipeline. */
function createCore(): IStainlexCore {
  return createStainlexCore({ clock: new SystemClock(), random: new CryptoRandom() });
}

/** A fresh directory holding the case's project. */
function prepareDirectory(testCase: IImportVerdictCase, command: string): string {
  const directory = join(temporaryRoot, `${testCase.name.replace('/', '-')}-${command}`);
  mkdirSync(directory, { recursive: true });
  testCase.prepare(directory);
  return directory;
}

/** Runs `init` on a fresh copy of the case. */
function runInit(directory: string, testCase: IImportVerdictCase): Promise<IInitOutcome> {
  return createCore().init({
    startDirectory: directory,
    configOverride: null,
    specOverrides: testCase.specOverrides,
    isVerbose: false,
    allowRemoteRefs: false,
    failOn: FailOnThreshold.error,
    isTestStepSkipped: false,
    isIntegrating: false,
    isPushing: false,
    isResuming: false,
    org: null,
    from: null,
    apiName: null,
    isDirtyAllowed: false,
  });
}

/** Runs `migrate`, or `migrate --write`, on a fresh copy of the case. */
function runMigrate(
  directory: string,
  testCase: IImportVerdictCase,
  isWrite: boolean,
): Promise<IMigrateOutcome> {
  return createCore().migrate({
    startDirectory: directory,
    configOverride: null,
    specOverrides: testCase.specOverrides,
    isVerbose: false,
    allowRemoteRefs: false,
    isWrite,
    from: null,
    apiName: null,
    targets: [],
    org: null,
    isDirtyAllowed: false,
    exportCheck: null,
  });
}

/** The codes of the Errors and Fatals, sorted. */
function errorCodesOf(
  findings: ReadonlyArray<Pick<IDiagnostic, 'code' | 'severity'>>,
): readonly string[] {
  return findings
    .filter(({ severity }) =>
      [DiagnosticSeverity.error, DiagnosticSeverity.fatal].includes(severity),
    )
    .map(({ code }) => code)
    .sort();
}

describe('the verdict of an import (M19 design §3.2)', () => {
  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it.each(cases)(
    '$name: init leaves exactly the expected Errors, and migrate gives the same verdict',
    async (testCase) => {
      const initDirectory = prepareDirectory(testCase, 'init');
      const previewDirectory = prepareDirectory(testCase, 'preview');
      const writeDirectory = prepareDirectory(testCase, 'write');

      const init = await runInit(initDirectory, testCase);
      const preview = await runMigrate(previewDirectory, testCase, false);
      const write = await runMigrate(writeDirectory, testCase, true);

      expect(init.import?.source).toBe(testCase.source);
      expect(errorCodesOf(init.diagnostics)).toEqual(testCase.errors);
      expect(init.isFailing).toBe(testCase.errors.length > 0);
      expect(errorCodesOf(preview.report.findings)).toEqual(testCase.errors);
      expect(preview.isFailing).toBe(init.isFailing);
      expect(errorCodesOf(write.report.findings)).toEqual(testCase.errors);
      expect(write.isFailing).toBe(init.isFailing);
      expect(existsSync(join(previewDirectory, 'stainlex.yml'))).toBe(false);
      expect(readFileSync(join(writeDirectory, 'stainlex.yml'), 'utf8')).toBe(
        readFileSync(join(initDirectory, 'stainlex.yml'), 'utf8'),
      );
    },
  );

  it('names the key of every value it guessed or could not find', async () => {
    const [sdkConfig, , , fernCli, goGen] = cases;
    if (sdkConfig === undefined || fernCli === undefined || goGen === undefined) {
      throw new Error('the case list changed');
    }

    const guessed = await runInit(prepareDirectory(sdkConfig, 'names'), sdkConfig);
    const noGo = await runInit(prepareDirectory(fernCli, 'names'), fernCli);
    const noServer = await runInit(prepareDirectory(goGen, 'names'), goGen);
    const messagesOf = (outcome: IInitOutcome, code: string): string =>
      outcome.diagnostics
        .filter((finding) => finding.code === code)
        .map(({ message, fix }) => `${message} ${fix ?? ''}`)
        .join('\n');

    expect(messagesOf(guessed, 'Import/Guessed')).toContain(
      'targets.python.package_name is `plant_store`',
    );
    expect(messagesOf(noGo, 'Import/MissingValue')).toContain('targets.go');
    expect(messagesOf(noServer, 'Import/Guessed')).toContain('targets.go.package_name is `acme`');
    expect(messagesOf(noServer, 'Import/MissingValue')).toContain('environments');
  });
});
