import {
  DiagnosticSeverity,
  type IDiagnostic,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import { WebhookKeyEncoding } from '../enums/webhook-key-encoding.enum.js';
import type { IWebhookUnwrapMethodModel } from '../interfaces/i-webhook-unwrap-method-model.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

/** An event schema whose `type` is the one value `eventType`. */
const toEventSchemaLines = (name: string, eventType: string): string[] => [
  `    ${name}:`,
  '      type: object',
  '      required: [type]',
  '      properties:',
  `        type: { type: string, const: ${eventType} }`,
  '        id: { type: string }',
];

/** A webhook operation whose JSON body is a `$ref` to `schemaName`. */
const toWebhookLines = (key: string, mediaType: string, schemaName: string): string[] => [
  `  ${key}:`,
  '    post:',
  '      requestBody:',
  '        content:',
  `          ${mediaType}:`,
  `            schema: { $ref: '#/components/schemas/${schemaName}' }`,
  "      responses: { '200': { description: ok } }",
];

/** A webhook operation whose JSON body is an inline object whose `type` is the one value `eventType`. */
const toInlineWebhookLines = (key: string, eventType: string): string[] => [
  `  ${key}:`,
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  `              properties: { type: { type: string, const: ${eventType} } }`,
];

/** A 3.1 spec with one `GET /cards` operation and the webhooks given. */
const toSpecYaml = (webhookLines: readonly string[]): string =>
  [
    'openapi: 3.1.0',
    'info: { title: Hooks API, version: 1.0.0 }',
    'paths:',
    '  /cards:',
    '    get:',
    "      responses: { '200': { description: ok } }",
    ...webhookLines,
    'components:',
    '  schemas:',
    ...toEventSchemaLines('CardCreatedEvent', 'card.created'),
    ...toEventSchemaLines('CardUpdatedEvent', 'card.updated'),
    '',
  ].join('\n');

const twoWebhooksSpecYaml = toSpecYaml([
  'webhooks:',
  ...toWebhookLines('cardCreated', 'application/json', 'CardCreatedEvent'),
  ...toWebhookLines('cardUpdated', 'application/json', 'CardUpdatedEvent'),
]);

/** A config whose `webhooks` resource declares the method lines given. */
const toConfigYaml = (
  methodLines: readonly string[],
  clientLines: readonly string[] = [],
): string =>
  [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  typescript: { package_name: acme }',
    'client_settings:',
    '  opts:',
    '    webhook_secret: { type: string, nullable: true, read_env: ACME_WEBHOOK_SECRET }',
    'resources:',
    ...clientLines,
    '  cards:',
    '    methods:',
    '      list: get /cards',
    '  webhooks:',
    '    methods:',
    ...methodLines,
    '',
  ].join('\n');

/** A config whose only methods are the `webhooks` resource's method lines given. */
const toWebhookOnlyConfigYaml = (methodLines: readonly string[]): string =>
  toConfigYaml(methodLines).replace('  cards:\n    methods:\n      list: get /cards\n', '');

/** Finds the webhook-unwrap methods of the `webhooks` resource. */
function listWebhookMethods(build: IInlineBuild): readonly IWebhookUnwrapMethodModel[] {
  return build.model.resources.find(({ name }) => name === 'webhooks')?.webhookUnwrapMethods ?? [];
}

/** Finds one webhook-unwrap method by name. */
function findWebhookMethod(build: IInlineBuild, name: string): IWebhookUnwrapMethodModel {
  const method = listWebhookMethods(build).find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`webhooks.${name} was not built`);
  }
  return method;
}

/** Lists the findings of the given codes, as `<code> <severity> <spec pointer or config key path>`. */
function listFindings(build: IInlineBuild, codes: readonly string[]): string[] {
  return build.diagnostics
    .filter(({ code }) => codes.includes(code))
    .map(
      ({ code, severity, location }: IDiagnostic) =>
        `${code} ${severity} ${location.spec?.jsonPointer ?? location.config?.keyPath ?? ''}`,
    );
}

/** The variant names and discriminator values of a method's event union. */
function describeEvent(method: IWebhookUnwrapMethodModel): string[] {
  return method.event.kind === TypeReferenceKind.union
    ? method.event.variants.map(
        ({ name, discriminatorValue }) => `${name}=${String(discriminatorValue)}`,
      )
    : [];
}

const webhookCodes = [
  'Webhook/OASWebhooksMissing',
  'Webhook/OperationNotFound',
  'Webhook/UnsupportedContentType',
  'ClientOpt/NotFound',
  'Config/NotYetHonoured',
  'Config/KeyNotApplicable',
];

describe('WebhookUnwrapMethodService', () => {
  it('event_types {card.created: cardCreated} gives a one-variant union', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        event_types: { card.created: cardCreated }',
        '        discriminator: type',
        '        webhook_key_opt: webhook_secret',
        '        description: Verifies and parses a webhook.',
        '        summary: Unwrap a webhook.',
      ]),
    );
    const unwrap = findWebhookMethod(build, 'unwrap');

    expect(
      build.diagnostics.filter(({ severity }) => severity !== DiagnosticSeverity.note),
    ).toEqual([]);
    expect(describeEvent(unwrap)).toEqual(['CardCreatedEvent=card.created']);
    expect(unwrap).toMatchObject({
      discriminator: 'type',
      key: { optionName: 'webhook_secret', encoding: WebhookKeyEncoding.base64 },
      description: 'Verifies and parses a webhook.',
      summary: 'Unwrap a webhook.',
      deprecation: null,
      excludedTargets: [],
      cli: { isEnabled: true },
      configKeyPath: 'resources.webhooks.methods.unwrap',
      eventSpecPointers: ['/webhooks/cardCreated/post'],
    });
  });

  it('empty event_types takes every webhook, and an OpenAPI discriminator object gives its propertyName', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        event_types: {}',
        '        discriminator: { propertyName: type }',
      ]),
    );
    const unwrap = findWebhookMethod(build, 'unwrap');

    expect(
      build.diagnostics.filter(({ severity }) => severity !== DiagnosticSeverity.note),
    ).toEqual([]);
    expect(describeEvent(unwrap)).toEqual([
      'CardCreatedEvent=card.created',
      'CardUpdatedEvent=card.updated',
    ]);
    expect(unwrap.discriminator).toBe('type');
  });

  it('webhook_key_opt {name: webhook_secret, encoding: utf-8} gives a utf8 key', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap_raw:',
        '        type: webhook_unwrap',
        '        webhook_key_opt: { name: webhook_secret, encoding: utf-8 }',
      ]),
    );

    expect(
      build.diagnostics.filter(({ severity }) => severity !== DiagnosticSeverity.note),
    ).toEqual([]);
    expect(findWebhookMethod(build, 'unwrap_raw').key).toEqual({
      optionName: 'webhook_secret',
      encoding: WebhookKeyEncoding.utf8,
    });
  });

  it('null gives key null, as an absent webhook_key_opt does', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unsafe_unwrap:',
        '        type: webhook_unwrap',
        '        webhook_key_opt: null',
        '      parse_unsafe:',
        '        type: webhook_unwrap',
      ]),
    );

    expect(findWebhookMethod(build, 'unsafe_unwrap').key).toBeNull();
    expect(findWebhookMethod(build, 'parse_unsafe').key).toBeNull();
    expect(findWebhookMethod(build, 'parse_unsafe').discriminator).toBeNull();
  });

  it('a webhook_key_opt naming no client option is ClientOpt/NotFound (Warning) and no key', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        webhook_key_opt: nope',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'ClientOpt/NotFound warning resources.webhooks.methods.unwrap.webhook_key_opt',
    ]);
    expect(findWebhookMethod(build, 'unwrap').key).toBeNull();
  });

  it('a spec without webhooks is Webhook/OASWebhooksMissing (Error) and the method is left out', async () => {
    const build = await buildInlineSdkModel(
      toSpecYaml([]),
      toConfigYaml(['      unwrap:', '        type: webhook_unwrap']),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/OASWebhooksMissing error resources.webhooks.methods.unwrap',
    ]);
    expect(listWebhookMethods(build)).toEqual([]);
  });

  it('an event_types entry naming no webhook is Webhook/OperationNotFound (Error) and the method is left out', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        event_types: { card.deleted: cardDeleted }',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/OperationNotFound error resources.webhooks.methods.unwrap.event_types["card.deleted"]',
    ]);
    expect(listWebhookMethods(build)).toEqual([]);
  });

  it('a webhook whose body is not JSON is Webhook/UnsupportedContentType (Error) and the method is left out', async () => {
    const build = await buildInlineSdkModel(
      toSpecYaml(['webhooks:', ...toWebhookLines('cardCreated', 'text/plain', 'CardCreatedEvent')]),
      toConfigYaml(['      unwrap:', '        type: webhook_unwrap']),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/UnsupportedContentType error /webhooks/cardCreated/post/requestBody',
    ]);
    expect(listWebhookMethods(build)).toEqual([]);
  });

  it('skip_test_reason on a webhook_unwrap method raises Config/KeyNotApplicable, since no endpoint test is written for it (F35, OD-52)', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        skip_test_reason: needs a signed payload',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Config/KeyNotApplicable error resources.webhooks.methods.unwrap.skip_test_reason',
    ]);
  });

  it('reports the keys each method type cannot apply, and keeps refusing a webhook method on $client', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml(
        [
          '      unwrap:',
          '        type: webhook_unwrap',
          '        endpoint: post /cards',
          '      list:',
          '        endpoint: get /cards',
          '        discriminator: type',
          '        description: Lists cards.',
          '      list_all: { type: alias, to: list, summary: Lists every card. }',
        ],
        ['  $client:', '    methods:', '      unwrap: { type: webhook_unwrap }'],
      ),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Config/NotYetHonoured error resources.$client.methods.unwrap',
      'Config/KeyNotApplicable error resources.webhooks.methods.unwrap.endpoint',
      'Config/KeyNotApplicable error resources.webhooks.methods.list.discriminator',
      'Config/NotYetHonoured error resources.webhooks.methods.list.description',
      'Config/NotYetHonoured error resources.webhooks.methods.list_all.summary',
    ]);
    expect(build.model.client.methods).toEqual([]);
    expect(
      build.diagnostics.filter(
        ({ severity, code }) =>
          severity === DiagnosticSeverity.error && !webhookCodes.includes(code),
      ),
    ).toEqual([]);
  });
  it('names an inline event by its event_types key, else by its webhooks entry name (I2)', async () => {
    const specYaml = toSpecYaml([
      'webhooks:',
      ...toInlineWebhookLines('cardCreated', 'card.created'),
      ...toInlineWebhookLines('cardUpdated', 'card.updated'),
    ]);
    const named = await buildInlineSdkModel(
      specYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        event_types: { card.created: cardCreated }',
        '        discriminator: type',
      ]),
    );
    const inferred = await buildInlineSdkModel(
      specYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        discriminator: type',
      ]),
    );

    expect(describeEvent(findWebhookMethod(named, 'unwrap'))).toEqual(['CardCreated=card.created']);
    expect(describeEvent(findWebhookMethod(inferred, 'unwrap'))).toEqual([
      'CardCreated=card.created',
      'CardUpdated=card.updated',
    ]);
    expect(
      [...named.diagnostics, ...inferred.diagnostics].filter(
        ({ code }) => code === 'Schema/CannotInferUnionVariantName',
      ),
    ).toEqual([]);
  });

  it('a webhooks entry with no operation is Webhook/OperationNotFound (Error) at the entry, and the method is left out (I3)', async () => {
    const build = await buildInlineSdkModel(
      toSpecYaml([
        'webhooks:',
        ...toWebhookLines('cardCreated', 'application/json', 'CardCreatedEvent'),
        '  cardUpdated:',
        '    parameters: []',
      ]),
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '      unwrap_created:',
        '        type: webhook_unwrap',
        '        event_types: { card.created: cardCreated }',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/OperationNotFound error /webhooks/cardUpdated',
    ]);
    expect(listWebhookMethods(build).map(({ name }) => name)).toEqual(['unwrap_created']);
  });

  it('a path-item $ref webhooks entry named by event_types is Webhook/OperationNotFound (I3)', async () => {
    const build = await buildInlineSdkModel(
      toSpecYaml([
        'webhooks:',
        ...toWebhookLines('cardCreated', 'application/json', 'CardCreatedEvent'),
        "  cardUpdated: { $ref: '#/webhooks/cardCreated' }",
      ]),
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        event_types: { card.updated: cardUpdated }',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/OperationNotFound error /webhooks/cardUpdated',
    ]);
    expect(listWebhookMethods(build)).toEqual([]);
  });

  it('an event_types value may point into webhooks as #/webhooks/<name> (ruling 1)', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        "        event_types: { card.updated: '#/webhooks/cardUpdated' }",
        '        discriminator: type',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([]);
    expect(describeEvent(findWebhookMethod(build, 'unwrap'))).toEqual([
      'CardUpdatedEvent=card.updated',
    ]);
  });

  it('a webhook with no request body is Webhook/UnsupportedContentType at its operation, once for two methods (ruling 2)', async () => {
    const build = await buildInlineSdkModel(
      toSpecYaml([
        'webhooks:',
        '  cardCreated:',
        '    post:',
        "      responses: { '200': { description: ok } }",
      ]),
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '      unsafe_unwrap:',
        '        type: webhook_unwrap',
        '        webhook_key_opt: null',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/UnsupportedContentType error /webhooks/cardCreated/post',
    ]);
    expect(listWebhookMethods(build)).toEqual([]);
  });

  it('reads a discriminator object mapping, and reports a mapping without propertyName (ruling 8)', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        discriminator:',
        '          propertyName: type',
        "          mapping: { created: '#/components/schemas/CardCreatedEvent' }",
        '      parse:',
        '        type: webhook_unwrap',
        "        discriminator: { mapping: { created: '#/components/schemas/CardCreatedEvent' } }",
      ]),
    );

    expect(describeEvent(findWebhookMethod(build, 'unwrap'))).toEqual([
      'CardCreatedEvent=created',
      'CardUpdatedEvent=card.updated',
    ]);
    expect(findWebhookMethod(build, 'parse').discriminator).toBeNull();
    expect(listFindings(build, webhookCodes)).toEqual([
      'Config/KeyNotApplicable error resources.webhooks.methods.parse.discriminator.mapping',
    ]);
  });

  it('a webhook_key_opt object without a name is ClientOpt/NotFound (Warning) and no key', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        webhook_key_opt: { encoding: utf-8 }',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'ClientOpt/NotFound warning resources.webhooks.methods.unwrap.webhook_key_opt',
    ]);
    expect(build.diagnostics.map(({ message }) => message).join(' ')).not.toContain('undefined');
    expect(findWebhookMethod(build, 'unwrap').key).toBeNull();
  });

  it('reads no webhooks from an OpenAPI 3.0 document, where webhooks is not a field (I1)', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml.replace('openapi: 3.1.0', 'openapi: 3.0.3'),
      toConfigYaml(['      unwrap:', '        type: webhook_unwrap']),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Webhook/OASWebhooksMissing error resources.webhooks.methods.unwrap',
    ]);
  });
  it('a websocket key on a webhook_unwrap method is Config/KeyNotApplicable, and a description on an http method is reported once (I4)', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toConfigYaml([
        '      unwrap:',
        '        type: webhook_unwrap',
        '        path: /socket',
        '      list:',
        '        endpoint: get /cards',
        '        description: Lists cards.',
      ]),
    );

    expect(listFindings(build, webhookCodes)).toEqual([
      'Config/KeyNotApplicable error resources.webhooks.methods.unwrap.path',
      'Config/NotYetHonoured error resources.webhooks.methods.list.description',
    ]);
  });

  it('a webhook-only SDK builds without NoHTTPMethodFound (OD-17)', async () => {
    const build = await buildInlineSdkModel(
      twoWebhooksSpecYaml,
      toWebhookOnlyConfigYaml(['      unwrap:', '        type: webhook_unwrap']),
    );

    expect(build.diagnostics.map(({ code }) => code)).not.toContain('NoHTTPMethodFound');
    expect(findWebhookMethod(build, 'unwrap').name).toBe('unwrap');
  });

  it('a webhook-only SDK whose method is refused still stops with NoHTTPMethodFound (OD-17)', async () => {
    const build = buildInlineSdkModel(
      toSpecYaml([]),
      toWebhookOnlyConfigYaml(['      unwrap:', '        type: webhook_unwrap']),
    );

    await expect(build).rejects.toBeInstanceOf(PipelineStoppedException);
  });

  it('an unhonoured extension inside an unwrapped webhook body is judged as written, not a Note (task 80)', async () => {
    const build = await buildInlineSdkModel(
      toSpecYaml([
        'webhooks:',
        '  cardTagged:',
        '    post:',
        '      requestBody:',
        '        content:',
        '          application/json:',
        '            schema:',
        '              type: object',
        '              properties:',
        '                type: { type: string, const: card.tagged }',
        '              x-stainless-param: false',
      ]),
      toConfigYaml(['      unwrap:', '        type: webhook_unwrap']),
    );

    expect(findWebhookMethod(build, 'unwrap').eventSpecPointers).toEqual([
      '/webhooks/cardTagged/post',
    ]);
    expect(
      build.diagnostics
        .filter(({ location }) => location.spec?.jsonPointer.includes('x-stainless-param') === true)
        .map(({ code, severity }) => `${code} ${severity}`),
    ).toEqual(['Config/NotYetHonoured error']);
  });
});
