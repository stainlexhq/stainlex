import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { YamlEditService } from '@stainlex/source-positions';

import type { IPytestSummary } from './interfaces/i-pytest-summary.js';
import type { IPythonSuiteFixture } from './interfaces/i-python-suite-fixture.js';
import { createTestPythonModule } from '../../packages/targets/python/src/services/python-fixture.spec-support.js';
import { buildFixtureModel } from '../../packages/targets/python/test/fixture-model.js';
import { installPython, writeFiles } from '../../packages/targets/python/test/python-process.js';
import {
  describePrereleaseInterpreter,
  PYTHON_VERSION,
  requirePythonWheelhouse,
} from '../../tools/seed-python-wheelhouse.mjs';
import { repositoryRoot } from './e2e-support.js';

/**
 * What the M5a generated-tests e2e (task 431) needs beside the spec: the seeded venvs, the SDK
 * written from each fixture, and pytest's report read back as counts and skip reasons.
 */

/** The package name a fixture with none for Python is written under, as the conformance overlay does. */
const overlayPackageName = 'acme';

/** pytest's final summary line, such as `=== 12 passed, 2 skipped in 3.10s ===`. */
const summaryLine = /^=+ (.+) in [\d.]+s(?: \([^)]*\))? =+$/m;

/** One `-rs` line: `SKIPPED [n] <location>: <reason>`. */
const skipLine = /^SKIPPED \[(\d+)\] [^:]+(?::\d+)?: (.+)$/gm;

/**
 * Creates a Pydantic v2 venv on the seeded {@link PYTHON_VERSION} interpreter, offline: `pnpm check`
 * runs one cell per language (code conventions, the M4 amendment), and the process specs cover v1. A
 * prerelease seeded interpreter is refused rather than skipped: this suite proves a final 3.14.
 *
 * @param scratchRoot - the suite's scratch directory.
 * @returns the venv's Python.
 * @throws Error when the wheelhouse is not seeded or the seeded interpreter is a prerelease.
 */
export async function installSeededPython(scratchRoot: string): Promise<string> {
  requirePythonWheelhouse(repositoryRoot);
  const prereleaseReason = describePrereleaseInterpreter(repositoryRoot, PYTHON_VERSION);
  if (prereleaseReason !== null) {
    throw new Error(prereleaseReason);
  }
  return installPython(scratchRoot, 2);
}

/**
 * Copies a fixture to the scratch directory, gives its config a Python package name when it names
 * none, builds its SDK model through the real pipeline, keeps the schemes and resources Python
 * writes, and writes the SDK.
 *
 * @param fixture - the fixture and what of it Python writes.
 * @param scratchRoot - the suite's scratch directory.
 * @returns the written SDK's directory.
 */
export async function writePythonSuiteSdk(
  fixture: IPythonSuiteFixture,
  scratchRoot: string,
): Promise<string> {
  const source = join(scratchRoot, fixture.name, 'source');
  cpSync(fixture.directory, source, { recursive: true });
  const configPath = join(source, 'stainless.yml');
  const yamlEditService = new YamlEditService();
  const config = readFileSync(configPath, 'utf8');
  const packageNamePath = ['targets', 'python', 'package_name'];
  if (!yamlEditService.hasIn(config, packageNamePath)) {
    writeFileSync(configPath, yamlEditService.setIn(config, packageNamePath, overlayPackageName));
  }
  const model = await buildFixtureModel(source, ['python']);
  const { writtenSchemeNames, writtenResourceNames } = fixture;
  const writtenModel = {
    ...model,
    paginationSchemes: model.paginationSchemes.filter(
      ({ name }) => writtenSchemeNames === null || writtenSchemeNames.includes(name),
    ),
    resources: model.resources.filter(
      ({ name }) => writtenResourceNames === null || writtenResourceNames.includes(name),
    ),
  };
  const sdkDirectory = join(scratchRoot, fixture.name, 'sdk');
  writeFiles(
    sdkDirectory,
    await createTestPythonModule().pythonWriter.write(writtenModel, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    }),
  );
  return sdkDirectory;
}

/**
 * Reads a pytest report: the counts on its final summary line and each `-rs` skip reason.
 *
 * @param report - pytest's stdout then stderr.
 * @returns the counts and the reasons; a count the line does not name is 0.
 * @throws Error when the report has no summary line, so a crashed run never reads as a clean one.
 */
export function readPytestSummary(report: string): IPytestSummary {
  const summary = summaryLine.exec(report)?.[1];
  if (summary === undefined) {
    throw new Error(`pytest printed no summary line:\n${report}`);
  }
  const count = (word: string): number =>
    Number(new RegExp(`(\\d+) ${word}`).exec(summary)?.[1] ?? '0');
  return {
    passed: count('passed'),
    failed: count('failed'),
    errors: count('errors?'),
    skipped: count('skipped'),
    skipReasons: [...report.matchAll(skipLine)].map(([, , reason]) => reason ?? ''),
  };
}
