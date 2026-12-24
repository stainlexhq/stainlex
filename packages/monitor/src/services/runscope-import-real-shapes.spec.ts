import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IClock } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { stainlexVersion } from '../../../core/src/constants/stainlex-version.constant.js';
import type { IRunscopeImportOutcome } from '../interfaces/i-runscope-import-outcome.js';
import { createRunscopeImportService } from '../runscope-import.wiring.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { buildCheckFileLoader } from './check-file-loader.spec-support.js';

/**
 * The import-hardening gate (F48, 2026-12-12): a hand-written bucket export with every shape a real Runscope export
 * showed (a 2019 bucket export and 31 public exports, read as evidence and never copied). A string `version`, `null`
 * description, assertion values, trigger token, variable name and `multipart_form`, plain-string scripts and header
 * values, `not_empty`, a subtest of a test the import lacks, Basic auth built from variables, and literal secrets that
 * must move to env (fix round 3): a literal Basic password, a 32-hex `x-functions-key` header, a hex `?key=` query
 * value, a `pwd` password with symbols, a hex `merchantKey`, an `apiKey`, a Bearer token and a JWT. One step's
 * extraction has a `null` name, as in the public exports; it is left out with changes, since nothing could read it.
 * Names, paths and bodies are neutral: only the shapes are reproduced.
 */

const sentinels = new SecretSentinelScanner(1);
const [plantedPassword = ''] = sentinels.values;
/** Literal secrets the import must move to env: none may appear in any file it writes. */
const mustMove = {
  functionsKey: '9f86d081884c7d659a2feaa0c55ad015',
  queryKey: '9f86d081884c7d659a2feaa0c55ad016',
  password: 'S3cr3t!Passw0rd#2024xyz',
  merchantKey: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
  apiKey: 'aZ3kP9xQ7mR2tW5yB8nC1vD4',
  bearer: 'Bearer f00dfeed0123456789abcdef',
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwcm9iZSJ9.c2lnbmF0dXJlLXByb2Jl',
};
const missingUuid = '00000000-0000-4000-8000-0000000000b2';
const fixedClock: IClock = { now: () => new Date('2026-12-12T00:00:00.000Z') };
const directory = mkdtempSync(join(tmpdir(), 'stainlex-real-shapes-'));

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

/** A request step with the keys and value shapes a real export writes. */
const requestStep = (method: string, path: string, extra: object = {}): object => ({
  step_type: 'request',
  skipped: false,
  method,
  url: `{{baseUrl}}${path}`,
  note: '',
  headers: { Accept: ['application/json'], 'X-Client': 'monitor' },
  form: {},
  args: {},
  body: '',
  data: '',
  binary_body: null,
  graphql_body: {},
  multipart_form: null,
  auth: { auth_type: 'basic', username: '{{accountMail}}', password: '{{accountSecret}}' },
  'auth.username': '{{accountMail}}',
  'auth.password': '{{accountSecret}}',
  variables: [],
  assertions: [
    { source: 'response_status', comparison: 'equal_number', value: 200 },
    { source: 'response_json', comparison: 'is_a_number', property: 'Id', value: null },
    { source: 'response_json', comparison: 'not_empty', property: 'Name', value: null },
    { source: 'response_json', comparison: 'empty', property: 'Errors', value: null },
    { source: 'response_text', comparison: 'contains', value: 'Name' },
    { source: 'response_time', comparison: 'is_less_than', value: 1000 },
  ],
  scripts: ['const parsed = JSON.parse(response.body);\nvariables.set("widgetId", parsed.Id);'],
  before_scripts: [],
  ...extra,
});

const subtestStep = {
  step_type: 'subtest',
  skipped: false,
  test_uuid: missingUuid,
  bucket_key: 'otherbucket1',
  environment_uuid: '',
  use_parent_environment: true,
  trigger_token: null,
  params: [],
  note: '',
  assertions: [{ source: 'response_json', property: 'result', comparison: 'equal', value: 'pass' }],
  variables: [{ source: 'response_json', property: 'variables.accountMail', name: 'accountMail' }],
  scripts: [],
  before_scripts: [],
};

const tests = [
  {
    trigger_url: 'https://api.runscope.com/radar/00000000-0000-4000-8000-0000000000a1/trigger',
    name: 'Create Widget',
    version: '1.0',
    exported_at: 1700000000,
    description: null,
    steps: [
      subtestStep,
      requestStep('POST', 'widgets', { body: '{"Label":"{{widgetLabel}}","Size":3}' }),
      requestStep('GET', 'widgets/{{widgetId}}', {
        variables: [{ source: 'response_json', property: '', name: null }],
      }),
    ],
  },
  {
    trigger_url: 'https://api.runscope.com/radar/00000000-0000-4000-8000-0000000000a2/trigger',
    name: 'Get Accounts',
    version: '1.0',
    exported_at: 1700000000,
    description: 'Lists accounts.',
    steps: [
      requestStep('GET', 'accounts', {
        auth: { auth_type: 'basic', username: 'admin', password: plantedPassword },
        'auth.username': 'admin',
        'auth.password': plantedPassword,
      }),
      { step_type: 'pause', skipped: false, duration: 2, note: '' },
      requestStep('GET', `accounts?count=10&key=${mustMove.queryKey}`, {
        headers: { 'x-functions-key': [mustMove.functionsKey], Authorization: [mustMove.bearer] },
      }),
      requestStep('GET', 'accounts/{{accountId}}'),
      requestStep('PUT', 'accounts/{{accountId}}', {
        body: JSON.stringify({
          pwd: mustMove.password,
          merchantKey: mustMove.merchantKey,
          apiKey: mustMove.apiKey,
          session: mustMove.jwt,
          propertyKey: 'comment-prop',
        }),
      }),
      requestStep('DELETE', 'accounts/{{accountId}}'),
      requestStep('GET', 'accounts/{{accountId}}'),
    ],
  },
];

/** The subtest's target, hand-built: a bucket export holds it, its trigger uuid the subtest's `test_uuid`. */
const targetTest = {
  trigger_url: `https://api.runscope.com/radar/${missingUuid}/trigger`,
  name: 'Create Account',
  version: '1.0',
  exported_at: 1700000000,
  description: null,
  steps: [
    requestStep('POST', 'accounts', {
      auth: {},
      'auth.username': undefined,
      'auth.password': undefined,
      variables: [{ source: 'response_json', property: 'Mail', name: 'accountMail' }],
    }),
  ],
};

/** Imports the tests as one export file into a new folder, as the CLI does, writing every file. */
async function importTests(
  exportTests: readonly object[],
  folder: string,
): Promise<{ outcome: IRunscopeImportOutcome; outputDirectory: string }> {
  const exportPath = join(directory, `${folder}.json`);
  writeFileSync(exportPath, JSON.stringify(exportTests, null, 4));
  const outputDirectory = join(directory, folder);
  const outcome = await createRunscopeImportService({
    clock: fixedClock,
    httpRequester: { send: () => Promise.reject(new Error('a file import sends nothing')) },
    generatorVersion: stainlexVersion,
  }).importRunscope({
    filePaths: [exportPath],
    bucketKey: null,
    tokenVariable: 'RUNSCOPE_ACCESS_TOKEN',
    apiBaseUrl: 'http://127.0.0.1:9',
    outputDirectory,
    isDryRun: false,
    environment: {},
  });
  return { outcome, outputDirectory };
}

/** The steps, and those converted (unchanged or with changes), across every test. */
const countConverted = (outcome: IRunscopeImportOutcome): [number, number] => [
  outcome.fidelity.reduce((sum, test) => sum + test.steps, 0),
  outcome.fidelity.reduce((sum, test) => sum + test.unchanged + test.withChanges, 0),
];

describe('the Runscope import gate on real export shapes (F48, 2026-12-12)', () => {
  it('imports, writes no secret, grades a subtest whose target is missing manual, and lists its stub', async () => {
    const { outcome, outputDirectory } = await importTests(tests, 'partial');

    expect(outcome.diagnostics).toEqual([]);
    const written = readdirSync(outputDirectory).sort();
    expect(written).toEqual([
      'create-widget.monitor.yml',
      'environments.yml',
      'get-accounts.monitor.yml',
      'runscope-import-report.md',
      `runscope-test-${missingUuid}.monitor.yml`,
    ]);
    expect(await sentinels.scanFiles(written.map((name) => join(outputDirectory, name)))).toEqual(
      [],
    );
    const texts = written
      .map((name) => readFileSync(join(outputDirectory, name), 'utf8'))
      .join('\n');
    expect(Object.values(mustMove).filter((secret) => texts.includes(secret))).toEqual([]);
    expect(texts).not.toContain('comment-prop');
    expect(countConverted(outcome)).toEqual([10, 9]);

    const report = readFileSync(join(outputDirectory, 'runscope-import-report.md'), 'utf8');
    expect(report).toContain('## Subtest targets to import');
    expect(report).toContain(
      "Import the target test, then point each `use:` at the imported check's name",
    );
    expect(report).toContain(`\`${missingUuid}\` in bucket \`otherbucket1\``);
    const caller = readFileSync(join(outputDirectory, 'create-widget.monitor.yml'), 'utf8');
    expect(caller).toContain(`use: runscope-test-${missingUuid}`);
    expect(caller).toContain('basicAuth:');

    const load = buildCheckFileLoader().load(outputDirectory);
    expect(load.diagnostics.filter(({ code }) => code !== 'Monitor/CheckUnconverted')).toEqual([]);
    expect(load.diagnostics.map(({ severity }) => severity)).not.toContain('error');
    expect(load.checks.map((check) => check.file.name)).toContain('create-widget');
  });

  it('converts every step when the target is in the import, by the assumed trigger-uuid match (UNCONFIRMED)', async () => {
    const { outcome, outputDirectory } = await importTests([targetTest, ...tests], 'whole');

    expect(outcome.diagnostics).toEqual([]);
    expect(countConverted(outcome)).toEqual([11, 11]);
    expect(readdirSync(outputDirectory)).not.toContain(`runscope-test-${missingUuid}.monitor.yml`);
    const caller = readFileSync(join(outputDirectory, 'create-widget.monitor.yml'), 'utf8');
    expect(caller).toContain('use: create-account');
    expect(buildCheckFileLoader().load(outputDirectory).checks).toHaveLength(3);
  });
});
