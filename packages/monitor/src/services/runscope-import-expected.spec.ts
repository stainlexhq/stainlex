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
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IClock } from '@stainlex/writer-kit';
import { Ajv } from 'ajv';
import { beforeAll, describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeImportRun } from '../interfaces/i-runscope-import-run.js';
import type { IUnconvertedStep } from '../interfaces/i-unconverted-step.js';
import { monitorCheckFileSchema } from '../schemas/monitor-check-file.schema.js';
import {
  readExpectedImportFile,
  runImportPipeline,
  toExpectedImportText,
} from '../test-support/runscope-import-pipeline.spec-support.js';

const fixturesRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'runscope',
);
const buckets = ['coverage-bucket', 'checkout-bucket', 'auth-chain-bucket', 'scripted-bucket'];
const fixedClock: IClock = { now: () => new Date('2026-12-11T00:00:00.000Z') };

/**
 * Each bucket's `expected/` tree is the real pipeline's output. To regenerate one, delete its `expected/` directory
 * and run this spec once: a missing tree is written, a present one is compared.
 */
const validateCheck = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
  monitorCheckFileSchema,
);

describe.each(buckets)('the Runscope import of %s', (bucket) => {
  const directory = join(fixturesRoot, bucket);
  const expectedRoot = join(directory, 'expected');
  let run: IRunscopeImportRun;

  beforeAll(async () => {
    run = await runImportPipeline(directory, fixedClock);
  });

  it('writes the expected tree', () => {
    if (!existsSync(expectedRoot)) {
      for (const file of run.plannedFiles) {
        mkdirSync(dirname(join(expectedRoot, file.path)), { recursive: true });
        writeFileSync(join(expectedRoot, file.path), toExpectedImportText(file.text), {
          encoding: 'utf8',
        });
      }
    }
    for (const file of run.plannedFiles) {
      expect(file.text).toBe(readExpectedImportFile(join(expectedRoot, file.path)));
      expect(file.text).not.toContain('\r');
    }
  });

  it('writes only check files that pass the check-file schema', () => {
    const checks = run.plannedFiles.flatMap((file) => (file.check === null ? [] : [file.check]));
    expect(checks.length).toBeGreaterThan(0);
    for (const check of checks) {
      expect(validateCheck(check), JSON.stringify(validateCheck.errors)).toBe(true);
    }
  });

  it('plants no fixture secret in any file or in the report', () => {
    const planted = JSON.parse(readFileSync(join(directory, 'sentinels.json'), 'utf8')) as string[];
    expect(planted.length).toBeGreaterThan(0);
    for (const file of run.plannedFiles) {
      expect(planted.filter((secret) => file.text.includes(secret))).toEqual([]);
      expect(file.text).not.toContain('SENTINEL');
    }
  });
});

describe('F48 acceptance 1: the fidelity of the representative buckets', () => {
  it.each([
    ['checkout-bucket', 30],
    ['auth-chain-bucket', 11],
    ['scripted-bucket', 6],
  ])('converts at least 90 percent of the steps of %s unchanged', async (bucket, expectedSteps) => {
    const { fidelity } = await runImportPipeline(join(fixturesRoot, bucket), fixedClock);
    const steps = fidelity.reduce((sum, test) => sum + test.steps, 0);
    const unchanged = fidelity.reduce((sum, test) => sum + test.unchanged, 0);

    expect(steps).toBe(expectedSteps);
    expect(unchanged / steps).toBeGreaterThanOrEqual(0.9);
  });

  it('names every item of the coverage bucket in the report', async () => {
    const run = await runImportPipeline(join(fixturesRoot, 'coverage-bucket'), fixedClock);
    const report = run.plannedFiles.at(-1)?.text ?? '';
    const missing = run.items.filter((item) => !report.includes(`\`${item.sourcePath}\``));

    expect(run.items.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});

describe('m17-import-acceptance-1: every item the importer cannot convert is marked in a check file', () => {
  it.each(buckets)('gives each manual item of %s exactly one marker', async (bucket) => {
    const run = await runImportPipeline(join(fixturesRoot, bucket), fixedClock);
    const markers = run.plannedFiles.flatMap(({ check }) => {
      const listSteps = (steps: readonly IMonitorStepConfig[]): IUnconvertedStep[] =>
        steps.flatMap((step) => [
          ...(step.unconverted === undefined ? [] : [step.unconverted]),
          ...listSteps(step.steps ?? []),
        ]);
      return [...listSteps(check?.steps ?? []), ...(check?.unconverted ?? [])].map(
        ({ sourcePath, reason }) => `${sourcePath} ${reason}`,
      );
    });
    const manual = [
      ...new Set(
        run.items
          .filter(({ conversion }) => conversion === ImportConversion.manual)
          .map(({ sourcePath, reason }) => `${sourcePath} ${reason}`),
      ),
    ];

    expect(manual.length).toBeGreaterThan(0);
    expect(manual.filter((key) => markers.filter((marker) => marker === key).length !== 1)).toEqual(
      [],
    );
    expect(markers.filter((marker) => !manual.includes(marker))).toEqual([]);
    expect(run.context.markers).toHaveLength(markers.length);
  });

  it('converts a condition with known fields, so it holds no marker', async () => {
    const run = await runImportPipeline(join(fixturesRoot, 'coverage-bucket'), fixedClock);
    const check = run.plannedFiles.find(({ path }) => path === 'every-step-type.monitor.yml');
    const block = check?.check?.steps.find((step) => step.if !== undefined);

    expect(block?.if).toEqual({ left: '{{userId}}', is: 'equals', right: '12345' });
    expect(block?.steps?.some((step) => step.unconverted !== undefined)).toBe(false);
  });
});

describe('the Runscope import of a test whose name is not a slug', () => {
  it('counts the test once, under its check name, and names the Runscope test in the report', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-renamed-'));
    try {
      cpSync(join(fixturesRoot, 'auth-chain-bucket'), directory, { recursive: true });
      rmSync(join(directory, 'expected'), { recursive: true });
      const testsPath = join(directory, 'tests.json');
      writeFileSync(
        testsPath,
        readFileSync(testsPath, 'utf8').replace('"token-then-resource"', '"Token Then Resource"'),
      );
      const run = await runImportPipeline(directory, fixedClock);
      const report = run.plannedFiles.at(-1)?.text ?? '';

      expect(run.fidelity.map((test) => test.test)).toEqual([
        'basic-auth-admin',
        'header-secrets',
        'token-then-resource',
      ]);
      expect(run.fidelity.find((test) => test.test === 'token-then-resource')?.steps).toBe(4);
      expect(run.fidelity.reduce((sum, test) => sum + test.steps, 0)).toBe(11);
      expect(report).toContain(
        'The Runscope test "Token Then Resource" becomes the check token-then-resource.',
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
