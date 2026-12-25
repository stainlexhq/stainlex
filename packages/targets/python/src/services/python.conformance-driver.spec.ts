import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { ConformanceCallShape, ToolchainKind } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createPythonModule } from '../python.module.js';
import {
  createTestPythonModule,
  graftWebhooks,
  skeletonFixtureDirectory,
  withPythonPackage,
} from './python-fixture.spec-support.js';

/** The conformance package's fixtures. */
const conformanceFixtures = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/**
 * Narrows a value the fixture is known to have.
 *
 * @param value - the value, or `undefined`.
 * @returns the value.
 */
function expectDefined<T>(value: T | undefined): T {
  return value ?? expect.unreachable('the fixture has it');
}

/** The conformance package's `client-core` fixture, written for TypeScript and Go. */
const clientCoreFixtureDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/client-core/', import.meta.url),
);

/** The writer's sub-resource fixture (task 475). */
const subresourcesFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/subresources/', import.meta.url),
);

/** The repository root, where the offline caches are. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/**
 * A stand-in source checkout: the repository's Python seed file and the caches a checkout builds from,
 * empty, so the checkout case runs whether or not this machine seeded its caches.
 *
 * @param seededCaches - the cache folders made under `.cache/`; a checkout needs `uv-python` and
 *   `wheelhouse`.
 * @returns its root; the caller removes it.
 */
function createSeededCheckout(
  seededCaches: readonly string[] = ['uv-python', 'wheelhouse'],
): string {
  const checkout = mkdtempSync(join(tmpdir(), 'stainlex-checkout-'));
  for (const cache of seededCaches) {
    mkdirSync(join(checkout, '.cache', cache), { recursive: true });
  }
  mkdirSync(join(checkout, 'tools/seeds'), { recursive: true });
  cpSync(
    join(repositoryRoot, 'tools/seeds/python-environment.json'),
    join(checkout, 'tools/seeds/python-environment.json'),
  );
  return checkout;
}

/** The fixture's venv Python, by platform. */
const venvPython = process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';

describe('PythonConformanceDriver', () => {
  const { pythonConformanceDriver } = createTestPythonModule();
  let model: ISdkModel;

  beforeAll(async () => {
    model = withPythonPackage(
      await buildFixtureModel(clientCoreFixtureDirectory, ['python']),
      'acme',
    );
  });

  it('runs each scenario on the sync and the async client, in one build', () => {
    expect(pythonConformanceDriver.target).toBe('python');
    expect(pythonConformanceDriver.sdkDirectoryName).toBe('sdk');
    expect(pythonConformanceDriver.runVariants).toEqual(['sync', 'async']);
    expect(pythonConformanceDriver.buildVariants).toEqual([{ name: 'default', targetOptions: {} }]);
  });

  it.each([
    { leg: undefined, pythonVersion: '3.14', pydanticRequirement: 'pydantic>=2' },
    {
      leg: { pythonVersion: '3.9', pydanticMajor: 2 },
      pythonVersion: '3.9',
      pydanticRequirement: 'pydantic>=2',
    },
    {
      leg: { pythonVersion: '3.9', pydanticMajor: 1 },
      pythonVersion: '3.9',
      pydanticRequirement: 'pydantic<2',
    },
  ] as const)(
    'prepares a uv venv on the seeded Python $pythonVersion and installs the SDK with $pydanticRequirement into it offline from the wheelhouse',
    ({ leg, pythonVersion, pydanticRequirement }) => {
      const checkout = createSeededCheckout();
      const env = [
        { name: 'UV_PYTHON_INSTALL_DIR', value: join(checkout, '.cache', 'uv-python') },
        { name: 'UV_PYTHON_PREFERENCE', value: 'only-managed' },
      ];
      const driver = createPythonModule(
        new ModelNamingService(),
        leg,
        checkout,
      ).pythonConformanceDriver;

      expect(driver.resolveCachedEnvironment()).toBeNull();
      expect(driver.prepareCommands()).toEqual([
        {
          command: 'uv',
          toolchain: ToolchainKind.uv,
          args: [
            'venv',
            '--clear',
            '--offline',
            '--no-python-downloads',
            '--python',
            pythonVersion,
            '.venv',
          ],
          env,
        },
        {
          command: 'uv',
          toolchain: ToolchainKind.uv,
          args: [
            'pip',
            'install',
            '--offline',
            '--no-index',
            '-f',
            join(checkout, '.cache', 'wheelhouse'),
            '--python',
            '.venv',
            './sdk',
            pydanticRequirement,
          ],
          env,
        },
      ]);
      rmSync(checkout, { recursive: true, force: true });
    },
  );

  it.each(['sync', 'async'])(
    'runs the script with the venv Python as a built binary, naming the %s variant',
    (runVariant) => {
      const fixtureRoot = join('fixture', 'root');

      expect(pythonConformanceDriver.runCommand(fixtureRoot, runVariant)).toEqual({
        command: join(fixtureRoot, '.venv', venvPython),
        toolchain: ToolchainKind.builtBinary,
        args: [join(fixtureRoot, 'conformance/driver.py'), runVariant],
      });
    },
  );

  it('maps every argument of client-core by wire name to its keyword, and passes none positionally', () => {
    const nameMap = pythonConformanceDriver.buildNameMap(model);
    const request = {
      positionalArguments: [],
      hasParamsArgument: false,
      callShape: ConformanceCallShape.request,
      hasRequestOptionsArgument: true,
      webSocketEntry: null,
      browserWebSocketEntry: null,
      contentArgument: null,
    };

    expect(nameMap.methods).toEqual([
      { ...request, neutral: 'cards.list', memberPath: ['cards', 'list'], argumentNames: [] },
      {
        ...request,
        neutral: 'cards.retrieve',
        memberPath: ['cards', 'retrieve'],
        argumentNames: [{ neutral: 'card_id', target: 'card_id' }],
      },
      {
        ...request,
        neutral: 'cards.create',
        memberPath: ['cards', 'create'],
        argumentNames: [{ neutral: 'name', target: 'name' }],
      },
      { ...request, neutral: 'cards.export', memberPath: ['cards', 'export'], argumentNames: [] },
    ]);
    expect(nameMap.requestOptions).toEqual([
      { neutral: 'headers', target: 'extra_headers' },
      { neutral: 'query', target: 'extra_query' },
      { neutral: 'body', target: 'extra_body' },
      { neutral: 'timeout', target: 'timeout' },
      { neutral: 'idempotency_key', target: 'idempotency_key' },
    ]);
    expect(nameMap.clientOptions.map(({ neutral }) => neutral)).toEqual([
      'api_key',
      'acme_version',
      'region',
      'environment',
      'base_url',
      'timeout',
      'max_retries',
      'default_headers',
      'default_query',
    ]);
  });

  it('writes the driver for client-core: the four scripts and the name map, sorted by path and LF only', () => {
    const files = pythonConformanceDriver.files(model);

    expect(files.map(({ path }) => path)).toEqual([
      'conformance/driver.py',
      'conformance/driver_async.py',
      'conformance/driver_support.py',
      'conformance/driver_sync.py',
      'conformance/name-map.json',
    ]);
    expect(files.some(({ content }) => content.includes('\r'))).toBe(false);
    expect(files[0]?.content).toContain(
      'def run_driver(variant: str, input_path: str, report_path: str) -> None:',
    );
    expect(JSON.parse(files[4]?.content ?? '')).toEqual(
      pythonConformanceDriver.buildNameMap(model),
    );
  });

  it('maps a wire name to the Python name the writer gives the parameter', () => {
    const [cards] = model.resources;
    const renamed: ISdkModel = {
      ...model,
      resources: [
        {
          ...expectDefined(cards),
          methods: expectDefined(cards).methods.map((method) => ({
            ...method,
            parameters: method.parameters.map((parameter) => ({
              ...parameter,
              wireName: 'cardId',
            })),
          })),
        },
      ],
    };

    expect(
      pythonConformanceDriver
        .buildNameMap(renamed)
        .methods.find(({ neutral }) => neutral === 'cards.retrieve')?.argumentNames,
    ).toEqual([{ neutral: 'cardId', target: 'card_id' }]);
  });

  it('maps a webhook-unwrap method to the keywords its rendered signature takes', async () => {
    const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    const webhooks = await buildFixtureModel(join(conformanceFixtures, 'webhooks'), ['python']);
    const grafted = graftWebhooks(skeleton, webhooks, 'webhooks');
    const { pythonWriter } = createTestPythonModule();
    const written = await pythonWriter.write(grafted, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const resource =
      written.find(({ path }) => path === 'src/acme/resources/webhooks.py')?.content ?? '';
    const signature = resource.slice(
      resource.indexOf('    def unwrap('),
      resource.indexOf(') -> object:'),
    );
    const entry = pythonConformanceDriver
      .buildNameMap(grafted)
      .methods.find(({ callShape }) => callShape === ConformanceCallShape.webhookUnwrap);

    expect(entry).toEqual({
      neutral: 'webhooks.unwrap',
      memberPath: ['webhooks', 'unwrap'],
      positionalArguments: [],
      argumentNames: [
        { neutral: 'body', target: 'payload' },
        { neutral: 'headers', target: 'headers' },
        { neutral: 'secret', target: 'secret' },
      ],
      hasParamsArgument: false,
      callShape: ConformanceCallShape.webhookUnwrap,
      hasRequestOptionsArgument: false,
      webSocketEntry: null,
      browserWebSocketEntry: null,
      contentArgument: null,
    });
    for (const { target } of entry?.argumentNames ?? []) {
      expect(signature).toMatch(new RegExp(`\n {8}${target}: `));
    }
  });

  it('names a sub-resource method by its full path, as the client reaches it (task 475)', async () => {
    const subresources = await buildFixtureModel(subresourcesFixtureDirectory, ['python']);

    expect(
      pythonConformanceDriver
        .buildNameMap(subresources)
        .methods.map(({ neutral, memberPath }) => [neutral, memberPath]),
    ).toEqual([
      ['accounts.retrieve', ['accounts', 'retrieve']],
      ['accounts.cards.create', ['accounts', 'cards', 'create']],
      ['accounts.cards.limits.retrieve', ['accounts', 'cards', 'limits', 'retrieve']],
      ['classifications.universal.create', ['classifications', 'universal', 'create']],
    ]);
  });

  it('takes no idempotency_key request option for a client without an idempotency header', async () => {
    const skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);

    expect(
      pythonConformanceDriver.buildNameMap(skeleton).requestOptions.map(({ neutral }) => neutral),
    ).toEqual(['headers', 'query', 'body', 'timeout']);
  });

  it('names the content argument of a binary body, which the driver passes as bytes, and of no other method', async () => {
    const uploads = withPythonPackage(
      await buildFixtureModel(join(conformanceFixtures, 'uploads-files'), ['python']),
      'acme',
    );

    expect(
      pythonConformanceDriver
        .buildNameMap(uploads)
        .methods.map(({ neutral, contentArgument }) => [neutral, contentArgument]),
    ).toEqual([
      ['files.upload', null],
      ['files.download', null],
      ['files.put_raw', 'body'],
      ['files.put_note', null],
      ['files.summary', null],
    ]);
  });

  it.each([
    { leg: undefined, pythonVersion: '3.14', requirements: [] },
    {
      leg: { pythonVersion: '3.9', pydanticMajor: 1 },
      pythonVersion: '3.9',
      requirements: ['pydantic<2'],
    },
  ] as const)(
    'outside a checkout asks the runner for Python $pythonVersion on the lock, with $requirements over it, and prepares nothing itself',
    ({ leg, pythonVersion, requirements }) => {
      const installedTree = mkdtempSync(join(tmpdir(), 'stainlex-installed-'));
      try {
        const { pythonConformanceDriver: installedDriver } = createPythonModule(
          new ModelNamingService(),
          leg,
          installedTree,
        );

        expect(installedDriver.prepareCommands()).toEqual([]);
        expect(installedDriver.resolveCachedEnvironment()).toEqual({
          pythonVersion,
          requirements,
          venvDirectoryName: '.venv',
        });
      } finally {
        rmSync(installedTree, { recursive: true, force: true });
      }
    },
  );

  it.each([[['uv-python']], [['wheelhouse']], [['pyright']]])(
    'builds the way the package does in a checkout that seeded only %j',
    (seededCaches) => {
      const partialCheckout = createSeededCheckout(seededCaches);
      try {
        const { pythonConformanceDriver: partialDriver } = createPythonModule(
          new ModelNamingService(),
          undefined,
          partialCheckout,
        );

        expect(partialDriver.prepareCommands()).toEqual([]);
        expect(partialDriver.resolveCachedEnvironment()).not.toBeNull();
      } finally {
        rmSync(partialCheckout, { recursive: true, force: true });
      }
    },
  );
});
