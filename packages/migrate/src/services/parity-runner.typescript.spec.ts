import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { diagnosticCatalogue, DiagnosticCollector } from '@stainlex/diagnostics';
import { type IScratchFile, TypeScriptSurfaceReader } from '@stainlex/surface';
import { ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { paritySuites } from '../constants/parity-runner.constant.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { ParityCheckStatus } from '../enums/parity-check-status.enum.js';
import type { IParityResult } from '../interfaces/i-parity-result.js';
import type { IParityWriterCheck } from '../interfaces/i-parity-writer-check.js';
import { ParityRunnerService } from './parity-runner.service.js';
import {
  commitRepository,
  createParityRunnerParts,
  parityTestTimeoutMs,
  RunningNodeToolchain,
  writeFiles,
} from './parity-runner.spec-support.js';
import { InheritingProcessRunner } from './wire-recording.spec-support.js';

/** A scripted TypeScript SDK's manifest: its entry is the source, as an unbuilt SDK's is read. */
const packageJson = '{ "name": "sdk", "types": "src/index.ts" }\n';

/** The new SDK's client, without the method the baseline has. */
const clientHead = `export class Client {
  create(): string {
    return 'created';
  }
}
`;

/** The baseline's client: one more method. */
const client = clientHead.replace(
  '\n}\n',
  "\n\n  delete(): string {\n    return 'deleted';\n  }\n}\n",
);

/** The baseline's test, which calls both methods through the package's own name. */
const clientTest = `import { Client } from 'sdk';

export const created: string = new Client().create();
export const deleted: string = new Client().delete();
`;

/** The baseline SDK's files. */
const baselineFiles: Readonly<Record<string, string>> = {
  'package.json': packageJson,
  'src/index.ts': client,
  'tests/client.test.ts': clientTest,
};

/**
 * A writer check shaped as the TypeScript writer's: `tsc --noEmit -p tsconfig.json` with a
 * check-only `tsconfig.json`, outside the SDK, that maps the package's name to the SDK's source.
 * Without it the scratch copy has no tsconfig and `tsc` fails.
 */
const writerCheck: IParityWriterCheck = {
  checkCommands: [
    {
      command: 'typescript/bin/tsc',
      toolchain: ToolchainKind.nodePackage,
      args: ['--noEmit', '-p', 'tsconfig.json'],
    },
  ],
  buildConfigFiles: (sdkPath): readonly IScratchFile[] => [
    {
      path: 'tsconfig.json',
      bytes: Buffer.from(
        JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            target: 'es2022',
            module: 'commonjs',
            moduleResolution: 'node10',
            types: [],
            baseUrl: sdkPath,
            paths: { sdk: ['src/index.ts'] },
          },
          include: [join(sdkPath, 'src'), join(sdkPath, 'tests')],
        }),
        'utf8',
      ),
    },
  ],
};

/** Why check 1 and check 3 do not run once a suite-less target's compile step passed. */
const compiledOnlyReason =
  "check 1's compile step passed, but no test toolchain was given to run a typescript baseline's tests on the mock";

describe('ParityRunnerService on TypeScript (task 633)', () => {
  let root = '';

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-parity-typescript-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Writes a tree below the spec's root.
   *
   * @param name - the tree's directory name.
   * @param files - its files.
   * @returns its path.
   */
  const writeTree = (name: string, files: Readonly<Record<string, string>>): string => {
    const directory = join(root, name);
    mkdirSync(directory, { recursive: true });
    writeFiles(directory, files);
    return directory;
  };

  /**
   * Runs a fixture: the scripted baseline, tagged `v1.0.0`, against a new SDK.
   *
   * @param name - the fixture's name.
   * @param headClient - the new SDK's client.
   * @param check - the writer check to pass.
   * @param collector - receives the run's diagnostics.
   * @returns the result.
   */
  const runFixture = async (
    name: string,
    headClient: string,
    check: IParityWriterCheck | null,
    collector: DiagnosticCollector,
  ): Promise<IParityResult> => {
    const repositoryPath = writeTree(`${name}-repository`, baselineFiles);
    commitRepository(repositoryPath, 'v1.0.0');
    const headDirectory = writeTree(`${name}-head`, {
      'package.json': packageJson,
      'src/index.ts': headClient,
    });
    const service = new ParityRunnerService(
      createParityRunnerParts({
        processRunner: new InheritingProcessRunner(),
        toolchain: new RunningNodeToolchain(),
        readers: [new TypeScriptSurfaceReader()],
        suites: paritySuites,
      }),
    );
    return service.run({
      fixture: name,
      target: 'typescript',
      repositoryPath,
      baselineRef: 'refs/tags/v1.0.0',
      headDirectory,
      specPath: 'scripted.yml',
      idempotencyHeader: null,
      writerCheck: check,
      testToolchain: null,
      resultPath: join(root, `${name}-result`, 'parity-result.json'),
      collector,
    });
  };

  it(
    "reports a baseline test that no longer compiles as check 1's finding through the writer check",
    async () => {
      const collector = new DiagnosticCollector(diagnosticCatalogue);

      const result = await runFixture('removed', clientHead, writerCheck, collector);

      expect(result.checks).toEqual([
        { check: ParityCheckKind.compiledTests, status: ParityCheckStatus.failed, reason: null },
        { check: ParityCheckKind.surface, status: ParityCheckStatus.failed, reason: null },
        {
          check: ParityCheckKind.wire,
          status: ParityCheckStatus.notRun,
          reason: "check 1's compile step failed, so the baseline's tests cannot run",
        },
      ]);
      const [compileDifference, ...surfaceDifferences] = result.differences;
      expect(compileDifference?.check).toBe(ParityCheckKind.compiledTests);
      expect(compileDifference?.subject).toBe('tests/client.test.ts');
      expect(compileDifference?.detail).toContain("Property 'delete' does not exist");
      expect(surfaceDifferences.map(({ check }) => check)).toEqual([ParityCheckKind.surface]);
      expect(result.checkedFiles).toEqual(['tests/client.test.ts']);
      expect(result.hasParity).toBe(false);
      expect(collector.list().map(({ code }) => code)).toEqual([
        'Parity/PublicSurfaceChanged',
        'Parity/PublicSurfaceChanged',
      ]);
    },
    parityTestTimeoutMs,
  );

  it(
    'records checks 1 and 3 as not run, never passed, once the compile step passes',
    async () => {
      const collector = new DiagnosticCollector(diagnosticCatalogue);

      const result = await runFixture('identical', client, writerCheck, collector);

      expect(result.checks).toEqual([
        {
          check: ParityCheckKind.compiledTests,
          status: ParityCheckStatus.notRun,
          reason: compiledOnlyReason,
        },
        { check: ParityCheckKind.surface, status: ParityCheckStatus.passed, reason: null },
        {
          check: ParityCheckKind.wire,
          status: ParityCheckStatus.notRun,
          reason: compiledOnlyReason,
        },
      ]);
      expect(result.differences).toEqual([]);
      expect(result.hasParity).toBe(false);
      expect(collector.list()).toEqual([]);
    },
    parityTestTimeoutMs,
  );

  it(
    "never lets check 2's differences hide a check that did not run from adopt, which may accept them",
    async () => {
      const service = new ParityRunnerService(
        createParityRunnerParts({
          processRunner: new InheritingProcessRunner(),
          toolchain: new RunningNodeToolchain(),
          readers: [new TypeScriptSurfaceReader()],
          suites: paritySuites,
        }),
      );

      const differences = await service.check({
        target: 'typescript',
        baselineDirectory: writeTree('added-baseline', baselineFiles),
        headDirectory: writeTree('added-head', {
          'package.json': packageJson,
          'src/index.ts': client.replace(
            '  create()',
            "  list(): string {\n    return '';\n  }\n\n  create()",
          ),
        }),
        specPath: 'scripted.yml',
        idempotencyHeader: null,
        writerCheck,
        testToolchain: null,
      });

      expect(differences.map(({ check }) => check)).toEqual([
        ParityCheckKind.surface,
        ParityCheckKind.compiledTests,
        ParityCheckKind.wire,
      ]);
      expect(differences[1]?.detail).toContain(compiledOnlyReason);
    },
    parityTestTimeoutMs,
  );

  it(
    'runs neither check 1 nor check 3 without a writer check',
    async () => {
      const collector = new DiagnosticCollector(diagnosticCatalogue);

      const result = await runFixture('unchecked', clientHead, null, collector);

      const reason = "checks 1 and 3 cannot run the typescript target's tests";
      expect(result.checks).toEqual([
        { check: ParityCheckKind.compiledTests, status: ParityCheckStatus.notRun, reason },
        { check: ParityCheckKind.surface, status: ParityCheckStatus.failed, reason: null },
        { check: ParityCheckKind.wire, status: ParityCheckStatus.notRun, reason },
      ]);
      expect(result.differences.map(({ check }) => check)).toEqual([ParityCheckKind.surface]);
    },
    parityTestTimeoutMs,
  );
});
