import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  checkCommandCodes,
  copyFixture,
  type ICliRun,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runJson,
  testTimeoutMs,
  withoutCheckCommandFindings,
} from './e2e-support.js';
import type { IJsonReport } from '../../apps/cli/src/interfaces/i-json-report.js';
import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';

/**
 * The M1a pipeline, end to end (model plan task 24, design §3C): on the acme M1 fixture, `lint`
 * and `build` agree on every finding, every finding is located, and the config builds an SDK.
 *
 * The fixture's `stainlex.yml` binds two methods whose shapes TypeScript could not write until
 * M1b task 37: two path parameters, and a path, a query and a body parameter together. That was
 * the last end-to-end refusal, so `stainlex.yml` now builds, and task 48 removed the
 * `stainless.buildable.yml` that stood in for it (ruling R28). Properties beside
 * `additionalProperties` are written, as an index signature (task 30). Its union response,
 * `payment_sources.retrieve`, is written. The built SDK's compile, its generated tests against Prism
 * and its determinism are proved by the M1b suite, `m1b-real-apis.e2e.spec.ts`.
 *
 * Each scenario copies the fixture into `test/e2e/.tmp/m1a/<scenario>`. How the CLI and the
 * toolchain run is in `e2e-support.ts`.
 */

const fixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m1');
const scratchRoot = resolveSuiteScratchRoot('m1a');
const outputRelativePath = 'out/typescript';

/**
 * The endpoints the config leaves unbound, each an `Endpoint/NotConfigured` Note: `get
 * /internal/health`, which the fixture leaves unbound on purpose, as the M0 fixture does.
 */
const unboundPointers = ['/paths/~1internal~1health/get'];

describe('M1a pipeline: lint and build on the acme M1 fixture', () => {
  let mainDirectory = '';
  let mainLint: ICliRun;
  let mainBuild: ICliRun;

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    mainDirectory = copyFixture(fixtureDirectory, join(scratchRoot, 'main'));
    [mainLint, mainBuild] = await Promise.all([
      runJson(mainDirectory, ['lint']),
      runJson(mainDirectory, ['build']),
    ]);
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it('lint and build --format json report the same diagnostics, check-command codes aside', () => {
    expect(withoutCheckCommandFindings(mainBuild.result)).toEqual(mainLint.result.diagnostics);
  });

  it('the check-command exclusion drops only the check-command codes, and hides nothing in these runs', () => {
    const [anyFinding] = mainLint.result.diagnostics;
    if (anyFinding === undefined) {
      throw new Error('the main lint reported nothing to compare');
    }
    const withCheckFailures: IJsonReport = {
      ...mainBuild.result,
      diagnostics: [
        ...mainBuild.result.diagnostics,
        ...checkCommandCodes.map((code) => ({ ...anyFinding, code })),
      ],
    };

    expect(withoutCheckCommandFindings(withCheckFailures)).toEqual(mainBuild.result.diagnostics);
    // The build ran no failing check command, so the exclusion removed nothing above.
    expect(withoutCheckCommandFindings(mainBuild.result)).toEqual(mainBuild.result.diagnostics);
  });

  it('every diagnostic is located in the spec or the config', () => {
    const reports = [mainLint, mainBuild];
    const diagnostics = reports.flatMap(({ result }) => result.diagnostics);

    expect(diagnostics.length).toBeGreaterThan(0);
    expect(
      diagnostics.filter(({ location }) => location.spec === null && location.config === null),
    ).toEqual([]);
  });

  it('the main config builds too: no finding above a note but the missing pagination snippet, and the build writes the SDK', () => {
    const { outcome, result } = mainBuild;
    const failures = result.diagnostics.filter(
      ({ severity }) => severity !== DiagnosticSeverity.note,
    );

    // The fixture paginates accounts.list but sets no pagination slot (task 133a, OD-61).
    expect(failures.map(({ code }) => code)).toEqual(['Readme/MissingPaginationSnippet']);
    expect(outcome.exitCode).toBe(0);
    expect(mainLint.outcome.exitCode).toBe(0);
    expect(result).toMatchObject({
      isFailing: false,
      writtenTargets: [{ target: 'typescript', outputPath: outputRelativePath }],
      failedTargets: [],
      error: null,
    });
    expect(
      result.diagnostics.map(({ code, location }) => ({
        code,
        jsonPointer: location.spec?.jsonPointer,
      })),
    ).toEqual([
      // The fixture paginates accounts.list but sets no pagination slot (task 133a, OD-61).
      { code: 'Readme/MissingPaginationSnippet', jsonPointer: undefined },
      ...unboundPointers.map((jsonPointer) => ({ code: 'Endpoint/NotConfigured', jsonPointer })),
    ]);
    expect(existsSync(join(mainDirectory, outputRelativePath))).toBe(true);
  });

  it(
    'f42-acceptance-2: project: acme gives one note and writes each output_path',
    async () => {
      const directory = copyFixture(fixtureDirectory, join(scratchRoot, 'project'));
      const workspace = {
        project: 'acme',
        openapi_spec: '../openapi/models.yaml',
        stainless_config: '../stainlex.yml',
        targets: { typescript: { output_path: '../sdks/acme-typescript' } },
      };
      writeFileSync(
        join(directory, '.stainlex/workspace.json'),
        `${JSON.stringify(workspace, null, 2)}\n`,
      );

      const { outcome, result } = await runJson(directory, ['build']);

      expect(outcome.exitCode).toBe(0);
      expect(
        result.diagnostics.filter(({ code }) => code === 'Migration/HostedServiceKey'),
      ).toMatchObject([
        {
          severity: 'note',
          location: { config: { file: '.stainlex/workspace.json', keyPath: 'project' } },
        },
      ]);
      expect(
        result.diagnostics
          .filter(({ code }) => code !== 'Endpoint/NotConfigured')
          .map(({ code }) => code),
      ).toEqual(['Readme/MissingPaginationSnippet', 'Migration/HostedServiceKey']);
      expect(result.writtenTargets).toMatchObject([
        { target: 'typescript', outputPath: 'sdks/acme-typescript' },
      ]);
      expect(existsSync(join(directory, 'sdks/acme-typescript/src/index.ts'))).toBe(true);
      expect(existsSync(join(directory, outputRelativePath))).toBe(false);
      expect(readFileSync(join(directory, 'sdks/acme-typescript/package.json'), 'utf8')).toContain(
        '"name": "acme"',
      );
    },
    testTimeoutMs,
  );
});
