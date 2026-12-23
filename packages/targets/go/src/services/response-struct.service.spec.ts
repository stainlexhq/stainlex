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
import { buildClientCoreModel, buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import { GoNamingService } from './go-naming.service.js';
import { GoSourceService } from './go-source.service.js';
import { GoTypeService } from './go-type.service.js';
import { ResponseStructService } from './response-struct.service.js';
import { ResponseTypeService } from './response-type.service.js';
import { UnionService } from './union.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const context = { generatorVersion: '0.0.0-test' };
const toolchain = new ToolchainService(new EnvService());

/**
 * A spec with every v2 response shape task 448 writes: `id` leading the required fields; a required
 * nullable field; an inline enum and a declared enum; string constants; a discriminated union of
 * two object models, declared and used as a field and in a list; an object model used on both
 * sides of the wire, so it has `ToParam` and a params form; and a method's params mixing an
 * optional model with an optional primitive, so the `param.Opt` field comes first (H's order).
 */
const shapesSpec = `openapi: 3.0.3
info: { title: Shapes API, version: 1.0.0 }
paths:
  /cards:
    post:
      operationId: createCard
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name, limits]
              properties:
                name: { type: string }
                limits: { $ref: '#/components/schemas/Limits' }
                backup_limits: { $ref: '#/components/schemas/Limits' }
                memo: { type: string }
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
components:
  schemas:
    Card:
      type: object
      required: [brand, id, limits, object, closed_reason]
      properties:
        brand: { type: string }
        id: { type: string }
        limits: { $ref: '#/components/schemas/Limits' }
        object: { type: string, enum: [card], x-stainless-const: true }
        closed_reason: { type: string, nullable: true, description: Why the card closed. }
        state: { type: string, enum: [OPEN, PAUSED], description: The card state. }
        network: { $ref: '#/components/schemas/Network' }
        last_event: { $ref: '#/components/schemas/Event' }
        events: { type: array, items: { $ref: '#/components/schemas/Event' } }
        memo: { type: string, nullable: true }
    Limits:
      type: object
      description: Spend limits.
      required: [daily]
      properties:
        daily: { type: integer }
        monthly: { type: integer }
    Network:
      type: string
      description: The card network.
      enum: [visa, mastercard]
    Event:
      oneOf:
        - { $ref: '#/components/schemas/CardOpened' }
        - { $ref: '#/components/schemas/CardPaused' }
      discriminator:
        propertyName: type
        mapping:
          card.opened: '#/components/schemas/CardOpened'
          card.paused: '#/components/schemas/CardPaused'
    CardOpened:
      type: object
      required: [type, card_id, opened_by]
      properties:
        type: { type: string, enum: [card.opened], x-stainless-const: true }
        card_id: { type: string }
        opened_by: { type: string }
    CardPaused:
      type: object
      required: [type, card_id]
      properties:
        type: { type: string, enum: [card.paused], x-stainless-const: true }
        card_id: { type: string }
        reason: { type: string }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The shapes spec's config: one resource declaring every model. */
const shapesConfig = `organization: { name: shapeco }
environments:
  production: https://api.shapes.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: SHAPECO_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  cards:
    models:
      card: Card
      limits: Limits
      network: Network
      event: Event
      card_opened: CardOpened
      card_paused: CardPaused
    methods:
      create: post /cards
targets:
  go: { package_name: shapeco, options: { go_module_path_override: example.invalid/shapeco-go, enable_v2: true } }
`;

/** A Go test beside the shapes SDK: the union, enums and constants decode; the params encode. */
const shapesGoTest = `package shapeco_test

import (
	"encoding/json"
	"testing"

	"example.invalid/shapeco-go"
	"example.invalid/shapeco-go/shared/constant"
)

func TestResponsesDecodeAndParamsEncode(t *testing.T) {
	var card shapeco.Card
	data := \`{"id":"c","brand":"b","object":"card","closed_reason":null,"state":"OPEN","network":"visa","limits":{"daily":5},"last_event":{"type":"card.paused","card_id":"c","reason":"r"},"events":[{"type":"card.opened","card_id":"c","opened_by":"o"}]}\`
	if err := json.Unmarshal([]byte(data), &card); err != nil {
		t.Fatal(err)
	}
	paused, ok := card.LastEvent.AsAny().(shapeco.CardPaused)
	if !ok || paused.Reason != "r" || card.LastEvent.Reason != "r" || card.LastEvent.Type != "card.paused" {
		t.Fatalf("last_event %#v", card.LastEvent)
	}
	if opened := card.Events[0].AsCardOpened(); opened.OpenedBy != "o" || opened.Type != "card.opened" {
		t.Fatalf("events %#v", card.Events)
	}
	if card.State != shapeco.CardStateOpen || card.Network != shapeco.NetworkVisa || card.Object != "card" {
		t.Fatalf("card %#v", card)
	}
	if card.JSON.ClosedReason.Valid() || !card.JSON.Brand.Valid() {
		t.Fatalf("metadata %#v", card.JSON)
	}
	zero, err := json.Marshal(constant.Card(""))
	if err != nil || string(zero) != \`"card"\` || constant.ValueOf[constant.CardPaused]() != "card.paused" {
		t.Fatalf("constant %s %v", zero, err)
	}
	limits, err := json.Marshal(card.Limits.ToParam())
	if err != nil || string(limits) != \`{"daily":5}\` {
		t.Fatalf("ToParam %s %v", limits, err)
	}
	params := shapeco.CardNewParams{Name: "n", Limits: shapeco.LimitsParam{Daily: 7}}
	encoded, err := json.Marshal(params)
	if err != nil || string(encoded) != \`{"limits":{"daily":7},"name":"n"}\` {
		t.Fatalf("params %s %v", encoded, err)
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

/**
 * Checks a written SDK is gofmt-canonical, and vets and builds offline.
 *
 * @param directory - the SDK's root.
 */
async function expectBuilds(directory: string): Promise<void> {
  expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
  await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
  await expect(runGoOffline(directory, ['build', './...'])).resolves.toBeTypeOf('string');
}

describe('the v2 response structs, unions and enums (M5b task 448)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v2-responses-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes every response shape as snapshotted; the SDK builds and its Go test passes',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildInlineModel(root, shapesSpec, shapesConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'shapes-v2');
      writeTree(directory, files);
      writeFileSync(join(directory, 'shapes_test.go'), shapesGoTest);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      for (const path of ['card.go', 'shared/constant/constants.go']) {
        expect(files.find((file) => file.path === path)?.content).toMatchSnapshot(path);
      }
      expect(await goWriter.write(model, context)).toEqual(files);
      await expectBuilds(directory);
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('parity round 5 fix round 1: still flattens a union whose variant is a nullable component', async () => {
    const nullableVariantSpec = shapesSpec.replace(
      '    CardPaused:\n      type: object\n',
      '    CardPaused:\n      type: object\n      nullable: true\n',
    );
    expect(nullableVariantSpec).not.toBe(shapesSpec);
    const model = await buildInlineModel(root, nullableVariantSpec, shapesConfig);
    const card = (await goWriter.write(model, context)).find(({ path }) => path === 'card.go');

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(card?.content).toContain('func (u EventUnion) AsAny() anyEvent {');
  });

  it('writes client-core with the constant package and no constant (H ships it empty)', async () => {
    const model = await buildClientCoreModel(repositoryRoot, GoSurface.v2);
    const files = await goWriter.write(model, context);

    expect(
      files.find(({ path }) => path === 'shared/constant/constants.go')?.content,
    ).toMatchSnapshot('client-core shared/constant/constants.go');
  });

  it("writes serialisation's Item and its inline enum as snapshotted, and refuses the params shapes no pin shows", async () => {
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
    const item = model.models.find(({ name }) => name === 'Item');
    if (item === undefined) {
      throw new Error('serialisation declares Item');
    }

    expect(
      responseStructService.renderModel(item, goWriter.buildSdkContext(model, '0.0.0-test')),
    ).toMatchSnapshot('serialisation Item');
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method items.list: query parameter filter',
      'method items.list: query parameter ids',
      'method items.list: query parameter since',
      'method items.count_default: query parameter limit',
      'method items.trace: header parameter x-trace-id',
    ]);
  });

  it('refuses each response union, constant and name clash no pin shows, naming it', async () => {
    const refusedSpec = shapesSpec
      .replace(
        "      discriminator:\n        propertyName: type\n        mapping:\n          card.opened: '#/components/schemas/CardOpened'\n          card.paused: '#/components/schemas/CardPaused'\n",
        '',
      )
      .replace(
        '        memo: { type: string, nullable: true }',
        "        memo: { type: string, nullable: true }\n        either: { oneOf: [{ type: string }, { $ref: '#/components/schemas/Limits' }] }\n        version: { type: string, enum: [2026-01-01], x-stainless-const: true }\n        kind: { type: string, enum: [card_opened], x-stainless-const: true }\n        opened: { type: string, enum: [yes, no] }",
      );
    const model = await buildInlineModel(root, refusedSpec, shapesConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'model Card: property either',
      'model Card: property events',
      'model Card: property last_event',
      'model Card: property version',
      'model Event: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses',
      "the name CardOpened in package constant, declared by constant 'card_opened' and constant 'card.opened'",
      'the name CardOpened in the root package, declared by model Card property opened and model CardOpened',
    ]);
  });

  it('refuses a params form that holds a type v2 params do not write, and the body field that uses it', async () => {
    const refusedSpec = shapesSpec.replace(
      '        monthly: { type: integer }',
      '        monthly: { type: integer }\n        note: { type: string, format: date-time, writeOnly: true }',
    );
    const model = await buildInlineModel(root, refusedSpec, shapesConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method cards.create: body parameter limits',
      'method cards.create: body parameter backup_limits',
      'model Limits: its params form',
    ]);
  });

  it.each([
    {
      clash: 'a discriminator value naming AsAny',
      edit: (spec: string): string =>
        spec
          .replace(
            "card.paused: '#/components/schemas/CardPaused'",
            "any: '#/components/schemas/CardPaused'",
          )
          .replace('enum: [card.paused]', 'enum: [any]'),
      config: shapesConfig,
      name: 'the name AsAny in type EventUnion',
    },
    {
      clash: "a constant named like the package's ValueOf",
      edit: (spec: string): string =>
        spec.replace('enum: [card], x-stainless-const', 'enum: [value_of], x-stainless-const'),
      config: shapesConfig,
      name: 'the name ValueOf in package constant',
    },
    {
      clash: "a constant named like the package's Constant",
      edit: (spec: string): string =>
        spec.replace('enum: [card], x-stainless-const', 'enum: [constant], x-stainless-const'),
      config: shapesConfig,
      name: 'the name Constant in package constant',
    },
    {
      clash: 'a params form named like a declared model',
      edit: (spec: string): string =>
        spec.replace(
          '    Network:\n',
          '    LimitsParam:\n      type: object\n      properties:\n        cap: { type: integer }\n    Network:\n',
        ),
      config: shapesConfig.replace(
        '      limits: Limits\n',
        '      limits: Limits\n      limits_param: { openapi_uri: LimitsParam, force_generation: true }\n',
      ),
      name: 'the name LimitsParam in the root package',
    },
    {
      clash: 'two inline names that coincide',
      edit: (spec: string): string =>
        spec
          .replace(
            '        memo: { type: string, nullable: true }',
            '        memo: { type: string, nullable: true }\n        opened_at: { type: string, enum: [early, late] }',
          )
          .replace(
            '        opened_by: { type: string }',
            '        opened_by: { type: string }\n        at: { type: string, enum: [desk, phone] }',
          ),
      config: shapesConfig,
      name: 'the name CardOpenedAt in the root package',
    },
    {
      clash: 'a property named like the metadata ExtraFields',
      edit: (spec: string): string =>
        spec.replace(
          '        memo: { type: string, nullable: true }',
          '        memo: { type: string, nullable: true }\n        extra_fields: { type: string }',
        ),
      config: shapesConfig,
      name: 'the name ExtraFields in type Card.JSON',
    },
    {
      clash: 'a declared union named like a declared object',
      edit: (spec: string): string =>
        spec.replace(
          '    Network:\n',
          '    EventUnion:\n      type: object\n      properties:\n        seen: { type: boolean }\n    Network:\n',
        ),
      config: shapesConfig.replace(
        '      event: Event\n',
        '      event: Event\n      event_union: { openapi_uri: EventUnion, force_generation: true }\n',
      ),
      name: 'the name EventUnion in the root package',
    },
  ])('refuses $clash as a name clash', async ({ edit, config, name }) => {
    const model = await buildInlineModel(root, edit(shapesSpec), config);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual(
      expect.arrayContaining([expect.stringMatching(new RegExp(`^${name}, declared by `))]),
    );
  });
});
