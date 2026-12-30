import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, ModelRenameService } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';
import { GoNamingService } from './go-naming.service.js';
import { GoSourceService } from './go-source.service.js';
import { GoTypeService } from './go-type.service.js';
import { ParamHeaderService } from './param-header.service.js';
import { ParamStructService } from './param-struct.service.js';
import { ParamTypeService } from './param-type.service.js';
import { ResponseStructService } from './response-struct.service.js';
import { ResponseTypeService } from './response-type.service.js';
import { UnionService } from './union.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/**
 * A spec with every v2 params shape task 449 writes: a JSON body with required, optional,
 * nullable and required-nullable primitives, a list, an inline enum, a declared enum, a constant,
 * a request-only model's params form and a both-sides model whose params form reuses its response
 * inline enum; a query string with an inline enum, a declared enum, a nullable and a required
 * primitive; and a multipart body with a file.
 */
const paramsSpec = `openapi: 3.0.3
info: { title: Params API, version: 1.0.0 }
paths:
  /items:
    post:
      operationId: createItem
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name, size, title, kind, type]
              properties:
                name: { type: string, description: The item name. }
                size: { type: integer }
                title: { type: string, nullable: true }
                memo: { type: string, nullable: true, description: A note. }
                count: { type: integer }
                tags: { type: array, items: { type: string } }
                kind: { type: string, enum: [small, large], description: The item kind. }
                tier: { $ref: '#/components/schemas/Tier' }
                owner: { $ref: '#/components/schemas/Owner' }
                window: { $ref: '#/components/schemas/Window' }
                type: { type: string, enum: [item], x-stainless-const: true, description: The object type. }
      responses:
        '200':
          description: The item.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Item' }
    get:
      operationId: listItems
      parameters:
        - { name: path, in: query, required: true, schema: { type: string } }
        - { name: state, in: query, required: true, schema: { type: string, enum: [open, closed] } }
        - { name: limit, in: query, schema: { type: integer } }
        - { name: cursor, in: query, schema: { type: string, nullable: true } }
        - { name: tier, in: query, schema: { $ref: '#/components/schemas/Tier' } }
      responses:
        '200':
          description: The item.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Item' }
  /items/upload:
    post:
      operationId: uploadItem
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file, size]
              properties:
                file: { type: string, format: binary }
                size: { type: integer }
                label: { type: string }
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
        window: { $ref: '#/components/schemas/Window' }
    Tier:
      type: string
      description: The item tier.
      enum: [gold, silver]
    Owner:
      type: object
      description: Who owns the item.
      required: [email]
      properties:
        email: { type: string }
        team: { type: string }
    Window:
      type: object
      required: [length]
      properties:
        length: { type: integer }
        unit: { type: string, enum: [days, weeks] }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The params spec's config: one resource declaring every model. */
const paramsConfig = `organization: { name: paramco }
environments:
  production: https://api.params.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: PARAMCO_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  items:
    models:
      item: Item
      tier: Tier
      owner: Owner
      window: Window
    methods:
      create: post /items
      list: get /items
      upload: post /items/upload
targets:
  go: { package_name: paramco, options: { go_module_path_override: example.invalid/paramco-go, enable_v2: true } }
`;

/** A Go test beside the params SDK: the JSON body, the query string and the multipart body encode. */
const paramsGoTest = `package paramco_test

import (
	"encoding/json"
	"strings"
	"testing"

	"example.invalid/paramco-go"
	"example.invalid/paramco-go/packages/param"
)

func TestParamsEncode(t *testing.T) {
	body := paramco.ItemNewParams{
		Name:   "n",
		Size:   2,
		Title:  param.Null[string](),
		Kind:   paramco.ItemNewParamsKindSmall,
		Owner:  paramco.OwnerParam{Email: "e"},
		Window: paramco.WindowParam{Length: 3, Unit: paramco.WindowUnitDays},
	}
	encoded, err := json.Marshal(body)
	if err != nil || string(encoded) != \`{"title":null,"kind":"small","name":"n","size":2,"owner":{"email":"e"},"window":{"length":3,"unit":"days"},"type":"item"}\` {
		t.Fatalf("unset Opt omitted, Null as null: %s %v", encoded, err)
	}
	body.Memo = param.Null[string]()
	body.Count = param.NewOpt[int64](4)
	if encoded, err = json.Marshal(body); err != nil || !strings.Contains(string(encoded), \`"count":4,"memo":null\`) {
		t.Fatalf("set Opt: %s %v", encoded, err)
	}
	query, err := paramco.ItemListParams{Path: "p", State: paramco.ItemListParamsStateOpen, Limit: param.NewOpt[int64](5), Tier: paramco.TierGold}.URLQuery()
	if err != nil || query.Encode() != "limit=5&path=p&state=open&tier=gold" {
		t.Fatalf("query %s %v", query.Encode(), err)
	}
	form, contentType, err := paramco.ItemUploadParams{File: strings.NewReader("x"), Size: 3}.MarshalMultipart()
	if err != nil || !strings.HasPrefix(contentType, "multipart/form-data") || !strings.Contains(string(form), \`name="size"\`) || !strings.Contains(string(form), \`name="file"\`) || strings.Contains(string(form), \`name="label"\`) {
		t.Fatalf("multipart %s %s %v", form, contentType, err)
	}
}
`;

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

describe('the v2 params (M5b task 449)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v2-params-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes every params shape as snapshotted; the SDK builds and its Go test passes',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildInlineModel(root, paramsSpec, paramsConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'params-v2');
      writeTree(directory, files);
      writeFileSync(join(directory, 'params_test.go'), paramsGoTest);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      for (const path of ['item.go', 'shared/constant/constants.go']) {
        expect(files.find((file) => file.path === path)?.content).toMatchSnapshot(path);
      }
      expect(await goWriter.write(model, context)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it("writes the params of serialisation's methods v2 now admits as snapshotted", async () => {
    const fixtureDirectory = join(repositoryRoot, 'packages/conformance/fixtures/serialisation');
    const config = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8').replace(
      'targets:\n',
      'targets:\n  go: { package_name: serialisation, options: { go_module_path_override: conformance.invalid/serialisation-go, enable_v2: true } }\n',
    );
    const model = await buildInlineModel(
      root,
      readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8'),
      config,
    );
    const goNamingService = new GoNamingService(modelNamingService, new ModelRenameService());
    const goTypeService = new GoTypeService(goNamingService);
    const goSourceService = new GoSourceService();
    const responseTypeService = new ResponseTypeService(goTypeService, goNamingService);
    const responseStructService = new ResponseStructService(
      responseTypeService,
      goTypeService,
      new UnionService(responseTypeService, goSourceService),
      goSourceService,
    );
    const paramStructService = new ParamStructService({
      paramTypeService: new ParamTypeService(
        responseTypeService,
        goTypeService,
        goNamingService,
        new ParamHeaderService(responseTypeService, goTypeService),
      ),
      responseTypeService,
      responseStructService,
      responseDeclaredNameService: responseStructService.responseDeclaredNameService,
      goNamingService,
      goTypeService,
      goSourceService,
    });
    const sdkContext = goWriter.buildSdkContext(model, '0.0.0-test');
    const [items] = model.resources;
    if (items === undefined) {
      throw new Error('serialisation declares items');
    }

    for (const methodName of ['issue', 'count', 'update']) {
      const method = items.methods.find(({ name }) => name === methodName);
      const struct =
        method === undefined
          ? null
          : paramStructService.buildMethodParams(
              { ...items, resourcePath: [items.name] },
              method,
              sdkContext,
            );
      if (struct === null) {
        throw new Error(`serialisation's ${methodName} has params`);
      }
      expect(paramStructService.renderParamsStruct(struct, sdkContext)).toMatchSnapshot(
        `serialisation items.${methodName}`,
      );
    }
  });

  it('refuses each params shape no pin shows, naming it', async () => {
    const refusedSpec = paramsSpec
      .replace(
        '                type: { type: string, enum: [item], x-stainless-const: true, description: The object type. }',
        [
          '                type: { type: string, enum: [item], x-stainless-const: true, description: The object type. }',
          '                kinds: { type: array, items: { type: string, enum: [a, b] } }',
          '                either: { oneOf: [{ type: string }, { type: integer }] }',
          "                parent: { allOf: [{ $ref: '#/components/schemas/Owner' }], nullable: true }",
        ].join('\n'),
      )
      .replace(
        '        - { name: limit, in: query, schema: { type: integer } }',
        [
          '        - { name: limit, in: query, schema: { type: integer } }',
          '        - { name: ids, in: query, schema: { type: array, items: { type: string } } }',
          '        - { name: x-trace-id, in: header, schema: { type: string } }',
          '        - { name: page, in: query, x-stainless-useDefault: true, schema: { type: integer, default: 1 } }',
        ].join('\n'),
      )
      .replace(
        '                label: { type: string }',
        '                label: { type: string }\n                thumbnail: { type: string, format: binary }',
      )
      .replace(
        '        team: { type: string }',
        '        team: { type: string }\n        role: { type: string, enum: [admin, member] }',
      )
      .replace(
        '      operationId: uploadItem\n',
        '      operationId: uploadItem\n      parameters:\n        - { name: dry_run, in: query, schema: { type: boolean } }\n',
      );
    const model = await buildInlineModel(root, refusedSpec, paramsConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method items.create: body parameter either',
      'method items.create: body parameter parent',
      'method items.list: query parameter page',
      'method items.upload: query parameter dry_run beside a multipart body (no pin shows one)',
      'method items.upload: body parameter thumbnail',
      // `Owner`'s own enum, which only requests send, is written (`CacheControlEphemeralTTL`, A).
    ]);
  });

  it.each([
    { field: 'extra_fields', name: 'ExtraFields' },
    { field: 'overrides', name: 'Overrides' },
    { field: 'marshal_json', name: 'MarshalJSON' },
  ])(
    "refuses a body field $field that clashes with the params struct's $name",
    async ({ field, name }) => {
      const model = await buildInlineModel(
        root,
        paramsSpec.replace(
          '                count: { type: integer }',
          `                count: { type: integer }\n                ${field}: { type: string }`,
        ),
        paramsConfig,
      );

      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
        `the name ${name} in type ItemNewParams, declared by method items.create and method items.create`,
      ]);
    },
  );

  it.each([
    {
      field: 'url_query',
      name: 'URLQuery',
      edit: (spec: string): string =>
        spec.replace(
          '        - { name: limit, in: query, schema: { type: integer } }',
          '        - { name: limit, in: query, schema: { type: integer } }\n        - { name: url_query, in: query, schema: { type: string } }',
        ),
      typeName: 'ItemListParams',
      methodName: 'items.list',
    },
    {
      field: 'marshal_multipart',
      name: 'MarshalMultipart',
      edit: (spec: string): string =>
        spec.replace(
          '                label: { type: string }',
          '                label: { type: string }\n                marshal_multipart: { type: string }',
        ),
      typeName: 'ItemUploadParams',
      methodName: 'items.upload',
    },
  ])(
    "refuses a params field $field that clashes with the params struct's $name",
    async ({ edit, name, typeName, methodName }) => {
      const model = await buildInlineModel(root, edit(paramsSpec), paramsConfig);

      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
        `the name ${name} in type ${typeName}, declared by method ${methodName} and method ${methodName}`,
      ]);
    },
  );

  it.each([
    {
      argument: 'query',
      operation:
        '  /items/find/{query}:\n    get:\n      operationId: findItem\n      parameters:\n        - { name: query, in: path, required: true, schema: { type: string } }\n        - { name: limit, in: query, schema: { type: integer } }\n',
      method: 'find: get /items/find/{query}',
    },
    {
      argument: 'body',
      operation:
        '  /items/tag/{body}:\n    post:\n      operationId: tagItem\n      parameters:\n        - { name: body, in: path, required: true, schema: { type: string } }\n      requestBody:\n        required: true\n        content:\n          application/json:\n            schema: { type: object, properties: { label: { type: string } } }\n',
      method: 'find: post /items/tag/{body}',
    },
  ])(
    'refuses a path parameter named like the params argument $argument',
    async ({ argument, operation, method }) => {
      const responses =
        "      responses:\n        '200':\n          description: The item.\n          content:\n            application/json:\n              schema: { $ref: '#/components/schemas/Item' }\n";
      const model = await buildInlineModel(
        root,
        paramsSpec.replace('  /items/upload:\n', `${operation}${responses}  /items/upload:\n`),
        paramsConfig.replace(
          '      upload: post /items/upload\n',
          `      upload: post /items/upload\n      ${method}\n`,
        ),
      );

      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
        `the name ${argument} in method items.find, declared by path parameter ${argument} and the params argument`,
      ]);
    },
  );

  it('refuses a query, header and path constant the SDK fills in', async () => {
    const model = await buildInlineModel(
      root,
      paramsSpec
        .replace(
          '        - { name: limit, in: query, schema: { type: integer } }',
          [
            '        - { name: limit, in: query, schema: { type: integer } }',
            '        - { name: mode, in: query, required: true, schema: { type: string, enum: [fast], x-stainless-const: true } }',
            '        - { name: x-version, in: header, required: true, schema: { type: string, enum: [v1], x-stainless-const: true } }',
          ].join('\n'),
        )
        .replace(
          '  /items/upload:\n',
          "  /items/kind/{kind}:\n    get:\n      operationId: kindItems\n      parameters:\n        - { name: kind, in: path, required: true, schema: { type: string, enum: [all], x-stainless-const: true } }\n      responses:\n        '200':\n          description: The item.\n          content:\n            application/json:\n              schema: { $ref: '#/components/schemas/Item' }\n  /items/upload:\n",
        ),
      paramsConfig.replace(
        '      upload: post /items/upload\n',
        '      upload: post /items/upload\n      kinds: get /items/kind/{kind}\n',
      ),
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method items.list: query parameter mode',
      'method items.list: header parameter x-version',
      'method items.kinds: path parameter kind',
    ]);
  });

  it('refuses an inline params enum named like a declared model', async () => {
    const model = await buildInlineModel(
      root,
      paramsSpec.replace(
        '    Tier:\n',
        '    ItemNewParamsKind:\n      type: object\n      properties:\n        seen: { type: boolean }\n    Tier:\n',
      ),
      paramsConfig.replace(
        '      tier: Tier\n',
        '      tier: Tier\n      item_new_params_kind: { openapi_uri: ItemNewParamsKind, force_generation: true }\n',
      ),
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^the name ItemNewParamsKind in the root package, declared by /),
      ]),
    );
  });

  it("refuses a both-sides model's params form whose inline enum only requests send", async () => {
    const model = await buildInlineModel(
      root,
      paramsSpec.replace(
        '        unit: { type: string, enum: [days, weeks] }',
        '        unit: { type: string, enum: [days, weeks] }\n        mode: { type: string, enum: [fixed, rolling], writeOnly: true }',
      ),
      paramsConfig,
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method items.create: body parameter window',
      'model Window: property mode',
      'model Window: property unit',
    ]);
  });
});
