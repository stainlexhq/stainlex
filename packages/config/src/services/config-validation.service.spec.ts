import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  FixOperationKind,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';
import type { IStainlessConfig } from '../interfaces/i-stainless-config.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/', import.meta.url),
);
const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);

interface IValidationOutcome {
  config: IStainlessConfig | null;
  diagnostics: readonly IDiagnostic[];
}

/**
 * Loads a fixture and validates it.
 *
 * @param fixtureName - file name under `test/fixtures/config/`.
 * @returns the validated config (or `null`) and every diagnostic raised.
 */
function validateFixture(fixtureName: string): IValidationOutcome {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, fixtureName),
    collector,
  );
  const config = configModule.configValidationService.validate(document, collector);
  return { config, diagnostics: collector.list() };
}

/**
 * Asserts that validating a fixture returns no config and exactly one schema error, for the
 * missing `organization`, at the start of the file.
 *
 * @param fixtureName - file name under `test/fixtures/config/`.
 */
function expectOnlyMissingOrganization(fixtureName: string): void {
  const { config, diagnostics } = validateFixture(fixtureName);

  expect(config).toBeNull();
  expect(diagnostics).toEqual([
    {
      code: 'Config/SchemaViolation',
      severity: DiagnosticSeverity.error,
      message: "organization: must have required property 'organization'.",
      location: {
        spec: null,
        config: {
          file: join(fixtureDirectory, fixtureName),
          line: 1,
          column: 1,
          keyPath: 'organization',
        },
        surface: null,
      },
      target: null,
      fix: null,
    },
  ]);
}

/**
 * Validates data in place of a fixture's own, keeping that fixture's (empty) positions.
 *
 * @param data - the parsed config to validate.
 * @returns the validated config (or `null`) and every diagnostic raised.
 */
function validateData(data: unknown): IValidationOutcome {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, 'empty.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate({ ...document, data }, collector);
  return { config, diagnostics: collector.list() };
}

/** The sections a config may leave out, so a test wanting zero diagnostics writes them itself. */
const defaultedSections = { environments: {}, resources: {}, readme: {} };

/**
 * Lists each diagnostic's code and key path.
 *
 * @param diagnostics - findings to summarise.
 * @returns one `[code, keyPath]` pair per finding.
 */
function summarise(diagnostics: readonly IDiagnostic[]): Array<Array<string | undefined>> {
  return diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.location.config?.keyPath]);
}

describe('ConfigValidationService', () => {
  it('an empty stainless.yml yields one schema error for organization and no exception', () => {
    expectOnlyMissingOrganization('empty.yml');
  });

  it('a stainless.yml holding only comments is treated as empty', () => {
    expectOnlyMissingOrganization('comments-only.yml');
  });

  it('returns the typed, frozen config and accepts keys the schema does not model', () => {
    const { config, diagnostics } = validateFixture('honoured-only.yml');

    expect(diagnostics).toEqual([]);
    expect(config?.organization.name).toBe('acme');
    expect(config?.targets?.typescript?.package_name).toBe('acme-sdk');
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config?.organization)).toBe(true);
  });

  it.each([
    ['organization.docs', { organization: { name: 'acme', docs: null } }],
    ['organization.contact', { organization: { name: 'acme', contact: null } }],
    ['targets', { organization: { name: 'acme' }, targets: null }],
    ['targets.typescript', { organization: { name: 'acme' }, targets: { typescript: null } }],
    [
      'targets.typescript.package_name',
      { organization: { name: 'acme' }, targets: { typescript: { package_name: null } } },
    ],
    [
      'targets.typescript.skip',
      {
        organization: { name: 'acme' },
        targets: { typescript: { skip: null, package_name: 'x' } },
      },
    ],
  ])('rejects a null %s instead of typing it as present', (keyPath, data) => {
    const { config, diagnostics } = validateData(data);

    expect(config).toBeNull();
    expect(
      diagnostics.map((diagnostic) => [
        diagnostic.code,
        diagnostic.location.config?.keyPath,
        diagnostic.message,
      ]),
    ).toEqual([['Config/SchemaViolation', keyPath, `${keyPath}: must not be empty or null.`]]);
  });

  it('accepts a skipped target with no package_name, because only an enabled target needs one', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      targets: { typescript: { skip: true } },
    });

    expect(diagnostics).toEqual([]);
    expect(config?.targets?.typescript?.skip).toBe(true);
  });

  it('requires package_name of an enabled target, with one finding', () => {
    const { diagnostics } = validateData({
      organization: { name: 'acme' },
      targets: { typescript: { skip: false } },
    });

    expect(
      diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.location.config?.keyPath]),
    ).toEqual([['Config/SchemaViolation', 'targets.typescript.package_name']]);
  });

  it('places a violation at the offending key', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(
      join(fixtureDirectory, 'misspelled-target.yml'),
      collector,
    );
    const invalidDocument = {
      ...document,
      data: { organization: { name: 5 }, targets: { typescript: {} } },
    };

    expect(configModule.configValidationService.validate(invalidDocument, collector)).toBeNull();
    expect(
      collector.list().map((diagnostic) => [diagnostic.code, diagnostic.location.config?.keyPath]),
    ).toEqual([
      ['Config/SchemaViolation', 'organization.name'],
      ['Config/SchemaViolation', 'targets.typescript.package_name'],
    ]);
    expect(collector.list()[0]?.location.config?.line).toBe(2);
  });

  it('raises Config/DuplicateKey at the repeated key', () => {
    const { diagnostics } = validateFixture('duplicate-key.yml');

    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'Config/DuplicateKey',
        severity: DiagnosticSeverity.error,
        location: {
          spec: null,
          config: {
            file: join(fixtureDirectory, 'duplicate-key.yml'),
            line: 3,
            column: 3,
            keyPath: 'organization.name',
          },
          surface: null,
        },
      }),
    ]);
  });

  it('rejects an empty edition key and an undocumented normalizer or package manager', () => {
    const { config, diagnostics } = validateData({
      organization: { name: 'Acme' },
      edition: null,
      settings: { normalizer: 'v3' },
      targets: { typescript: { package_name: 'acme', options: { package_manager: 'bun' } } },
    });

    expect(config).toBeNull();
    expect(diagnostics.map((diagnostic) => diagnostic.location.config?.keyPath)).toEqual([
      'edition',
      'settings.normalizer',
      'targets.typescript.options.package_manager',
    ]);
  });

  it('accepts methods and models in shorthand and object form, typing environments and opts', () => {
    const { config, diagnostics } = validateData({
      organization: { name: 'acme' },
      readme: {},
      environments: { production: 'https://api.acme.example' },
      client_settings: { opts: { api_key: { type: 'string', read_env: 'ACME_API_KEY' } } },
      resources: {
        accounts: {
          models: { account: 'Account', card: { openapi_uri: '#/components/schemas/Card' } },
          methods: { retrieve: 'get /accounts/{id}', list: { endpoint: 'get /accounts' } },
        },
      },
    });

    expect(diagnostics).toEqual([]);
    expect(config?.environments?.production).toBe('https://api.acme.example');
    expect(config?.client_settings?.opts?.api_key?.read_env).toBe('ACME_API_KEY');
    expect(config?.resources?.accounts?.methods?.retrieve).toBe('get /accounts/{id}');
  });

  it('rejects a client option with no type and a method that is neither a string nor an object', () => {
    const { config, diagnostics } = validateData({
      organization: { name: 'acme' },
      client_settings: { opts: { api_key: { read_env: 'ACME_API_KEY' } } },
      resources: { accounts: { methods: { retrieve: 42 } } },
    });

    expect(config).toBeNull();
    expect(diagnostics.map((diagnostic) => diagnostic.location.config?.keyPath)).toEqual([
      'client_settings.opts.api_key.type',
      'resources.accounts.methods.retrieve',
      'resources.accounts.methods.retrieve',
      'resources.accounts.methods.retrieve',
    ]);
  });
  it('types readme.example_requests.default and rejects a request with no endpoint, at the endpoint key', () => {
    const valid = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      readme: {
        example_requests: {
          default: {
            type: 'request',
            endpoint: 'post /accounts',
            params: { name: 'Jane', address: { city: 'Leeds', lines: ['1', '2'] }, nickname: null },
          },
        },
      },
    });
    const invalid = validateData({
      organization: { name: 'acme' },
      readme: { example_requests: { default: { type: 'request', params: { name: 'Jane' } } } },
    });

    expect(valid.diagnostics).toEqual([]);
    expect(valid.config?.readme?.example_requests?.default?.endpoint).toBe('post /accounts');
    expect(invalid.config).toBeNull();
    expect(invalid.diagnostics.map((diagnostic) => diagnostic.location.config?.keyPath)).toEqual([
      'readme.example_requests.default.endpoint',
    ]);
  });

  it('timeout: "fast" validates, because the SDK model owns the duration grammar (F12, M2a task 28)', () => {
    const { config, diagnostics } = validateFixture('timeout-not-a-duration.yml');

    expect(diagnostics.map(({ code }) => code)).not.toContain('Config/SchemaViolation');
    expect(config?.client_settings?.default_timeout).toBe('fast');
  });

  it('a client default_timeout of a boolean is still Config/SchemaViolation', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      client_settings: { default_timeout: true },
    });

    expect(config).toBeNull();
    expect(
      diagnostics.map(({ code, location }) => [code, location.config?.keyPath]),
    ).toContainEqual(['Config/SchemaViolation', 'client_settings.default_timeout']);
  });

  it('a negative retry count or delay is Config/SchemaViolation at its key (F12, M2a task 28)', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      client_settings: {
        default_retries: { max_retries: -1, initial_delay_seconds: -0.5, max_delay_seconds: -3 },
      },
      resources: {
        cards: {
          methods: {
            list: { endpoint: 'get /cards', default_request_options: { max_retries: -1 } },
          },
        },
      },
    });

    expect(config).toBeNull();
    expect(
      diagnostics
        .map(({ code, location }) => [code, location.config?.keyPath])
        .filter(([, keyPath]) => keyPath?.includes('.default_') === true),
    ).toEqual([
      ['Config/SchemaViolation', 'client_settings.default_retries.max_retries'],
      ['Config/SchemaViolation', 'client_settings.default_retries.initial_delay_seconds'],
      ['Config/SchemaViolation', 'client_settings.default_retries.max_delay_seconds'],
      [
        'Config/SchemaViolation',
        'resources.cards.methods.list.default_request_options.max_retries',
      ],
    ]);
  });

  it('zero retries, zero delays and a fractional method max_retries validate', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      client_settings: {
        default_retries: { max_retries: 0, initial_delay_seconds: 0, max_delay_seconds: 0 },
      },
      resources: {
        cards: {
          methods: {
            list: { endpoint: 'get /cards', default_request_options: { max_retries: 1.5 } },
          },
        },
      },
    });

    expect(diagnostics).toEqual([]);
    expect(config).not.toBeNull();
  });

  it('a method timeout of a boolean is still Config/SchemaViolation', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      resources: {
        cards: {
          methods: {
            list: { endpoint: 'get /cards', default_request_options: { timeout: true } },
          },
        },
      },
    });

    expect(config).toBeNull();
    expect(
      diagnostics.map(({ code, location }) => [code, location.config?.keyPath]),
    ).toContainEqual([
      'Config/SchemaViolation',
      'resources.cards.methods.list.default_request_options.timeout',
    ]);
  });

  it('settings.normalizer: v2 validates', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      settings: { normalizer: 'v2' },
    });

    expect(diagnostics).toEqual([]);
    expect(config?.settings?.normalizer).toBe('v2');
  });

  it('a deprecated map key that is neither default nor a language is Config/SchemaViolation', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      resources: {
        accounts: {
          deprecated: { default: 'Gone.', node: 'Use wallets.' },
          methods: { list: { endpoint: 'get /accounts', deprecated: { typescirpt: 'Typo.' } } },
        },
      },
    });

    expect(config).toBeNull();
    expect(new Set(diagnostics.map((diagnostic) => diagnostic.code))).toEqual(
      new Set(['Config/SchemaViolation']),
    );
    expect(summarise(diagnostics)).toContainEqual([
      'Config/SchemaViolation',
      'resources.accounts.methods.list.deprecated.typescirpt',
    ]);
    expect(summarise(diagnostics)).not.toContainEqual([
      'Config/SchemaViolation',
      'resources.accounts.methods.list.deprecated',
    ]);
    expect(
      diagnostics.every((diagnostic) =>
        (diagnostic.location.config?.keyPath ?? '').startsWith('resources.accounts.methods.list'),
      ),
    ).toBe(true);
  });

  it('client_setings is one Config/UndocumentedKey warning and no Config/SchemaViolation', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const document = configModule.configLoaderService.load(
      join(fixtureDirectory, 'misspelled-client-settings.yml'),
      collector,
    );
    configModule.configValidationService.validate(document, collector);
    configModule.unhonouredKeyReportService.report({
      document,
      enabledTargets: ['typescript'],
      shippedTargets: ['typescript'],
      collector,
    });

    expect(
      collector
        .list()
        .filter((diagnostic) => diagnostic.severity !== DiagnosticSeverity.note)
        .map((diagnostic) => [diagnostic.code, diagnostic.severity]),
    ).toEqual([['Config/UndocumentedKey', DiagnosticSeverity.warning]]);
  });

  it('openapi.transformations raises Config/Deprecated naming openapi.transforms', () => {
    const { config, diagnostics } = validateFixture('deprecated-openapi-transformations.yml');

    expect(diagnostics).toEqual([
      {
        code: 'Config/Deprecated',
        severity: DiagnosticSeverity.note,
        message: 'openapi.transformations is deprecated; use openapi.transforms.',
        location: {
          spec: null,
          config: {
            file: join(fixtureDirectory, 'deprecated-openapi-transformations.yml'),
            line: 7,
            column: 3,
            keyPath: 'openapi.transformations',
          },
          surface: null,
        },
        target: null,
        fix: 'Rename openapi.transformations to openapi.transforms.',
      },
    ]);
    expect(config).toMatchObject({ openapi: { transforms: [{ command: 'remove' }] } });
  });

  it('reads both spellings of a deprecated key, the new one winning', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      settings: { disable_tests: true, disable_mock_tests: false },
      openapi: {
        transformations: [{ command: 'remove', reason: 'old' }],
        transforms: [{ command: 'copy', reason: 'new' }],
      },
    });

    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Config/Deprecated',
        'openapi.transformations is deprecated and ignored, because openapi.transforms is set.',
      ],
      [
        'Config/Deprecated',
        'settings.disable_tests is deprecated and ignored, because settings.disable_mock_tests is set.',
      ],
    ]);
    expect(config).toMatchObject({
      settings: { disable_mock_tests: false },
      openapi: { transforms: [{ command: 'copy', reason: 'new' }] },
    });
  });

  it('a config with only organization raises Config/DefaultApplied for environments, resources and readme', () => {
    const { config, diagnostics } = validateFixture('organization-only.yml');

    expect(summarise(diagnostics)).toEqual([
      ['Config/DefaultApplied', 'environments'],
      ['Config/DefaultApplied', 'resources'],
      ['Config/DefaultApplied', 'readme'],
    ]);
    expect(diagnostics.every((diagnostic) => diagnostic.severity === DiagnosticSeverity.note)).toBe(
      true,
    );
    expect(config).toMatchObject({ environments: {}, resources: {}, readme: {} });
    expect(Object.isFrozen(config?.resources)).toBe(true);
    expect(diagnostics[0]?.patch).toEqual({
      operations: [{ kind: FixOperationKind.set, keyPath: 'environments', value: {} }],
    });
  });

  it('a BOM-prefixed CRLF config with the Stainless $schema modeline validates with zero diagnostics', () => {
    // .gitattributes normalises fixtures to LF, so the BOM and CRLF are added here, not stored.
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-config-'));
    try {
      const path = join(directory, 'stainless.yml');
      const content = readFileSync(join(fixtureDirectory, 'modeline-complete.yml'), 'utf8');
      writeFileSync(path, `\uFEFF${content.replaceAll('\n', '\r\n')}`);
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const document = configModule.configLoaderService.load(path, collector);
      const config = configModule.configValidationService.validate(document, collector);

      expect(config?.organization.name).toBe('acme');
      expect(collector.list()).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('ConfigValidationService idempotency.header (F12, M2a task 29)', () => {
  it.each(['', 'Idempotency Key'])(
    'idempotency.header %j is Config/SchemaViolation at its key (F12, M2a task 29)',
    (header) => {
      const { config, diagnostics } = validateData({
        ...defaultedSections,
        organization: { name: 'acme' },
        client_settings: { idempotency: { header } },
      });

      expect(config).toBeNull();
      expect(
        diagnostics.map(({ code, location }) => [code, location.config?.keyPath]),
      ).toContainEqual(['Config/SchemaViolation', 'client_settings.idempotency.header']);
    },
  );

  it('idempotency.header Idempotency-Key validates', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      client_settings: { idempotency: { header: 'Idempotency-Key' } },
    });

    expect(diagnostics.map(({ code }) => code)).not.toContain('Config/SchemaViolation');
    expect(config?.client_settings?.idempotency?.header).toBe('Idempotency-Key');
  });
});

describe('ConfigValidationService default header names (F10, M2a task 30, carried from task 27)', () => {
  it.each([
    [
      'client_settings.default_headers',
      { client_settings: { default_headers: { 'X Trace': '1' } } },
      'client_settings.default_headers.X Trace',
    ],
    [
      'client_settings.default_headers, for an empty name',
      { client_settings: { default_headers: { '': '1' } } },
      'client_settings.default_headers[""]',
    ],
    [
      'client_settings.default_headers, for a name with a dot and a space',
      { client_settings: { default_headers: { 'X.Trace Id': '1' } } },
      'client_settings.default_headers["X.Trace Id"]',
    ],
    [
      "a resource's default_request_options.headers",
      {
        resources: {
          cards: { default_request_options: { headers: { 'X Cards': '1' } }, methods: {} },
        },
      },
      'resources.cards.default_request_options.headers.X Cards',
    ],
  ])(
    'a refused header name in %s is one Config/SchemaViolation, at the name',
    (_, section, keyPath) => {
      const { config, diagnostics } = validateData({
        ...defaultedSections,
        organization: { name: 'acme' },
        ...section,
      });

      expect(config).toBeNull();
      expect(summarise(diagnostics)).toEqual([['Config/SchemaViolation', keyPath]]);
    },
  );

  it('a refused header name is located at its own line and column in the file', () => {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-config-'));
    try {
      const path = join(directory, 'stainless.yml');
      writeFileSync(
        path,
        [
          'organization: { name: acme }',
          'environments: {}',
          'resources: {}',
          'readme: {}',
          'client_settings:',
          '  default_headers:',
          "    X Trace: '1'",
          '',
        ].join('\n'),
      );
      const collector = new DiagnosticCollector(diagnosticCatalogue);
      const document = configModule.configLoaderService.load(path, collector);
      configModule.configValidationService.validate(document, collector);

      expect(
        collector
          .list()
          .map(({ code, location }) => [
            code,
            location.config?.keyPath,
            location.config?.line,
            location.config?.column,
          ]),
      ).toEqual([['Config/SchemaViolation', 'client_settings.default_headers.X Trace', 7, 5]]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('header names X-Trace, X.Trace and X-Cards validate', () => {
    const { config, diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      client_settings: { default_headers: { 'X-Trace': '1', 'X.Trace': '1' } },
      resources: {
        cards: { default_request_options: { headers: { 'X-Cards': '1' } }, methods: {} },
      },
    });

    expect(diagnostics.map(({ code }) => code)).not.toContain('Config/SchemaViolation');
    expect(config?.client_settings?.default_headers).toEqual({ 'X-Trace': '1', 'X.Trace': '1' });
  });
});

describe('ConfigValidationService targets.node (F21, M2c task 103)', () => {
  it('targets.node alone raises Migration/DeprecatedTarget (Warning)', () => {
    const fixtureName = 'node-target.yml';
    const { config, diagnostics } = validateFixture(fixtureName);

    expect(diagnostics).toEqual([
      {
        code: 'Migration/DeprecatedTarget',
        severity: DiagnosticSeverity.warning,
        message:
          'targets.node is deprecated; it is read as targets.typescript, without its edition node.2025-10-08.',
        location: {
          spec: null,
          config: {
            file: join(fixtureDirectory, fixtureName),
            line: 7,
            column: 3,
            keyPath: 'targets.node',
          },
          surface: null,
        },
        target: null,
        fix: 'Rename targets.node to targets.typescript and delete its edition.',
      },
    ]);
    expect(config?.targets?.node).toBeUndefined();
    expect(config?.targets?.typescript?.package_name).toBe('acme');
    expect(Object.isFrozen(config?.targets?.typescript)).toBe(true);
  });

  it('does not carry the node edition to targets.typescript, which then resolves to its oldest', () => {
    const { config } = validateFixture('node-target.yml');

    expect(config?.targets?.typescript).toEqual({ package_name: 'acme', publish: { npm: true } });
  });

  it.each([
    [{ package_name: 'acme' }, 'targets.node is deprecated; it is read as targets.typescript.'],
    [
      { package_name: 'acme', edition: 'node.2025-1O-08' },
      'targets.node is deprecated; it is read as targets.typescript, without its edition node.2025-1O-08.',
    ],
  ])(
    'names a dropped node edition, whatever its value, in the Warning: %o',
    (nodeBlock, message) => {
      const { diagnostics } = validateData({
        ...defaultedSections,
        organization: { name: 'acme' },
        targets: { node: nodeBlock },
      });

      expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.message])).toEqual([
        ['Migration/DeprecatedTarget', message],
      ]);
    },
  );

  it('targets.node and targets.typescript together are Fatal', () => {
    const fixtureName = 'node-and-typescript-targets.yml';
    const { config, diagnostics } = validateFixture(fixtureName);

    expect(diagnostics).toEqual([
      {
        code: 'Migration/DeprecatedTarget',
        severity: DiagnosticSeverity.fatal,
        message:
          'targets.node and targets.typescript are both set, so stainlex cannot tell which one is meant.',
        location: {
          spec: null,
          config: {
            file: join(fixtureDirectory, fixtureName),
            line: 9,
            column: 3,
            keyPath: 'targets.node',
          },
          surface: null,
        },
        target: null,
        fix: 'Move what targets.node still needs into targets.typescript, then delete targets.node.',
      },
    ]);
    expect(config?.targets?.typescript?.package_name).toBe('acme');
  });
});

describe('ConfigValidationService targets.node package_name (M2-Q34, M2c task 104)', () => {
  it('targets.node without package_name is Config/SchemaViolation (Error) at targets.node', () => {
    const fixtureName = 'node-target-without-package-name.yml';
    const { config, diagnostics } = validateFixture(fixtureName);

    expect(config).toBeNull();
    expect(diagnostics).toEqual([
      {
        code: 'Config/SchemaViolation',
        severity: DiagnosticSeverity.error,
        message: "targets.node.package_name: must have required property 'package_name'.",
        location: {
          spec: null,
          config: {
            file: join(fixtureDirectory, fixtureName),
            line: 7,
            column: 3,
            keyPath: 'targets.node.package_name',
          },
          surface: null,
        },
        target: null,
        fix: null,
      },
    ]);
  });

  it('a skipped targets.node needs no package_name', () => {
    const { diagnostics } = validateData({
      ...defaultedSections,
      organization: { name: 'acme' },
      targets: { node: { skip: true } },
    });

    expect(summarise(diagnostics)).toEqual([['Migration/DeprecatedTarget', 'targets.node']]);
  });
});

describe('ConfigValidationService hosted service keys (F35, OD-52)', () => {
  it('organization.upload_spec raises Migration/HostedServiceKey (Note) stating its local meaning, whatever its value (F35, OD-52)', () => {
    const { diagnostics } = validateFixture('tests-and-mock-server.yml');

    expect(
      diagnostics
        .filter(({ code }) => code === 'Migration/HostedServiceKey')
        .map(({ severity, message, location }) => [
          severity,
          message,
          location.config?.keyPath,
          location.config?.line,
        ]),
    ).toEqual([
      [
        DiagnosticSeverity.note,
        'organization.upload_spec published the spec to Stainless storage for CI mock tests; stainlex uploads nothing and bundles the spec into the SDK as scripts/mock-spec.json, whatever the value.',
        'organization.upload_spec',
        3,
      ],
    ]);
  });
});

describe('ConfigValidationService: the method cli block (M8 task 705)', () => {
  it('accepts cli.format: jsonl on a method', () => {
    const { config, diagnostics } = validateData({
      organization: { name: 'acme' },
      ...defaultedSections,
      resources: {
        accounts: { methods: { list: { endpoint: 'get /accounts', cli: { format: 'jsonl' } } } },
      },
    });
    const list = config?.resources?.accounts?.methods?.list;

    expect(diagnostics).toEqual([]);
    expect(typeof list === 'object' ? list.cli?.format : list).toBe('jsonl');
  });
});
