import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Ajv } from 'ajv';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IMonitorBuildSource } from '../interfaces/i-monitor-build-source.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import { monitorCheckFileSchema } from '../schemas/monitor-check-file.schema.js';
import { GenerateChainService } from './generate-chain.service.js';
import { GenerateStepBuilderService } from './generate-step-builder.service.js';
import { MonitorGenerateService } from './monitor-generate.service.js';
import { buildApiModelFrom } from './operation-model.spec-support.js';

const here = dirname(fileURLToPath(import.meta.url));
const basicFixture = join(here, '..', '..', '..', 'conformance', 'fixtures', 'basic');
const buildSource: IMonitorBuildSource = {
  startDirectory: '.',
  configOverride: null,
  specOverrides: [],
  isVerbose: false,
  allowRemoteRefs: false,
};
const sentinelSecret = 'sentinel-secret-value-9f3a';

describe('MonitorGenerateService', () => {
  let workDirectory = '';

  beforeEach(() => {
    workDirectory = mkdtempSync(join(tmpdir(), 'monitor-generate-'));
    cpSync(basicFixture, join(workDirectory, 'fixture'), { recursive: true });
  });

  afterEach(() => {
    rmSync(workDirectory, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  /** Edits a file of the fixture copy. */
  function editFixture(file: string, edit: (text: string) => string): void {
    const path = join(workDirectory, 'fixture', file);
    writeFileSync(path, edit(readFileSync(path, 'utf8')));
  }

  /** Generates into `out/<name>` of the work directory over the fixture copy as it is now. */
  async function generateInto(name: string): Promise<IMonitorWriteOutcome> {
    const apiModel = await buildApiModelFrom(join(workDirectory, 'fixture'));
    const service = new MonitorGenerateService(
      { load: (): Promise<IMonitorApiModel> => Promise.resolve(apiModel) },
      new GenerateStepBuilderService(new GenerateChainService()),
    );
    return service.generate({
      buildSource,
      outputDirectory: join(workDirectory, 'out', name),
      isDryRun: false,
    });
  }

  /** The text of the one file written into `out/<name>`. */
  function readOutput(name: string, file = 'accounts.monitor.yml'): string {
    return readFileSync(join(workDirectory, 'out', name, file), 'utf8');
  }

  it('writes the same bytes on two runs', async () => {
    const first = await generateInto('one');
    await generateInto('two');
    expect(first.isFailing).toBe(false);
    expect(first.writtenPaths).toEqual([
      `${join(workDirectory, 'out', 'one')}/accounts.monitor.yml`,
    ]);
    expect(readOutput('one')).toBe(readOutput('two'));
    expect(readOutput('one')).not.toContain('\r');
  });

  it('uses the path parameter example for retrieve', async () => {
    editFixture('openapi.yml', (text) =>
      text.replace(
        "            type: string\n      responses:\n        '200':\n          description: The account.",
        "            type: string\n            example: acc_1\n      responses:\n        '200':\n          description: The account.",
      ),
    );
    await generateInto('example');
    const check = parse(readOutput('example')) as IMonitorCheckFile;
    expect(check.steps[1]).toMatchObject({
      call: 'accounts.retrieve',
      with: { account_id: 'acc_1' },
    });
    expect(check.steps[0]).not.toHaveProperty('extract');
    expect(check.steps[0]).toMatchObject({
      assert: [
        { source: 'status', is: 'greaterThanOrEqual', value: 200 },
        { source: 'status', is: 'lessThan', value: 300 },
        { matchesSchema: true },
      ],
    });
  });

  it('chains retrieve from list when no example exists', async () => {
    await generateInto('chained');
    const check = parse(readOutput('chained')) as IMonitorCheckFile;
    expect(check.steps[0]).toMatchObject({
      call: 'accounts.list',
      extract: [{ from: 'json', path: '$.data[0].id', as: 'account_id' }],
    });
    expect(check.steps[1]).toMatchObject({
      call: 'accounts.retrieve',
      with: { account_id: '{{account_id}}' },
    });
  });

  it('leaves out a retrieve with neither and names it', async () => {
    editFixture('stainless.yml', (text) =>
      text
        .replace(/pagination:\r?\n(?: {2}.*\r?\n)+/, '')
        .replace(
          'list: { endpoint: get /accounts, paginated: cursor_page }',
          'list: get /accounts',
        ),
    );
    const outcome = await generateInto('neither');
    const check = parse(readOutput('neither')) as IMonitorCheckFile;
    expect(check.steps.map((step) => step.call)).toEqual(['accounts.list']);
    expect(outcome.isFailing).toBe(false);
    expect(outcome.diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Monitor/GenerateMethodSkipped',
        expect.stringContaining('accounts.retrieve was left out') as string,
      ],
    ]);
  });

  it('writes no secret value', async () => {
    vi.stubEnv('CONFORMANCE_API_KEY', sentinelSecret);
    const outcome = await generateInto('secret');
    const text = readdirSync(join(workDirectory, 'out', 'secret'))
      .map((file) => readOutput('secret', file))
      .join('\n');
    expect(text).not.toContain(sentinelSecret);
    expect(text).not.toMatch(/bearer|authorization/i);
    expect(JSON.stringify(outcome)).not.toContain(sentinelSecret);
  });

  it('validates every generated file against the check-file schema', async () => {
    const outcome = await generateInto('schema');
    const validate = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
      monitorCheckFileSchema,
    );
    expect(outcome.writtenPaths.length).toBeGreaterThan(0);
    for (const path of outcome.writtenPaths) {
      const valid = validate(parse(readFileSync(path, 'utf8')));
      expect(validate.errors ?? []).toEqual([]);
      expect(valid).toBe(true);
    }
  });

  it('reports the planned path under the output directory on a dry run', async () => {
    const apiModel = await buildApiModelFrom(join(workDirectory, 'fixture'));
    const service = new MonitorGenerateService(
      { load: (): Promise<IMonitorApiModel> => Promise.resolve(apiModel) },
      new GenerateStepBuilderService(new GenerateChainService()),
    );
    const outcome = await service.generate({
      buildSource,
      outputDirectory: 'monitors/',
      isDryRun: true,
    });
    expect(outcome.plannedPaths).toEqual(['monitors/accounts.monitor.yml']);
    expect(outcome.writtenPaths).toEqual([]);
  });

  it('never overwrites a file and reports Monitor/ImportTargetExists', async () => {
    await generateInto('again');
    const second = await generateInto('again');
    expect(second.isFailing).toBe(true);
    expect(second.diagnostics.map(({ code }) => code)).toEqual(['Monitor/ImportTargetExists']);
  });
});
