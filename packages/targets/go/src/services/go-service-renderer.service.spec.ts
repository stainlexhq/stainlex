import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../test/go-process.js';
import {
  buildClientCoreModel,
  buildFixtureModel,
  clientCoreRefusedKeys,
} from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The Go tests written beside the SDKs under test: support files, never shipped. */
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/**
 * `client/f10-acceptance-1-a` replayed through the v1 SDK, as the conformance driver would run it:
 * with `ACME_API_KEY` set and no key option, `cards.retrieve` with `card_id: c1` sends one GET to
 * `/cards/c1` on the production origin with no query and `Bearer k_env`, and returns `{"id":"c1"}`.
 */
const f10Acceptance1aGoTest = readFileSync(
  join(goTestsDirectory, 'f10_acceptance_1_a_test.go'),
  'utf8',
);

/**
 * A spec with every v1 service shape task 455 writes beyond client-core: a list response, a method
 * with no response, a body field and a model property Go skips, and write-only and read-only
 * properties, which each side of the wire drops.
 */
const widgetsSpec = `openapi: 3.0.3
info: { title: Widgets API, version: 1.0.0 }
paths:
  /widgets:
    get:
      operationId: listWidgets
      responses:
        '200':
          description: The widgets.
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/Widget' } }
    post:
      operationId: createWidget
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                legacy_code: { type: string, x-stainless-skip: [go] }
                spec: { $ref: '#/components/schemas/WidgetSpec' }
      responses:
        '200':
          description: The widget.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Widget' }
  /widgets/{widget_id}:
    delete:
      operationId: deleteWidget
      parameters:
        - { name: widget_id, in: path, required: true, schema: { type: string } }
      responses:
        '204': { description: Deleted. }
components:
  schemas:
    Widget:
      type: object
      required: [id]
      properties:
        id: { type: string }
        created_by: { type: string, readOnly: true }
        secret: { type: string, writeOnly: true }
        legacy: { type: string, x-stainless-skip: [go] }
    WidgetSpec:
      type: object
      properties:
        label: { type: string }
        owner_id: { type: string, readOnly: true }
        passcode: { type: string, writeOnly: true }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The widgets spec's config, on v1 (no `enable_v2`). */
const widgetsConfig = `organization: { name: widgetco }
environments:
  production: https://api.widgets.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: WIDGETCO_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  widgets:
    models: { widget: Widget, widget_spec: WidgetSpec }
    methods:
      list: get /widgets
      create: post /widgets
      delete: delete /widgets/{widget_id}
targets:
  go: { package_name: widgetco, options: { go_module_path_override: example.invalid/widgetco-go } }
`;

/** A Go test beside the widgets SDK: the list decodes, the delete sends `Accept`, the create's body drops what Go skips. */
const widgetsGoTest = readFileSync(join(goTestsDirectory, 'widgets_test.go'), 'utf8');

/**
 * Builds the model of an inline spec and config.
 *
 * @param root - a scratch directory.
 * @param specYaml - the spec.
 * @param configYaml - the config.
 * @returns the model.
 */
async function buildInlineModel(
  root: string,
  specYaml: string,
  configYaml: string,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(root, 'fixture-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  return buildFixtureModel(directory, ['go']);
}

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

/**
 * Checks a written v1 SDK is gofmt-canonical, vets, builds and passes its Go tests offline.
 *
 * @param directory - the SDK's root.
 */
async function expectBuildsAndPasses(directory: string): Promise<void> {
  expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
  await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
  await expect(runGoOffline(directory, ['build', './...'])).resolves.toBeTypeOf('string');
  await expect(runGoOffline(directory, ['test', '-count=1', './...'])).resolves.toBeTypeOf(
    'string',
  );
}

describe('the v1 services and client (M5b task 455)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v1-services-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes client-core on v1 as snapshotted, and it passes client/f10-acceptance-1-a replayed in Go',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildClientCoreModel(repositoryRoot, GoSurface.v1);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'client-core-v1');
      writeTree(directory, files);
      writeFileSync(join(directory, 'f10_acceptance_1_a_test.go'), f10Acceptance1aGoTest);
      const { shapes, warnings } = goWriter.inspect(model);

      expect(shapes.map(({ configKeyPath }) => configKeyPath)).toEqual(clientCoreRefusedKeys);
      expect(warnings.filter(({ code }) => code === 'Go/NameNotAllowed')).toEqual([]);
      expect(files.find(({ path }) => path === 'client.go')?.content).toMatchSnapshot('client.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      await expectBuildsAndPasses(directory);
    },
  );

  it(
    'writes list, no-response and body methods, dropping skipped, write-only and read-only fields by side',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildInlineModel(root, widgetsSpec, widgetsConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'widgets-v1');
      writeTree(directory, files);
      writeFileSync(join(directory, 'widgets_test.go'), widgetsGoTest);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(files.find(({ path }) => path === 'widget.go')?.content).toMatchSnapshot('widget.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      await expectBuildsAndPasses(directory);
    },
  );

  it('refuses a v1 response no pin shows, and raises Go/NameNotAllowed beside a refused enum', async () => {
    const refusedSpec = widgetsSpec
      .replace(
        '  /widgets/{widget_id}:\n',
        "  /widgets/count:\n    get:\n      operationId: countWidgets\n      responses:\n        '200':\n          description: The count.\n          content:\n            application/json:\n              schema: { type: integer }\n  /widgets/{widget_id}:\n",
      )
      .replace(
        '        legacy: { type: string, x-stainless-skip: [go] }\n',
        '        legacy: { type: string, x-stainless-skip: [go] }\n        interval: { type: string, enum: [5m, 1h] }\n        skipped_interval: { type: string, enum: [5m], x-stainless-skip: [go] }\n',
      );
    const refusedConfig = widgetsConfig.replace(
      '      delete: delete /widgets/{widget_id}\n',
      '      delete: delete /widgets/{widget_id}\n      count: get /widgets/count\n',
    );
    const model = await buildInlineModel(root, refusedSpec, refusedConfig);
    const { shapes, warnings } = goWriter.inspect(model);

    expect(shapes.map(({ description }) => description)).toEqual([
      'method widgets.count: its response',
      'model Widget: property interval',
    ]);
    expect(warnings.filter(({ code }) => code === 'Go/NameNotAllowed')).toEqual([
      {
        code: 'Go/NameNotAllowed',
        severity: 'note',
        specPointer: '/components/schemas/Widget/properties/interval',
        description:
          "enum WidgetInterval: the value '5m' has no Go name a pinned SDK shows (ON-50)",
      },
    ]);
  });

  it.each([
    ['v1', ''],
    ['v2', ', enable_v2: true'],
  ])(
    'refuses retrieve and get on one resource on %s, since both are written as Get',
    async (_surface, surfaceOption) => {
      const widgetGet = `
      parameters:
        - { name: widget_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The widget.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Widget' }`;
      const collidingSpec = widgetsSpec.replace(
        '  /widgets/{widget_id}:\n',
        `  /widgets/{widget_id}/fetch:\n    get:\n      operationId: fetchWidget${widgetGet}\n  /widgets/{widget_id}:\n    get:\n      operationId: getWidget${widgetGet}\n`,
      );
      const collidingConfig = widgetsConfig
        .replace(
          '      delete: delete /widgets/{widget_id}\n',
          '      delete: delete /widgets/{widget_id}\n      retrieve: get /widgets/{widget_id}\n      get: get /widgets/{widget_id}/fetch\n',
        )
        .replace('widgetco-go }', `widgetco-go${surfaceOption} }`);
      const model = await buildInlineModel(root, collidingSpec, collidingConfig);
      const collisions = goWriter
        .inspect(model)
        .shapes.filter(({ description }) => description.includes('both written as'));

      expect(collisions).toEqual([
        {
          kind: UnwritableShapeKind.notYetWritten,
          specPointer: null,
          configKeyPath: 'resources.widgets',
          owner: 'F23 (M5)',
          description: 'resource widgets: methods retrieve and get, both written as Get',
          subject: 'widgets',
          userPhrase: 'two methods of the resource would have the same Go name',
        },
      ]);
    },
  );
});
