import type { IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** An object response with one property, as YAML lines under the operation. */
const objectResponse = [
  '      responses:',
  "        '200':",
  '          description: OK.',
  '          content:',
  '            application/json:',
  '              schema: { type: object, properties: { id: { type: string } } }',
].join('\n');

/**
 * Writes a JSON request body with one property.
 *
 * @param extraKeys - more schema keys, each written `, key: value`.
 * @returns the YAML lines under the operation.
 */
function requestBody(extraKeys: string): string {
  return [
    '      requestBody:',
    '        content:',
    '          application/json:',
    `            schema: { type: object, properties: { name: { type: string } }${extraKeys} }`,
  ].join('\n');
}

/**
 * Writes a spec of `post /<path>` endpoints, each taking a body and returning an object.
 *
 * @param paths - the paths, without their leading slash.
 * @param extraBodyKeys - more request-body schema keys.
 * @returns the spec.
 */
function specWithPosts(paths: readonly string[], extraBodyKeys = ''): string {
  return [
    'openapi: 3.0.3',
    'info: { title: Naming API, version: 1.0.0 }',
    'paths:',
    ...paths.flatMap((path) => [
      `  /${path}:`,
      '    post:',
      requestBody(extraBodyKeys),
      objectResponse,
    ]),
    'components:',
    '  schemas:',
    '    AccountCreateParams: { type: object, properties: { other: { type: integer } } }',
    '',
  ].join('\n');
}

/**
 * Writes a config.
 *
 * @param resourcesYaml - the `resources:` body, already indented.
 * @returns the config.
 */
function configWith(resourcesYaml: string): string {
  return `organization: { name: acme }\nenvironments: { production: https://x.example }\nreadme: {}\nresources:\n${resourcesYaml}`;
}

const accountsCreate = '  accounts:\n    methods:\n      create: post /accounts\n';

describe('MethodTypeNamingService', () => {
  it('names params and response types <Resource><Method>Params and <Resource><Method>Response', async () => {
    const { model } = await buildInlineSdkModel(
      specWithPosts(['accounts']),
      configWith(accountsCreate),
    );
    const [method] = model.resources[0]?.methods ?? [];

    expect([method?.paramsTypeName, method?.responseTypeName]).toEqual([
      'AccountCreateParams',
      'AccountCreateResponse',
    ]);
  });

  it("standalone_api keeps the resource's own name and drops its ancestors, even under use_namespace_in_type_names", async () => {
    const { model } = await buildInlineSdkModel(
      specWithPosts(['universal']),
      configWith(
        [
          '  classifications:',
          '    subresources:',
          '      universal:',
          '        standalone_api: true',
          '        use_namespace_in_type_names: true',
          '        methods:',
          '          create: post /universal',
          '',
        ].join('\n'),
      ),
    );
    const [method] = model.resources[0]?.subresources[0]?.methods ?? [];

    expect([method?.paramsTypeName, method?.responseTypeName]).toEqual([
      'UniversalCreateParams',
      'UniversalCreateResponse',
    ]);
  });

  it('names the inline item of an array response <Response>Item, a member of the response type', async () => {
    const spec = [
      'openapi: 3.0.3',
      'info: { title: Naming API, version: 1.0.0 }',
      'paths:',
      '  /scans:',
      '    get:',
      '      responses:',
      "        '200':",
      '          description: OK.',
      '          content:',
      '            application/json:',
      '              schema:',
      '                type: array',
      '                items: { type: object, properties: { id: { type: string } } }',
      '',
    ].join('\n');
    const { model } = await buildInlineSdkModel(
      spec,
      configWith('  scans:\n    methods:\n      list: get /scans\n'),
    );
    const [method] = model.resources[0]?.methods ?? [];

    expect(method?.responseTypeName).toBe('ScanListResponse');
    expect(method?.responseType).toMatchObject({
      kind: TypeReferenceKind.array,
      items: {
        kind: TypeReferenceKind.object,
        nestedName: { parentNames: ['ScanListResponse'], name: 'ScanListResponseItem' },
      },
    });
  });

  it('x-stainless-param names the params type', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts'], ', x-stainless-param: NewAccount'),
      configWith(accountsCreate),
    );

    expect(model.resources[0]?.methods[0]?.paramsTypeName).toBe('NewAccount');
    expect(diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured')).toEqual([]);
  });

  it('x-stainless-param: false is not honoured yet, so it is reported rather than ignored', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts'], ', x-stainless-param: false'),
      configWith(accountsCreate),
    );
    const notHonoured = diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured');

    expect(model.resources[0]?.methods[0]?.paramsTypeName).toBe('AccountCreateParams');
    expect(notHonoured.map(({ message, detail }) => ({ message, detail }))).toEqual([
      {
        message:
          'x-stainless-param is not honoured yet; it would change the typescript output, which must match Stainless.',
        detail: 'Owner: F8 (phase 2).',
      },
    ]);
  });

  it('an inferred name a declared model has is Model/GeneratedNameClash', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts']),
      configWith(
        '  accounts:\n    models: { account_create_params: AccountCreateParams }\n    methods:\n      create: post /accounts\n',
      ),
    );
    const clashes = diagnostics.filter(({ code }) => code === 'Model/GeneratedNameClash');

    expect(clashes.map(({ message }) => message)).toEqual([
      'The params type of accounts.create is named AccountCreateParams, which a declared model already is.',
    ]);
  });

  it('two inferred names alike are Name/Collision, and the later gets the next free suffix', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts', 'account']),
      configWith(`${accountsCreate}  account:\n    methods:\n      create: post /account\n`),
    );
    const collisions = diagnostics.filter(({ code }) => code === 'Name/Collision');

    expect(model.resources.map(({ methods }) => methods[0]?.paramsTypeName)).toEqual([
      'AccountCreateParams',
      'AccountCreateParams2',
    ]);
    expect(collisions.map(({ severity }) => severity)).toEqual(['warning', 'warning']);
  });

  it('a name that cannot start a type is Schema/CannotInferName with a placeholder', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts']),
      configWith("  '3ds':\n    methods:\n      2fa: post /accounts\n"),
    );
    const [method] = model.resources[0]?.methods ?? [];

    expect([method?.paramsTypeName, method?.responseTypeName]).toEqual([
      'UnnamedParams',
      'UnnamedResponse',
    ]);
    expect(diagnostics.filter(({ code }) => code === 'Schema/CannotInferName')).toHaveLength(2);
  });

  it('two properties alike in snake_case are Schema/PropertyNameCollision', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts']).replace(
        'properties: { name: { type: string } }',
        'properties: { fooBar: { type: string }, foo_bar: { type: string } }',
      ),
      configWith(accountsCreate),
    );
    const collisions = diagnostics.filter(({ code }) => code === 'Schema/PropertyNameCollision');

    expect(collisions.map(({ message }) => message)).toEqual([
      'The properties fooBar and foo_bar are both foo_bar in snake_case, so a target that cases them cannot tell them apart.',
    ]);
  });

  it('a request body that copies a declared model keeps its fields and its params type', async () => {
    const { model } = await buildInlineSdkModel(
      specWithPosts(['accounts']).replace(
        '    AccountCreateParams:',
        '    Named: { type: object, properties: { name: { type: string } } }\n    AccountCreateParams:',
      ),
      configWith(
        '  accounts:\n    models: { named: Named }\n    methods:\n      create: post /accounts\n',
      ),
    );
    const [method] = model.resources[0]?.methods ?? [];

    expect(method?.paramsTypeName).toBe('AccountCreateParams');
    expect(method?.parameters.map(({ wireName }) => wireName)).toEqual(['name']);
    expect(method?.unmodelledShapes).toEqual([]);
  });
});

/**
 * Lists each method's params type name, the client's own methods first, then every resource's at
 * any depth, in config order.
 *
 * @param model - the SDK model.
 * @returns `<dotted method path>: <params type name>` lines.
 */
function listParamsTypeNames(model: ISdkModel): string[] {
  const listMethods = (path: string, methods: readonly IMethodModel[]): string[] =>
    methods.map(({ name, paramsTypeName }) => `${path}${name}: ${paramsTypeName ?? ''}`);
  const listResources = (prefix: string, resources: readonly IResourceModel[]): string[] =>
    resources.flatMap((resource) => [
      ...listMethods(`${prefix}${resource.name}.`, resource.methods),
      ...listResources(`${prefix}${resource.name}.`, resource.subresources),
    ]);
  return [...listMethods('', model.client.methods), ...listResources('', model.resources)];
}

/** The `Name/Collision` findings' messages, in the order they were raised. */
function listCollisions(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics.filter(({ code }) => code === 'Name/Collision').map(({ message }) => message);
}

/**
 * Anthropic's shape (AN `messages/messages.ts:2662` and `beta/messages/messages.ts:3531`): `messages`
 * and `beta.messages` are uncle and nephew, and their `batches` first cousins once removed.
 */
const anthropicShape = [
  '  messages:',
  '    methods:',
  '      create: post /messages',
  '    subresources:',
  '      batches:',
  '        methods:',
  '          create: post /batches',
  '  beta:',
  '    subresources:',
  '      messages:',
  '        methods:',
  '          create: post /beta_messages',
  '        subresources:',
  '          batches:',
  '            methods:',
  '              create: post /beta_batches',
  '',
].join('\n');

/** The paths `anthropicShape` binds. */
const anthropicPaths = ['messages', 'batches', 'beta_messages', 'beta_batches'];

/**
 * Writes a spec of dual-mode `post /<path>` endpoints: each body takes `stream`, and each response
 * is JSON or an event stream.
 *
 * @param paths - the paths, without their leading slash.
 * @returns the spec.
 */
function specWithStreamingPosts(paths: readonly string[]): string {
  return specWithPosts(paths)
    .replaceAll(
      'properties: { name: { type: string } }',
      'properties: { name: { type: string }, stream: { type: boolean } }',
    )
    .replaceAll(
      '              schema: { type: object, properties: { id: { type: string } } }',
      [
        '              schema: { type: object, properties: { id: { type: string } } }',
        '            text/event-stream:',
        '              schema: { type: object, properties: { delta: { type: string } } }',
      ].join('\n'),
    );
}

/**
 * Writes a dual-mode method's config entry.
 *
 * @param path - its endpoint's path, without the leading slash.
 * @returns the flow mapping.
 */
function dualModeMethod(path: string): string {
  return `{ endpoint: post /${path}, streaming: { param_discriminator: stream } }`;
}

describe('MethodTypeNamingService: the resource family scope (F7, M5c)', () => {
  it('an uncle and his nephew, and first cousins once removed, keep one name each (messages and beta.messages, messages.batches and beta.messages.batches)', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(anthropicPaths),
      configWith(anthropicShape),
    );

    expect(listParamsTypeNames(model)).toEqual([
      'messages.create: MessageCreateParams',
      'messages.batches.create: BatchCreateParams',
      'beta.messages.create: MessageCreateParams',
      'beta.messages.batches.create: BatchCreateParams',
    ]);
    expect(listCollisions(diagnostics)).toEqual([]);
  });

  it('first cousins, and a grandparent and his grandchild, are not numbered', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['cards', 'x_cards', 'a_batches', 'b_batches']),
      configWith(
        [
          '  cards:',
          '    methods:',
          '      create: post /cards',
          '    subresources:',
          '      x:',
          '        subresources:',
          '          card:',
          '            methods:',
          '              create: post /x_cards',
          '  a:',
          '    subresources:',
          '      batches:',
          '        methods:',
          '          create: post /a_batches',
          '  b:',
          '    subresources:',
          '      batches:',
          '        methods:',
          '          create: post /b_batches',
          '',
        ].join('\n'),
      ),
    );

    expect(listParamsTypeNames(model)).toEqual([
      'cards.create: CardCreateParams',
      'cards.x.card.create: CardCreateParams',
      'a.batches.create: BatchCreateParams',
      'b.batches.create: BatchCreateParams',
    ]);
    expect(listCollisions(diagnostics)).toEqual([]);
  });

  it('two sibling sub-resources of one parent are numbered, the later one …2', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts', 'account']),
      configWith(
        [
          '  cards:',
          '    subresources:',
          '      accounts:',
          '        methods:',
          '          create: post /accounts',
          '      account:',
          '        methods:',
          '          create: post /account',
          '',
        ].join('\n'),
      ),
    );

    expect(listParamsTypeNames(model)).toEqual([
      'cards.accounts.create: AccountCreateParams',
      'cards.account.create: AccountCreateParams2',
    ]);
    expect(listCollisions(diagnostics)).toHaveLength(2);
  });

  it('a parent and its direct child are numbered, the later one …2', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['cards', 'card']),
      configWith(
        [
          '  cards:',
          '    methods:',
          '      create: post /cards',
          '    subresources:',
          '      card:',
          '        methods:',
          '          create: post /card',
          '',
        ].join('\n'),
      ),
    );

    expect(listParamsTypeNames(model)).toEqual([
      'cards.create: CardCreateParams',
      'cards.card.create: CardCreateParams2',
    ]);
    expect(model.resources[0]?.subresources[0]?.methods[0]?.responseTypeName).toBe(
      'CardCreateResponse2',
    );
    expect(listCollisions(diagnostics)).toHaveLength(2);
  });

  it("a client method is in the root family only: numbered against a top-level resource's method, not against a nephew's", async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts', 'account', 'x_accounts']),
      configWith(
        [
          '  $client:',
          '    methods:',
          '      account_create: post /account',
          '  accounts:',
          '    methods:',
          '      create: post /accounts',
          '  x:',
          '    subresources:',
          '      accounts:',
          '        methods:',
          '          create: post /x_accounts',
          '',
        ].join('\n'),
      ),
    );

    expect(listParamsTypeNames(model)).toEqual([
      'account_create: AccountCreateParams2',
      'accounts.create: AccountCreateParams',
      'x.accounts.create: AccountCreateParams',
    ]);
    expect(listCollisions(diagnostics)).toHaveLength(2);
  });

  it('an x-stainless-method method is in the families of the resource it maps to', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithPosts(['messages', 'beta_messages', 'beta_count']).replace(
        '  /beta_messages:\n    post:\n',
        '  /beta_messages:\n    post:\n      x-stainless-method: beta.messages.create\n',
      ),
      configWith(
        [
          '  messages:',
          '    methods:',
          '      create: post /messages',
          '  beta:',
          '    subresources:',
          '      messages:',
          '        methods:',
          '          count: post /beta_count',
          '',
        ].join('\n'),
      ),
    );

    expect(listParamsTypeNames(model)).toEqual([
      'messages.create: MessageCreateParams',
      'beta.messages.count: MessageCountParams',
      'beta.messages.create: MessageCreateParams',
    ]);
    expect(listCollisions(diagnostics)).toEqual([]);
  });

  it('the split params names are scoped too: dual-mode nephews share all four, dual-mode siblings move all four to …2', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specWithStreamingPosts(['messages', 'message', 'beta_messages']),
      configWith(
        [
          '  messages:',
          '    methods:',
          `      create: ${dualModeMethod('messages')}`,
          '  message:',
          '    methods:',
          `      create: ${dualModeMethod('message')}`,
          '  beta:',
          '    subresources:',
          '      messages:',
          '        methods:',
          `          create: ${dualModeMethod('beta_messages')}`,
          '',
        ].join('\n'),
      ),
    );
    const baseOf = (resource: IResourceModel | undefined): string | null | undefined =>
      resource?.methods[0]?.streaming?.paramsBaseName;

    expect([
      baseOf(model.resources[0]),
      baseOf(model.resources[1]),
      baseOf(model.resources[2]?.subresources[0]),
    ]).toEqual(['MessageCreateParams', 'MessageCreateParams2', 'MessageCreateParams']);
    expect(listCollisions(diagnostics)).toEqual([
      'The params type of message.create would be named MessageCreateParams, which another inferred type already is, so it is named MessageCreateParams2.',
      'The response type of message.create would be named MessageCreateResponse, which another inferred type already is, so it is named MessageCreateResponse2.',
      'The event type of message.create would be named MessageCreateStreamEvent, which another inferred type already is, so it is named MessageCreateStreamEvent2.',
    ]);
  });

  it('a declared model under an unrelated resource still clashes with an inferred name: Model/GeneratedNameClash', async () => {
    const { diagnostics } = await buildInlineSdkModel(
      specWithPosts(['accounts']),
      configWith(
        [
          '  other:',
          '    models: { account_create_params: AccountCreateParams }',
          '  x:',
          '    subresources:',
          '      accounts:',
          '        methods:',
          '          create: post /accounts',
          '',
        ].join('\n'),
      ),
    );

    expect(
      diagnostics
        .filter(({ code }) => code === 'Model/GeneratedNameClash')
        .map(({ severity, message }) => [severity, message]),
    ).toEqual([
      [
        'error',
        'The params type of x.accounts.create is named AccountCreateParams, which a declared model already is.',
      ],
    ]);
  });

  it('under normalizer v2 a shared type and an inferred name are numbered against each other from any family', async () => {
    const spec = specWithPosts(['things', 'widgets'])
      .replace(
        'properties: { name: { type: string } }',
        "properties: { widget: { $ref: '#/components/schemas/WidgetCreateParams' } }",
      )
      .replace(
        '    AccountCreateParams:',
        '    WidgetCreateParams: { type: object, properties: { size: { type: integer } } }\n    AccountCreateParams:',
      );
    const otherThings = [
      '  other:',
      '    subresources:',
      '      things:',
      '        methods:',
      '          create: post /things',
    ];
    const widgets = ['  widgets:', '    methods:', '      create: post /widgets'];
    const buildInOrder = async (resourceLines: readonly string[]): Promise<string[]> => {
      const { model } = await buildInlineSdkModel(
        spec,
        `edition: 2026-05-06\n${configWith(`${resourceLines.join('\n')}\n`)}`,
      );
      const sharedNames = model.models
        .filter(({ resourcePath }) => resourcePath[0] === '$shared')
        .map(({ name }) => `$shared: ${name}`);
      return [...listParamsTypeNames(model), ...sharedNames];
    };

    expect(await buildInOrder([...otherThings, ...widgets])).toEqual([
      'other.things.create: ThingCreateParams',
      'widgets.create: WidgetCreateParams2',
      '$shared: WidgetCreateParams',
    ]);
    expect(await buildInOrder([...widgets, ...otherThings])).toEqual([
      'widgets.create: WidgetCreateParams',
      'other.things.create: ThingCreateParams',
      '$shared: WidgetCreateParams2',
    ]);
  });

  it('two builds of one config are equal, and reordering the uncle and nephew changes no name', async () => {
    const [messagesBlock = '', betaBlock = ''] = anthropicShape.split(/(?=^ {2}beta:$)/m);
    const reordered = `${betaBlock}\n${messagesBlock}`;
    const spec = specWithPosts(anthropicPaths);
    const first = await buildInlineSdkModel(spec, configWith(anthropicShape));
    const second = await buildInlineSdkModel(spec, configWith(anthropicShape));
    const swapped = await buildInlineSdkModel(spec, configWith(reordered));

    expect(JSON.stringify(second.model)).toBe(JSON.stringify(first.model));
    expect(swapped.model.resources.map(({ name }) => name)).toEqual(['beta', 'messages']);
    expect(listParamsTypeNames(swapped.model).toSorted()).toEqual(
      listParamsTypeNames(first.model).toSorted(),
    );
  });
});
