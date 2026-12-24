import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { type IMockServer, PrismMockServer } from '@stainlex/mock-server';
import { TypeScriptWriter } from '@stainlex/target-typescript';
import {
  OutputFileWriterService,
  OutputWriteFailedException,
  TargetCheckStep,
} from '@stainlex/writer-kit';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * No silent gaps (design §3C): the SDK-model-stage findings `lint` and `build` both raise, through
 * the real composition root. A target with an unwritable shape is never written, so none of these
 * runs reaches a target's lint or test step.
 *
 * The `--skip-tests` runs at the end do reach the check step, with the check runner and the mock
 * server spied on so no Jest or Prism starts.
 */
describe('TargetBuildService through createStainlexCore (design §3C)', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-target-build-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Copies the acme fixture and applies an edit to one of its files.
   *
   * @returns a request for the copy.
   */
  function prepareFixture(file: string, edit: (text: string) => string): IBuildRequest {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const path = join(directory, file);
    writeFileSync(path, edit(readFileSync(path, 'utf8')));
    return {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
  }

  /** Adds a `constants.package` value to the acme config. */
  function addPackageConstant(text: string): string {
    return replaceOnce(
      text,
      'resources:\n',
      'constants:\n  package: { MAX_RETRIES: 3 }\nresources:\n',
    );
  }

  /** Where the fixture's workspace file sends the TypeScript output. */
  function outputPathOf(request: IBuildRequest): string {
    return join(request.startDirectory, 'out/typescript');
  }

  it('lint and build report the same Unsupported/NotYetWritten for a cookie-parameter method, located at its operation', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(
        text,
        '      create: post /accounts\n',
        '      create: post /accounts\n      audit: get /accounts/audit\n',
      ),
    );
    const specPath = join(request.startDirectory, 'openapi.yml');
    const auditPath = [
      '  /accounts/audit:',
      '    get:',
      '      parameters:',
      '        - { name: session, in: cookie, schema: { type: string } }',
      "      responses: { '204': { description: Audited. } }",
      '',
    ].join('\n');
    writeFileSync(
      specPath,
      replaceOnce(
        readFileSync(specPath, 'utf8'),
        '  /internal/health:\n',
        `${auditPath}  /internal/health:\n`,
      ),
    );

    const lintOutcome = await core.lint(request);
    const buildOutcome = await core.build(request);

    const lintGaps = lintOutcome.diagnostics.filter(
      ({ code }) => code === 'Unsupported/NotYetWritten',
    );
    expect(lintGaps).toHaveLength(1);
    expect(lintGaps[0]).toMatchObject({
      severity: 'error',
      target: 'typescript',
      location: { spec: { jsonPointer: '/paths/~1accounts~1audit/get' } },
    });
    expect(lintGaps[0]?.message).toContain('cannot include `accounts.audit` yet');
    expect(
      buildOutcome.diagnostics.filter(({ code }) => code === 'Unsupported/NotYetWritten'),
    ).toEqual(lintGaps);
    expect(lintOutcome.isFailing).toBe(true);
    expect(buildOutcome).toMatchObject({
      error: null,
      writtenTargets: [],
      failedTargets: ['typescript'],
      isFailing: true,
    });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('reports a Test/ValueOmitted Warning at lint for a body no value satisfies, from one inspection, and blocks no target (D4)', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(
        text,
        '      create: post /accounts\n',
        '      create: post /accounts\n      tag: post /accounts/tag\n',
      ),
    );
    const specPath = join(request.startDirectory, 'openapi.yml');
    const tagPath = [
      '  /accounts/tag:',
      '    post:',
      '      requestBody:',
      '        required: true',
      '        content:',
      '          application/json:',
      '            schema:',
      '              type: object',
      '              maxProperties: 1',
      '              required: [a, b]',
      '              properties: { a: { type: string }, b: { type: string } }',
      "      responses: { '204': { description: Tagged. } }",
      '',
    ].join('\n');
    writeFileSync(
      specPath,
      replaceOnce(
        readFileSync(specPath, 'utf8'),
        '  /internal/health:\n',
        `${tagPath}  /internal/health:\n`,
      ),
    );

    const inspect = vi.spyOn(TypeScriptWriter.prototype, 'inspect');

    const { diagnostics } = await core.lint(request);

    expect(inspect).toHaveBeenCalledTimes(1);

    const omissions = diagnostics.filter(({ code }) => code === 'Test/ValueOmitted');
    expect(omissions).toHaveLength(1);
    expect(omissions[0]).toMatchObject({
      severity: 'warning',
      target: 'typescript',
      location: { spec: { jsonPointer: '/paths/~1accounts~1tag/post' } },
    });
    expect(diagnostics.map(({ code }) => code)).not.toContain('Unsupported/NotYetWritten');
  });

  it('reports an Unsupported/ConstantNotEmitted Note per constants.package value a target does not emit, at its config key, and blocks no target', async () => {
    const request = prepareFixture('stainless.yml', (text) => addPackageConstant(text));
    vi.spyOn(TypeScriptWriter.prototype, 'inspect').mockReturnValue({
      shapes: [],
      warnings: [],
      unemittedConstants: ['MAX_RETRIES'],
    });

    const { diagnostics } = await core.lint(request);

    const notes = diagnostics.filter(({ code }) => code === 'Unsupported/ConstantNotEmitted');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      severity: 'note',
      target: 'typescript',
      location: { spec: null, config: { keyPath: 'constants.package.MAX_RETRIES' }, surface: null },
    });
    expect(diagnostics.map(({ code }) => code)).not.toContain('Unsupported/NotYetWritten');
  });

  it('raises no Unsupported/ConstantNotEmitted Note for the TypeScript target, which emits every constants.package value', async () => {
    const request = prepareFixture('stainless.yml', (text) => addPackageConstant(text));

    const { diagnostics } = await core.lint(request);

    expect(diagnostics.map(({ code }) => code)).not.toContain('Unsupported/ConstantNotEmitted');
  });

  it('an unknown README example param is ReadmeExample/UnknownProperty at lint', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(text, 'params: { name: Jane }', 'params: { name: Jane, nick: J }'),
    );

    const outcome = await core.lint(request);

    expect(
      outcome.diagnostics.find(({ code }) => code === 'ReadmeExample/UnknownProperty'),
    ).toMatchObject({
      severity: 'note',
      location: {
        spec: null,
        config: { keyPath: 'readme.example_requests.default.params.nick' },
        surface: null,
      },
    });
    expect(outcome.isFailing).toBe(false);
  });

  it('asks only generated targets: a skipped typescript raises no Unsupported/NotYetWritten', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(
        replaceOnce(
          text,
          '      create: post /accounts\n',
          '      create: post /accounts\n      card: get /x/{a}/{b}\n',
        ),
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, skip: true }',
      ),
    );
    const specPath = join(request.startDirectory, 'openapi.yml');
    const twoPathParameters = [
      '  /x/{a}/{b}:',
      '    get:',
      '      parameters:',
      '        - { name: a, in: path, required: true, schema: { type: string } }',
      '        - { name: b, in: path, required: true, schema: { type: string } }',
      "      responses: { '200': { description: OK } }",
      '',
    ].join('\n');
    writeFileSync(
      specPath,
      replaceOnce(
        readFileSync(specPath, 'utf8'),
        '  /internal/health:\n',
        `${twoPathParameters}  /internal/health:\n`,
      ),
    );

    const outcome = await core.lint(request);

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Unsupported/NotYetWritten');
  });

  it('locates a shape only the config makes at the key that makes it (m2)', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(text, '  accounts:\n', '  accounts:\n    custom: true\n'),
    );

    const outcome = await core.lint(request);

    expect(
      outcome.diagnostics.find(({ code }) => code === 'Unsupported/NotYetWritten')?.location,
    ).toMatchObject({
      spec: null,
      config: { keyPath: 'resources.accounts.custom' },
      surface: null,
    });
  });
  let stepsRun: TargetCheckStep[] = [];
  let mockServerStart: MockInstance<IMockServer['start']>;
  let readmeBlockCheck: MockInstance<ReadmeBlockCheckService['check']>;

  /**
   * Replaces the check runner, the README block check and the mock server with fakes that start
   * nothing, and records the steps run in `stepsRun` and the mock server's starts in
   * `mockServerStart`.
   *
   * @param passingSteps - the steps the fake check runner reports as passed.
   */
  function fakeChecks(passingSteps: readonly TargetCheckStep[]): void {
    stepsRun = [];
    vi.spyOn(CheckCommandRunnerService.prototype, 'run').mockImplementation(({ step }) => {
      stepsRun.push(step);
      return Promise.resolve(passingSteps.includes(step));
    });
    readmeBlockCheck = vi.spyOn(ReadmeBlockCheckService.prototype, 'check').mockResolvedValue();
    mockServerStart = vi
      .spyOn(PrismMockServer.prototype, 'start')
      .mockResolvedValue({ baseUrl: 'http://127.0.0.1:1', stop: () => Promise.resolve() });
  }

  it('with tests skipped, runs lint only, starts no mock server and raises Build/TestsSkipped', async () => {
    const request = {
      ...prepareFixture('stainless.yml', (text) => text),
      isTestStepSkipped: true,
    };
    fakeChecks([TargetCheckStep.lint]);

    const outcome = await core.build(request);

    expect(stepsRun).toEqual([TargetCheckStep.lint]);
    expect(mockServerStart).not.toHaveBeenCalled();
    const skipped = outcome.diagnostics.filter(({ code }) => code === 'Build/TestsSkipped');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ severity: 'note', target: 'typescript' });
    expect(skipped[0]?.message).toContain('typescript');
    expect(skipped[0]?.message).toContain('--skip-tests');
    expect(outcome).toMatchObject({ error: null, failedTargets: [], isFailing: false });
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript']);
    expect(existsSync(outputPathOf(request))).toBe(true);
  });

  it('writes api.md beside the SDK, listing the config methods it was built from (F34)', async () => {
    const request = {
      ...prepareFixture('stainless.yml', (text) => text),
      isTestStepSkipped: true,
    };
    fakeChecks([TargetCheckStep.lint]);

    await core.build(request);

    const apiMd = readFileSync(join(outputPathOf(request), 'api.md'), 'utf8');
    expect(apiMd).toContain('# Accounts');
    expect(apiMd).toContain(
      '<code title="get /accounts/{account_id}">client.accounts.<a href="./src/resources/accounts.ts">retrieve</a>',
    );
  });

  it('with tests skipped, still fails the build when lint fails, and raises no Build/TestsSkipped', async () => {
    const request = {
      ...prepareFixture('stainless.yml', (text) => text),
      isTestStepSkipped: true,
    };
    fakeChecks([]);

    const outcome = await core.build(request);

    expect(stepsRun).toEqual([TargetCheckStep.lint]);
    expect(mockServerStart).not.toHaveBeenCalled();
    expect(readmeBlockCheck).not.toHaveBeenCalled();
    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Build/TestsSkipped');
    expect(outcome).toMatchObject({ writtenTargets: [], failedTargets: ['typescript'] });
    expect(existsSync(outputPathOf(request))).toBe(false);
  });

  it('with tests skipped, raises no Build/TestsSkipped when the target cannot be committed', async () => {
    const request = {
      ...prepareFixture('stainless.yml', (text) => text),
      isTestStepSkipped: true,
    };
    fakeChecks([TargetCheckStep.lint]);
    vi.spyOn(OutputFileWriterService.prototype, 'commit').mockRejectedValue(
      new OutputWriteFailedException(outputPathOf(request), 'the rename failed'),
    );

    const outcome = await core.build(request);

    expect(outcome.error).toBeInstanceOf(OutputWriteFailedException);
    expect(outcome.writtenTargets).toEqual([]);
    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Build/TestsSkipped');
  });

  it('without the flag, runs lint then test against the mock server and raises no Build/TestsSkipped', async () => {
    const request = prepareFixture('stainless.yml', (text) => text);
    fakeChecks([TargetCheckStep.lint, TargetCheckStep.test]);

    const outcome = await core.build(request);

    expect(stepsRun).toEqual([TargetCheckStep.lint, TargetCheckStep.test]);
    expect(mockServerStart).toHaveBeenCalledTimes(1);
    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Build/TestsSkipped');
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript']);
  });

  it('writes CONTRIBUTING.md, SECURITY.md and CODEOWNERS beside the SDK when the config asks for them', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(
        text,
        'organization:',
        "codeflow: { code_owners: { /src/lib: ['@acme/sdk'] } }\norganization:",
      ),
    );
    fakeChecks([TargetCheckStep.lint, TargetCheckStep.test]);

    await core.build(request);

    const output = outputPathOf(request);
    expect(existsSync(join(output, 'CONTRIBUTING.md'))).toBe(true);
    expect(readFileSync(join(output, 'SECURITY.md'), 'utf8')).toContain('dev@acme.example');
    expect(readFileSync(join(output, 'CODEOWNERS'), 'utf8')).toBe('/src/lib @acme/sdk\n');
  });

  it('node_migration writes MIGRATION.md beside the SDK, and the three keys raise no Config/NotYetHonoured (M2c task 106)', async () => {
    const request = prepareFixture('stainless.yml', (text) =>
      replaceOnce(
        text,
        'typescript: { package_name: acme }',
        'typescript: { package_name: acme, options: { node_migration: { previous_version: 1.2.3, migrated_version: 2.0.0 } } }',
      ),
    );
    fakeChecks([TargetCheckStep.lint, TargetCheckStep.test]);

    const outcome = await core.build(request);

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Config/NotYetHonoured');
    const migration = readFileSync(join(outputPathOf(request), 'MIGRATION.md'), 'utf8');
    expect(migration).toContain('from version 1.2.3 to version 2.0.0.');
  });

  it('settings.license and settings.file_header reach the written SDK: LICENSE, the header on source files, none elsewhere (F34 acceptance 3)', async () => {
    const request = {
      ...prepareFixture(
        'stainless.yml',
        (text) => `${text}\nsettings:\n  license: MIT\n  file_header: Copyright Acme.\n`,
      ),
      isTestStepSkipped: true,
    };
    fakeChecks([TargetCheckStep.lint]);

    const outcome = await core.build(request);

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Config/NotYetHonoured');
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript']);
    const read = (path: string): string => readFileSync(join(outputPathOf(request), path), 'utf8');
    expect(read('LICENSE')).toContain('\nCopyright (c) acme\n\nPermission is hereby granted');
    expect(read('LICENSE')).not.toMatch(/<year>|<copyright holders>/);
    expect(JSON.parse(read('package.json'))).toMatchObject({ license: 'MIT' });
    expect(read('src/client.ts').startsWith('// Copyright Acme.\n\n// File generated')).toBe(true);
    expect(read('jest.config.ts').startsWith('// Copyright Acme.\n\n')).toBe(true);
    expect(read('scripts/test')).toContain('\n# Copyright Acme.\n');
    for (const path of ['README.md', 'LICENSE', 'package.json']) {
      expect(read(path), path).not.toContain('Copyright Acme.');
    }
  });

  it('the F35 test keys reach the written SDK: a skipped method, the spec bundled whatever upload_spec says, and the mock substitution noted (M2c task 121)', async () => {
    const request = {
      ...prepareFixture('stainless.yml', (text) =>
        replaceOnce(
          replaceOnce(
            text,
            'contact: dev@acme.example }',
            'contact: dev@acme.example, upload_spec: false }',
          ),
          'create: post /accounts',
          'create: { endpoint: post /accounts, skip_test_reason: needs fixtures }',
        ).concat('\nsettings:\n  mock_server: steady\n'),
      ),
      isTestStepSkipped: true,
    };
    fakeChecks([TargetCheckStep.lint]);

    const outcome = await core.build(request);

    const codes = outcome.diagnostics.map(({ code }) => code);
    expect(codes).not.toContain('Config/NotYetHonoured');
    expect(codes).toContain('Config/MockServerSubstituted');
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript']);
    const output = outputPathOf(request);
    expect(existsSync(join(output, 'scripts/mock-spec.json'))).toBe(true);
    const tests = readFileSync(join(output, 'tests/api-resources/accounts.test.ts'), 'utf8');
    expect(tests).toContain("test('retrieve: only required params'");
    expect(tests).toMatch(
      /\/\/ skipped: needs fixtures\n\s*test\.skip\('create: only required params', async \(\) => \{\}\);/,
    );
  });
});

/**
 * Gate TS-6 (OD-61, OD-63): every TypeScript block of the README is type-checked against the built
 * SDK, one unit per block in the check directory, by one real tsc. One build turns on every section
 * Tasks 132 and 133a added; lint and test are faked so only the README tsc starts. The `headline` slot's
 * `response_property` names a property the response does not have: it is dropped with a Note before
 * the check, so the usage block logs the whole response. The `errors` slot passes a number for a
 * string path param, the one block that genuinely does not compile, so real tsc must fail it.
 */
describe('TargetBuildService: README blocks type-check against the built SDK (F34, Gate TS-6)', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-readme-blocks-'));
  const directory = join(temporaryRoot, 'cards');
  let outcome: IBuildOutcome;
  let readme = '';

  /**
   * A cards API: a cursor-id list, a retrieve and replace of a model used on both sides, a dual-mode
   * streaming message create and a multipart file upload.
   */
  const cardsSpec = [
    'openapi: 3.0.3',
    'info: { title: Cards, version: 1.0.0 }',
    'paths:',
    '  /cards:',
    '    get:',
    '      parameters:',
    '        - { name: starting_after, in: query, schema: { type: string } }',
    '      responses:',
    '        "200":',
    '          description: A page of cards.',
    '          content:',
    '            application/json:',
    '              schema:',
    '                type: object',
    '                required: [data, has_more]',
    '                properties:',
    "                  data: { type: array, items: { $ref: '#/components/schemas/Card' } }",
    '                  has_more: { type: boolean }',
    '  /cards/{card_id}:',
    '    get:',
    '      parameters:',
    '        - { name: card_id, in: path, required: true, schema: { type: string } }',
    '      responses:',
    '        "200":',
    '          description: A card.',
    '          content:',
    '            application/json:',
    "              schema: { $ref: '#/components/schemas/Card' }",
    '    put:',
    '      parameters:',
    '        - { name: card_id, in: path, required: true, schema: { type: string } }',
    '      requestBody:',
    '        content:',
    '          application/json:',
    '            schema:',
    '              type: object',
    '              required: [card]',
    "              properties: { card: { $ref: '#/components/schemas/Card' } }",
    '      responses:',
    '        "200":',
    '          description: A card.',
    '          content:',
    '            application/json:',
    "              schema: { $ref: '#/components/schemas/Card' }",
    '  /messages:',
    '    post:',
    '      requestBody:',
    '        content:',
    '          application/json:',
    '            schema: { type: object, required: [model], properties: { model: { type: string }, stream: { type: boolean } } }',
    '      responses:',
    '        "200":',
    '          description: A message, or its events.',
    '          content:',
    "            application/json: { schema: { $ref: '#/components/schemas/Card' } }",
    '            text/event-stream: { schema: { type: string } }',
    '  /files:',
    '    post:',
    '      requestBody:',
    '        required: true',
    '        content:',
    '          multipart/form-data:',
    '            schema:',
    '              type: object',
    '              required: [file, purpose]',
    '              properties: { file: { type: string, format: binary }, purpose: { type: string } }',
    '      responses:',
    '        "200":',
    '          description: The uploaded file.',
    '          content:',
    "            application/json: { schema: { $ref: '#/components/schemas/Card' } }",
    'components:',
    '  schemas:',
    '    Card:',
    '      type: object',
    '      required: [id, label]',
    '      properties:',
    '        id: { type: string, readOnly: true }',
    '        label: { type: string }',
    '',
  ].join('\n');

  /**
   * Every README slot Task 132 renders, the browser opt-in, a cursor-id pagination scheme, and a
   * `headline` whose `response_property` the card does not have.
   */
  const cardsConfig = [
    'organization: { name: acme, docs: https://docs.acme.example, contact: dev@acme.example }',
    'environments: { production: https://api.acme.example }',
    'client_settings:',
    '  opts:',
    '    api_key: { type: string, read_env: ACME_API_KEY }',
    'pagination:',
    '  - name: cursor_id_page',
    '    type: cursor_id',
    '    request:',
    '      starting_after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_id_param } }',
    '    response:',
    '      data:',
    '        type: array',
    '        x-stainless-pagination-property: { purpose: items }',
    '        items:',
    '          type: object',
    '          properties:',
    '            id: { type: string, x-stainless-pagination-property: { purpose: cursor_item_id } }',
    '      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }',
    'resources:',
    '  cards:',
    '    models: { card: Card }',
    '    methods:',
    '      list: get /cards',
    '      retrieve: get /cards/{card_id}',
    '      replace: put /cards/{card_id}',
    '  messages:',
    '    methods:',
    '      create: { endpoint: post /messages, streaming: { param_discriminator: stream } }',
    '  files:',
    '    methods:',
    '      upload: post /files',
    'readme:',
    '  example_requests:',
    "    headline: { endpoint: 'get /cards/{card_id}', params: { card_id: c1 }, response_property: nope }",
    "    default: { endpoint: 'put /cards/{card_id}', params: { card_id: c1, card: { id: c1, label: Gold } } }",
    "    errors: { endpoint: 'get /cards/{card_id}', params: { card_id: 5 } }",
    "    raw_response: { endpoint: 'get /cards/{card_id}', params: { card_id: c1 } }",
    "    default_headers: { endpoint: 'get /cards/{card_id}', params: { card_id: c1 } }",
    "    http_agent: { endpoint: 'get /cards/{card_id}', params: { card_id: c1 } }",
    "    nested_params: { endpoint: 'put /cards/{card_id}', params: { card_id: c1, card: { label: Gold } } }",
    '    pagination: { endpoint: get /cards, assign_to: card }',
    '    streaming: { endpoint: post /messages, params: { model: claude } }',
    '    file_uploads: { endpoint: post /files, params: { purpose: fine-tune }, file_param: file }',
    'targets:',
    '  typescript:',
    '    package_name: acme',
    '    options:',
    '      browser: { state: dangerous_allow }',
    '',
  ].join('\n');

  /** The README's TypeScript blocks, without their fences. */
  function readmeBlocks(): string[] {
    return readme
      .split('```ts\n')
      .slice(1)
      .map((block) => block.split('```')[0] ?? '');
  }

  /** The `ReadmeExample/TypeCheckFailed` findings of the build. */
  function typeCheckFailures(): IBuildOutcome['diagnostics'] {
    return outcome.diagnostics.filter(({ code }) => code === 'ReadmeExample/TypeCheckFailed');
  }

  beforeAll(async () => {
    cpSync(fixtureDirectory, directory, { recursive: true });
    writeFileSync(join(directory, 'openapi.yml'), cardsSpec);
    writeFileSync(join(directory, 'stainless.yml'), cardsConfig);
    vi.spyOn(CheckCommandRunnerService.prototype, 'run').mockResolvedValue(true);
    outcome = await core.build({ ...createAcmeBuildRequest(directory), isTestStepSkipped: true });
    vi.restoreAllMocks();
    readme = readFileSync(join(directory, 'out/typescript/README.md'), 'utf8');
  }, 180_000);

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('renders every section Tasks 132 and 133a added, each with its block (OD-63)', () => {
    for (const heading of [
      '## Usage',
      '### Nested params',
      '## Handling errors',
      '### Retries',
      '### Timeouts',
      '## Pagination',
      '### Raw responses',
      '### Logging',
      '### Calling an endpoint that has no method',
      '### Configuring the HTTP client',
      '### Default headers',
      '### Browser support',
      '## Streaming responses',
      '## File uploads',
    ]) {
      expect(readme, heading).toContain(heading);
    }
    expect(readme).toContain('dangerouslyAllowBrowser: true');
    // One block per section, two for pagination.
    expect(readmeBlocks()).toHaveLength(15);
    expect(readme).toContain("client.messages.create({ model: 'claude', stream: true })");
    expect(readme).toContain("file: fs.createReadStream('my/file.txt'), purpose: 'fine-tune'");
  });

  it('type-checks every block of every section: the errors block passing a number for a string path param is the only failure', () => {
    expect(typeCheckFailures().map(({ message }) => message)).toEqual([
      expect.stringMatching(
        /^README block \d+ \(Handling errors\) does not type-check: README\.md:\d+:\d+ TS2345 Argument of type 'number' is not assignable to parameter of type 'string'\.$/,
      ),
    ]);
    expect(readme).toContain('  console.log(response);');
    expect(readme).not.toContain('response.nope');
  });

  it('the both-sided model readOnly request example compiles against the XParam types (OD-63, pinned)', () => {
    const call = "client.cards.replace('c1', { card: { label: 'Gold' } }";
    const blocks = readmeBlocks();
    const retries = blocks.find((block) => block.includes('maxRetries: 0'));
    const timeouts = blocks.find((block) => block.includes('timeout: 20 * 1000'));

    expect(retries).toContain(`${call}, { maxRetries: 5 })`);
    expect(timeouts).toContain(`${call}, { timeout: 5 * 1000 })`);
    expect(typeCheckFailures().map(({ message }) => message)).not.toContainEqual(
      expect.stringMatching(/\((Retries|Timeouts)\)/),
    );
  });

  it('an unknown response_property raises one ReadmeExample/UnknownResponseProperty Note at its key and the README still builds (F34)', () => {
    const findings = outcome.diagnostics.filter(
      ({ code }) => code === 'ReadmeExample/UnknownResponseProperty',
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'note',
      location: { config: { keyPath: 'readme.example_requests.headline.response_property' } },
    });
    expect(readme).toContain('  console.log(response);');
  });

  it('a block that does not compile raises ReadmeExample/TypeCheckFailed at its README line and fails the build, which still writes the README', () => {
    const readmeLine = readme.split('\n').findIndex((line) => line.includes('retrieve(5')) + 1;

    expect(readmeLine).toBeGreaterThan(0);
    expect(typeCheckFailures()[0]).toMatchObject({
      severity: 'error',
      target: 'typescript',
      location: { spec: null, config: null, surface: null },
    });
    expect(typeCheckFailures()[0]?.message).toContain(`README.md:${readmeLine}:`);
    expect(outcome).toMatchObject({ error: null, failedTargets: [], isFailing: true });
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript']);
    expect(existsSync(join(directory, 'out/typescript/README.md'))).toBe(true);
    // The units live only in the check-only directory: the shipped SDK has none (OD-61).
    expect(existsSync(join(directory, 'out/typescript/readme'))).toBe(false);
    expect(existsSync(join(directory, 'out/typescript/tsconfig.readme.json'))).toBe(false);
  });
});
