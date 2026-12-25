import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const execFileText = promisify(execFile);
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** A spec whose list method takes every query shape v1 writes, and some it refuses. */
const itemsSpec = `openapi: 3.0.3
info: { title: Items API, version: 1.0.0 }
paths:
  /items:
    get:
      operationId: listItems
      parameters:
        - { name: ids, in: query, schema: { type: array, items: { type: string } } }
        - { name: status, in: query, schema: { type: string, enum: [active, closed] } }
        - { name: kinds, in: query, schema: { type: array, items: { type: string, enum: [small, large] } } }
        - { name: active, in: query, schema: { type: boolean } }
        - { name: since, in: query, schema: { type: string, format: date-time } }
        - { name: limit, in: query, required: true, schema: { type: integer } }
      responses:
        '200':
          description: The item.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Item' }
  /items/{item_id}:
    get:
      operationId: getItem
      parameters:
        - { name: item_id, in: path, required: true, schema: { type: string } }
        - { name: expand, in: query, schema: { type: string } }
      responses:
        '200':
          description: The item.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Item' }
components:
  schemas:
    Item:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/**
 * The items config on v1, with a `query_settings` block or none.
 *
 * @param querySettings - the block's lines, or none.
 * @returns the config.
 */
const buildItemsConfig = (querySettings = ''): string => `organization: { name: itemco }
environments:
  production: https://api.items.conformance.invalid
${querySettings}resources:
  items:
    models: { item: Item }
    methods:
      list: get /items
      retrieve: get /items/{item_id}
targets:
  go: { package_name: itemco, options: { go_module_path_override: example.invalid/itemco-go } }
`;

/** The `query_settings` block of the `serialisation-repeat-dots` fixture. */
const repeatDotsSettings = 'query_settings:\n  array_format: repeat\n  nested_format: dots\n';

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('query params on v1, and the query settings on both surfaces (M5b task 457)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter, goConformanceDriver } = createGoModule(modelNamingService);
  const receivedQueries: string[] = [];
  let root: string;
  let server: Server;
  let serverOrigin: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-query-'));
    server = createServer((request: IncomingMessage, response: ServerResponse) => {
      receivedQueries.push(request.url ?? '');
      response.setHeader('content-type', 'application/json');
      response.end('{"id":"i1"}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverOrigin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of a spec and config.
   *
   * @param specYaml - the spec.
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), specYaml);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  /**
   * Builds the items SDK and its driver, runs the driver on two calls, and returns the request
   * targets the server received.
   *
   * @param name - the folder under the scratch root.
   * @param querySettings - the config's `query_settings` block, or none.
   * @returns the request targets and the report's faults.
   */
  async function runItemsDriver(name: string, querySettings: string): Promise<unknown[]> {
    const model = await buildModel(itemsSpec, buildItemsConfig(querySettings));
    const directory = join(root, name);
    writeTree(
      join(directory, goConformanceDriver.sdkDirectoryName),
      await goWriter.write(model, context),
    );
    writeTree(directory, goConformanceDriver.files(model));
    for (const { args, env = [] } of goConformanceDriver.prepareCommands()) {
      await runGoOffline(
        directory,
        args,
        Object.fromEntries(env.map(({ name: key, value }) => [key, value])),
      );
    }
    const inputPath = join(directory, 'input.json');
    const reportPath = join(directory, 'report.json');
    writeFileSync(
      inputPath,
      JSON.stringify({
        serverOrigin,
        fixtureHostSuffix: '.conformance.invalid',
        clientOptions: {},
        calls: [
          {
            target: 'items.list',
            args: {
              ids: ['a', 'b'],
              status: 'active',
              kinds: ['small', 'large'],
              active: true,
              since: '2026-01-02T03:04:05Z',
              limit: 2,
            },
            mode: 'await',
          },
          { target: 'items.retrieve', args: { item_id: 'i1', expand: 'owner' }, mode: 'await' },
        ],
      }),
    );
    receivedQueries.length = 0;
    const { command, args } = goConformanceDriver.runCommand(directory);
    await execFileText(command, [...args, inputPath, reportPath]);
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown>;
    return [report.faults, report.outcomes, [...receivedQueries]];
  }

  it(
    'writes a v1 query params struct as snapshotted: param.Field query tags and a URLQuery with no error; gofmt-clean, vets',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(itemsSpec, buildItemsConfig());
      const files = await goWriter.write(model, context);
      const directory = join(root, 'items-v1');
      writeTree(directory, files);

      const itemFile = files.find(({ path }) => path === 'item.go')?.content;

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(itemFile).toMatchSnapshot('item.go');
      // A list of enums is `[]<Params><Singular>`, its enum declared undocumented after `URLQuery`
      // (L:event.go:776,922@008aeaf; K:message.go:1389,1454@4b86a0d).
      expect(itemFile).toMatch(
        /\tKinds +param\.Field\[\[\]ItemListParamsKind\] +`query:"kinds"`\n/,
      );
      expect(itemFile).toContain('\t})\n}\n\ntype ItemListParamsKind string\n');
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    },
  );

  it(
    'the driver sends each query field in comma and brackets by default, and repeat under query_settings',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const outcomes = [{ result: { id: 'i1' } }, { result: { id: 'i1' } }];

      expect(await runItemsDriver('driver-default', '')).toEqual([
        [],
        outcomes,
        [
          '/items?active=true&ids=a%2Cb&kinds=small%2Clarge&limit=2&since=2026-01-02T03%3A04%3A05Z&status=active',
          '/items/i1?expand=owner',
        ],
      ]);
      expect(await runItemsDriver('driver-repeat', repeatDotsSettings)).toEqual([
        [],
        outcomes,
        [
          '/items?active=true&ids=a&ids=b&kinds=small&kinds=large&limit=2&since=2026-01-02T03%3A04%3A05Z&status=active',
          '/items/i1?expand=owner',
        ],
      ]);
    },
  );

  it('refuses on v1 a query object, a nullable query field and a sent default, and writes a query beside a body (M18 task 1420)', async () => {
    const spec = itemsSpec
      .replace(
        '        - { name: limit, in: query, required: true, schema: { type: integer } }\n',
        [
          '        - { name: limit, in: query, required: true, schema: { type: integer } }',
          '        - { name: filter, in: query, schema: { type: object, properties: { status: { type: string } } } }',
          '        - { name: cursor, in: query, schema: { type: string, nullable: true } }',
          '        - { name: page, in: query, x-stainless-useDefault: true, schema: { type: integer, default: 10 } }',
          '',
        ].join('\n'),
      )
      .replace(
        '  /items/{item_id}:\n    get:',
        "  /items/{item_id}:\n    post:\n      operationId: touchItem\n      parameters:\n        - { name: item_id, in: path, required: true, schema: { type: string } }\n        - { name: note, in: query, schema: { type: string } }\n      requestBody:\n        content:\n          application/json:\n            schema: { type: object, properties: { name: { type: string } } }\n      responses:\n        '200':\n          description: The item.\n          content:\n            application/json:\n              schema: { $ref: '#/components/schemas/Item' }\n    get:",
      );
    const config = buildItemsConfig().replace(
      '      retrieve: get /items/{item_id}\n',
      '      retrieve: get /items/{item_id}\n      touch: post /items/{item_id}\n',
    );
    const model = await buildModel(spec, config);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method items.list: query parameter cursor',
      'method items.list: query parameter filter',
      'method items.list: query parameter page',
    ]);
  });

  it.each([
    ['serialisation', 'ArrayQueryFormatComma', 'NestedQueryFormatBrackets'],
    ['serialisation-repeat-dots', 'ArrayQueryFormatRepeat', 'NestedQueryFormatDots'],
  ])(
    "writes %s's count params with %s and %s on both surfaces",
    async (fixture, arrayFormat, nestedFormat) => {
      for (const surfaceOption of ['', ', enable_v2: true']) {
        const fixtureDirectory = join(root, `${fixture}${surfaceOption === '' ? '-v1' : '-v2'}`);
        cpSync(join(repositoryRoot, 'packages/conformance/fixtures', fixture), fixtureDirectory, {
          recursive: true,
        });
        const configPath = join(fixtureDirectory, 'stainless.yml');
        const config = readFileSync(configPath, 'utf8');
        writeFileSync(
          configPath,
          [
            config.slice(0, config.indexOf('resources:')),
            'resources:\n  items:\n    models: { item: Item }\n    methods:\n      count: get /items/count\n',
            `targets:\n  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme-go${surfaceOption} } }\n`,
          ].join(''),
        );
        const model = await buildFixtureModel(fixtureDirectory, ['go']);
        const itemFile = (await goWriter.write(model, context)).find(
          ({ path }) => path === 'item.go',
        );

        expect(goWriter.inspect(model).shapes).toEqual([]);
        expect(itemFile?.content).toContain(
          `\t\tArrayFormat:  apiquery.${arrayFormat},\n\t\tNestedFormat: apiquery.${nestedFormat},\n`,
        );
      }
    },
  );
});
