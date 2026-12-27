import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  compileBuiltSdk,
  copyFixture,
  hashTree,
  type ICliRun,
  listFiles,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runGeneratedTests,
  runJson,
  splitAssertions,
  testTimeoutMs,
  withoutCheckCommandFindings,
} from './e2e-support.js';
import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';

/**
 * M1b, end to end (proof plan task 48): the acme M1 fixture's own `stainlex.yml`, with no
 * stand-in config, builds with no Error, its SDK compiles for both consumer flag sets (ruling R35),
 * its generated tests pass against Prism, `lint` and `build --format json` report the same
 * findings bar the check-command codes, and two builds are byte-identical.
 *
 * That no unwritable-shape owner is still M1b is checked beside the owners constant, by
 * `unwritable-shape-owners.constant.spec.ts` (ruling R29).
 *
 * The suite copies the fixture into `test/e2e/.tmp/m1b/main`. How the CLI and the toolchain run is in
 * `e2e-support.ts`.
 */

const fixtureDirectory = join(repositoryRoot, 'test/fixtures/acme/m1');
const scratchRoot = resolveSuiteScratchRoot('m1b');
const outputRelativePath = 'out/typescript';

/** The severities that fail a build. */
const failingSeverities: readonly string[] = [DiagnosticSeverity.error, DiagnosticSeverity.fatal];

describe('M1b: the acme M1 stainlex.yml builds and its SDK works', () => {
  let directory = '';
  let outputPath = '';
  let lint: ICliRun;
  let build: ICliRun;

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    directory = copyFixture(fixtureDirectory, join(scratchRoot, 'main'));
    outputPath = join(directory, outputRelativePath);
    [lint, build] = await Promise.all([
      runJson(directory, ['lint']),
      runJson(directory, ['build']),
    ]);
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it('build exits 0 with no Error and writes the TypeScript SDK', () => {
    const { outcome, result } = build;

    expect(
      result.diagnostics.filter(({ severity }) => failingSeverities.includes(severity)),
    ).toEqual([]);
    expect(outcome.stderr).toBe('');
    expect(outcome.exitCode).toBe(0);
    expect(result).toMatchObject({
      isFailing: false,
      writtenTargets: [
        {
          target: 'typescript',
          outputPath: outputRelativePath,
          fileCount: listFiles(outputPath).length,
        },
      ],
      failedTargets: [],
      error: null,
    });
  });

  it('lint and build --format json report the same diagnostics, check-command codes aside', () => {
    expect(lint.outcome.exitCode).toBe(0);
    expect(withoutCheckCommandFindings(build.result)).toEqual(lint.result.diagnostics);
  });

  it(
    'the SDK compiles under both consumer flag sets, and its generated tests pass against Prism',
    async () => {
      // accounts.list is a plain list whose body is the item array, so the one scheme pages it (F13).
      expect(readFileSync(join(outputPath, 'src/pagination.ts'), 'utf8')).toContain(
        'export class SinglePage<Item> extends AbstractPage<Item>',
      );
      expect(
        readFileSync(join(outputPath, 'src/resources/accounts/accounts.ts'), 'utf8'),
      ).toContain('PagePromise<AccountsSinglePage, Account>');
      // Parameters from several places (task 37): the path field, the query and the body are split.
      expect(readFileSync(join(outputPath, 'src/resources/accounts/cards.ts'), 'utf8')).toContain(
        'const { account_id: accountID } = params;',
      );
      expect(readFileSync(join(outputPath, 'src/resources/cards.ts'), 'utf8')).toContain(
        'const { notify, ...body } = params;',
      );
      const scratchDirectory = join(directory, 'consumer-check');
      mkdirSync(scratchDirectory, { recursive: true });
      expect(compileBuiltSdk(outputPath, scratchDirectory, 'acme')).toEqual({
        status: 0,
        output: '',
      });
      const testRun = await runGeneratedTests(outputPath, join(directory, 'jest-result.json'));
      expect(testRun.run.exitCode).toBe(0);
      expect(testRun.report).toMatchObject({ success: true, numFailedTests: 0 });
      // The client-core unit tests (M2c tasks 125, 126) run too; the endpoint tests are pinned alone.
      expect(splitAssertions(testRun).endpoint.map(({ status }) => status)).toEqual(
        Array<string>(18).fill('passed'),
      );
    },
    testTimeoutMs,
  );

  it(
    'f42-acceptance-4: two builds are byte-identical',
    async () => {
      const firstHash = hashTree(outputPath);

      const secondBuild = await runJson(directory, ['build']);

      expect(secondBuild.outcome.exitCode).toBe(0);
      expect(hashTree(outputPath)).toBe(firstHash);
    },
    testTimeoutMs,
  );
});
