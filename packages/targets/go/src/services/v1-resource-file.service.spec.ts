import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/** The v1 type files the snapshots hold. */
const typeFilePaths = ['card.go', 'ping.go', 'shared/union.go'];

/**
 * A spec with every v1 type shape task 454 writes: a declared string enum (with a digit-leading
 * value, ON-50), a declared union of primitives used on both sides of the wire, inline enums, and
 * inline unions with a string, a bool and a model variant; object models' params forms (one used on
 * both sides, one request-only); `uuid` and `date-time` formats; and `id`/`token` leading their
 * field groups.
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
              required: [name]
              properties:
                name: { type: string, description: The card's name. }
                kind: { type: string, enum: [virtual, physical], description: The kind of card. }
                shipping: { $ref: '#/components/schemas/ShippingMethod' }
                amount: { $ref: '#/components/schemas/Amount' }
                tags: { type: array, items: { type: string } }
                card_token: { type: string, format: uuid }
                expires_at: { type: string, format: date-time }
                address: { $ref: '#/components/schemas/Address' }
                provision: { $ref: '#/components/schemas/Provision' }
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
  /status:
    get:
      operationId: getStatus
      responses:
        '200':
          description: The status.
          content:
            application/json:
              schema: { type: string }
components:
  schemas:
    Status:
      type: string
      enum: [up, down]
    Card:
      type: object
      description: A payment card.
      required: [id, state, created_at]
      properties:
        id: { type: string }
        created_at: { type: string, format: date-time }
        token: { type: string, format: uuid }
        state: { type: string, enum: [OPEN, PAUSED, CLOSED], description: The card's state. }
        shipping: { $ref: '#/components/schemas/ShippingMethod' }
        amount: { $ref: '#/components/schemas/Amount' }
        payload:
          description: The provisioning payload.
          oneOf:
            - { type: string }
            - { $ref: '#/components/schemas/Provision' }
        toggle:
          oneOf:
            - { type: boolean }
            - { $ref: '#/components/schemas/Provision' }
        memo: { type: string, nullable: true }
        spend_limit: { type: integer }
    Provision:
      type: object
      properties:
        activation_data: { type: string }
    Address:
      type: object
      description: A postal address.
      required: [line1]
      properties:
        line1: { type: string }
        kind: { type: string, enum: [home, work] }
    ShippingMethod:
      type: string
      description: How the card is shipped.
      enum: [2_DAY, STANDARD, EXPEDITED]
    Amount:
      description: An amount, as a number or as a string.
      oneOf:
        - { type: string }
        - { type: integer }
        - { type: number }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The shapes spec's config, on v1 (no `enable_v2`). */
const shapesConfig = `organization: { name: shapeco }
environments:
  production: https://api.shapes.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: SHAPECO_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  cards:
    models:
      { card: Card, provision: Provision, address: Address, shipping_method: ShippingMethod, amount: Amount }
    methods:
      create: post /cards
  pings:
    models: { status: { openapi_uri: Status, force_generation: true } }
    methods:
      get: get /status
targets:
  go: { package_name: shapeco, options: { go_module_path_override: example.invalid/shapeco-go } }
`;

/** A Go test, written beside the SDK, that decodes each union variant and encodes the params. */
const shapesGoTest = `package shapeco_test

import (
	"encoding/json"
	"testing"
	"time"

	"example.invalid/shapeco-go"
	"example.invalid/shapeco-go/shared"
)

func TestUnionsDecodeAndParamsEncode(t *testing.T) {
	var card shapeco.Card
	data := \`{"id":"c","state":"OPEN","created_at":"2026-01-02T03:04:05Z","payload":"p","toggle":{"activation_data":"a"},"amount":3}\`
	if err := json.Unmarshal([]byte(data), &card); err != nil {
		t.Fatal(err)
	}
	if card.Payload != shared.UnionString("p") {
		t.Fatalf("payload %#v", card.Payload)
	}
	if provision, ok := card.Toggle.(shapeco.Provision); !ok || provision.ActivationData != "a" {
		t.Fatalf("toggle %#v", card.Toggle)
	}
	if !card.CreatedAt.Equal(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)) {
		t.Fatalf("created_at %v", card.CreatedAt)
	}
	if card.Amount != shared.UnionInt(3) || !card.State.IsKnown() || card.JSON.Memo.IsNull() != true {
		t.Fatalf("card %#v", card)
	}
	params := shapeco.CardNewParams{
		Name:     shapeco.F("n"),
		Shipping: shapeco.F(shapeco.ShippingMethod2Day),
		Amount:   shapeco.F[shapeco.AmountUnionParam](shared.UnionFloat(1.5)),
		Address: shapeco.F(shapeco.AddressParam{
			Line1: shapeco.F("1 Main St"),
			Kind:  shapeco.F(shapeco.AddressKindHome),
		}),
		CardToken: shapeco.F("0f8fad5b-d9cb-469f-a165-70867728950e"),
		ExpiresAt: shapeco.F(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)),
	}
	encoded, err := json.Marshal(params)
	want := \`{"address":{"kind":"home","line1":"1 Main St"},"amount":1.5,"card_token":"0f8fad5b-d9cb-469f-a165-70867728950e","expires_at":"2026-01-02T03:04:05Z","name":"n","shipping":"2_DAY"}\`
	if err != nil || string(encoded) != want {
		t.Fatalf("params %s %v", encoded, err)
	}
}
`;

/**
 * A spec with lists of inline string enums (457-E): two in a JSON body (`event_types`, documented, and
 * `status`, whose singular is itself, K:message.go:1389@4b86a0d) and one in a request-only model's
 * params form (`days`, K:schedule.go:247@4b86a0d).
 */
const enumListsSpec = `openapi: 3.0.3
info: { title: Hooks API, version: 1.0.0 }
paths:
  /subscriptions:
    post:
      operationId: createSubscription
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [url]
              properties:
                url: { type: string }
                event_types:
                  type: array
                  description: Event types to send.
                  items: { type: string, enum: [card.created, card.updated] }
                status: { type: array, items: { type: string, enum: [active, paused] } }
                schedule: { $ref: '#/components/schemas/Schedule' }
      responses:
        '200':
          description: The subscription.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Subscription' }
components:
  schemas:
    Subscription:
      type: object
      required: [id]
      properties:
        id: { type: string }
    Schedule:
      type: object
      properties:
        days: { type: array, items: { type: string, enum: [monday, tuesday] } }
`;

/** The enum lists spec's config, on v1. */
const enumListsConfig = `organization: { name: hookco }
environments:
  production: https://api.hooks.invalid
resources:
  subscriptions:
    models: { subscription: Subscription, schedule: Schedule }
    methods:
      create: post /subscriptions
targets:
  go: { package_name: hookco, options: { go_module_path_override: example.invalid/hookco-go } }
`;

/** A Go test, written beside the enum lists SDK, that encodes each list of enums. */
const enumListsGoTest = `package hookco_test

import (
	"encoding/json"
	"testing"

	"example.invalid/hookco-go"
)

func TestEnumListsEncode(t *testing.T) {
	params := hookco.SubscriptionNewParams{
		URL:        hookco.F("u"),
		EventTypes: hookco.F([]hookco.SubscriptionNewParamsEventType{hookco.SubscriptionNewParamsEventTypeCardCreated}),
		Status:     hookco.F([]hookco.SubscriptionNewParamsStatus{hookco.SubscriptionNewParamsStatusPaused}),
		Schedule: hookco.F(hookco.ScheduleParam{
			Days: hookco.F([]hookco.ScheduleDay{hookco.ScheduleDayMonday, hookco.ScheduleDayTuesday}),
		}),
	}
	encoded, err := json.Marshal(params)
	want := \`{"event_types":["card.created"],"schedule":{"days":["monday","tuesday"]},"status":["paused"],"url":"u"}\`
	if err != nil || string(encoded) != want {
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
 * Checks a written v1 SDK is gofmt-canonical, and vets and builds offline.
 *
 * @param directory - the SDK's root.
 */
async function expectBuilds(directory: string): Promise<void> {
  expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
  await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
  await expect(runGoOffline(directory, ['build', './...'])).resolves.toBeTypeOf('string');
}

describe('the v1 types and params (M5b task 454)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v1-types-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'writes client-core under {enable_v2: false} as snapshotted, gofmt-canonical, vetted and built',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildClientCoreModel(repositoryRoot, GoSurface.v1);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'client-core-v1');
      writeTree(directory, files);

      // Only the client behaviours no pin shows are refused (task 463); the v1 types are all written.
      expect(goWriter.inspect(model).shapes.map(({ configKeyPath }) => configKeyPath)).toEqual(
        clientCoreRefusedKeys,
      );
      expect(files.some(({ path }) => path === 'shared/union.go')).toBe(false);
      expect(files.find(({ path }) => path === 'card.go')?.content).toMatchSnapshot('card.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      await expectBuilds(directory);
      await expect(runGoOffline(directory, ['test', '-count=1', './...'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it(
    'writes enums, unions and union params as snapshotted, and they decode and encode',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildInlineModel(root, shapesSpec, shapesConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'shapes-v1');
      writeTree(directory, files);
      writeFileSync(join(directory, 'shapes_test.go'), shapesGoTest);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      for (const path of typeFilePaths) {
        expect(files.find((file) => file.path === path)?.content).toMatchSnapshot(path);
      }
      expect(await goWriter.write(model, context)).toEqual(files);
      await expectBuilds(directory);
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it(
    'writes lists of enums in a JSON body and a params form as L and K do, and they encode (457-E)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildInlineModel(root, enumListsSpec, enumListsConfig);
      const files = await goWriter.write(model, context);
      const subscriptionFile = files.find(({ path }) => path === 'subscription.go')?.content;
      const directory = join(root, 'enum-lists-v1');
      writeTree(directory, files);
      writeFileSync(join(directory, 'enum_lists_test.go'), enumListsGoTest);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(subscriptionFile).toMatchSnapshot('subscription.go');
      // L:eventsubscription.go:234-236,243,371@008aeaf: the field keeps its description; the
      // items' enum is `<Params><Singular>`, declared after `MarshalJSON`.
      expect(subscriptionFile).toContain(
        '\t// Event types to send.\n\tEventTypes param.Field[[]SubscriptionNewParamsEventType] `json:"event_types"`\n',
      );
      expect(subscriptionFile).toContain('\ntype SubscriptionNewParamsEventType string\n');
      expect(subscriptionFile).toMatch(
        /\tStatus +param\.Field\[\[\]SubscriptionNewParamsStatus\] +`json:"status"`\n/,
      );
      expect(subscriptionFile).toContain('\tDays param.Field[[]ScheduleDay] `json:"days"`\n');
      await expectBuilds(directory);
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('refuses a list of nullable enums, and an enum list whose item is named like another inline enum (457-E)', async () => {
    const refusedSpec = enumListsSpec
      .replace(
        '                url: { type: string }\n',
        [
          '                url: { type: string }',
          '                kind: { type: string, enum: [push, pull] }',
          '                kinds: { type: array, items: { type: string, enum: [push, pull] } }',
          '                tags: { type: array, items: { type: string, enum: [a, b], nullable: true } }',
          '',
        ].join('\n'),
      )
      .replace(
        '        days: { type: array',
        '        day: { type: string, enum: [monday, tuesday] }\n        days: { type: array',
      );
    const model = await buildInlineModel(root, refusedSpec, enumListsConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method subscriptions.create: body parameter tags',
      'the name SubscriptionNewParamsKind in the root package, declared by method subscriptions.create and method subscriptions.create',
      'the name ScheduleDay in the root package, declared by model Schedule and model Schedule',
    ]);
  });

  it.each([
    ['an inline enum', 'mode: { type: string, writeOnly: true, enum: [a, b] }'],
    [
      'a list of inline enums',
      'modes: { type: array, writeOnly: true, items: { type: string, enum: [a, b] } }',
    ],
  ])(
    'refuses %s only the params form of a model used on both sides declares, which vet rejected as undefined (457-E fix round 1)',
    async (_shape, propertyLine) => {
      const spec = enumListsSpec
        .replace(
          "                schedule: { $ref: '#/components/schemas/Schedule' }\n",
          "                schedule: { $ref: '#/components/schemas/Schedule' }\n                sub: { $ref: '#/components/schemas/Subscription' }\n",
        )
        .replace(
          '        id: { type: string }\n    Schedule:',
          `        id: { type: string }\n        ${propertyLine}\n    Schedule:`,
        );
      const model = await buildInlineModel(root, spec, enumListsConfig);
      const wireName = propertyLine.slice(0, propertyLine.indexOf(':'));

      expect(goWriter.inspect(model).shapes).toEqual([
        {
          kind: UnwritableShapeKind.notYetWritten,
          specPointer: '/components/schemas/Subscription',
          configKeyPath: null,
          owner: 'F23 (M5)',
          description: `model Subscription: property ${wireName}: an inline enum only its params form declares`,
          subject: 'Subscription',
          userPhrase: `a request-only inline enum on a model used in responses too is not supported (\`${wireName}\`)`,
        },
      ]);
    },
  );

  it('refuses each v1 type shape no pin shows, naming it', async () => {
    const refusedSpec = shapesSpec
      .replace(
        "            - { type: boolean }\n            - { $ref: '#/components/schemas/Provision' }",
        "            - { $ref: '#/components/schemas/Provision' }\n            - { type: object, properties: { a: { type: string } } }",
      )
      .replace('enum: [2_DAY, STANDARD, EXPEDITED]', 'enum: [5m, STANDARD]')
      .replace(
        '                tags: { type: array, items: { type: string } }',
        '                tags: { type: array, items: { type: string } }\n                born: { type: string, format: uri }\n                either: { oneOf: [{ type: string }, { type: integer }] }\n                note: { type: string, nullable: true }',
      );
    const model = await buildInlineModel(root, refusedSpec, shapesConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method cards.create: body parameter born',
      'method cards.create: body parameter either',
      'method cards.create: body parameter note',
      'method cards.create: body parameter shipping',
      'model Card: property shipping',
      'model Card: property toggle',
      'model ShippingMethod: an enum v1 does not write: not a string enum, renamed or nominal, or a value with no observed Go name (ON-50)',
    ]);
  });
});
