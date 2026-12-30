import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  type IOpenApiComponents,
  type IOpenApiDocument,
  type IOpenApiOperation,
  type IOpenApiPathItem,
  type IOpenApiSchema,
} from '@stainlex/openapi';
import { describe, expect, it } from 'vitest';

import { createTestBootstrapModule } from './bootstrap.spec-support.js';
import { ModelSelectionSource } from '../enums/model-selection-source.enum.js';
import type { IModelGuess } from '../interfaces/i-model-guess.js';
import type { IModelResource } from '../interfaces/i-model-resource.js';

const { resourceGuessService, methodGuessService, modelGuessService } = createTestBootstrapModule();

/** A GET operation whose 200 JSON body is the schema. */
function jsonResponse(schema: IOpenApiSchema): IOpenApiOperation {
  return { responses: { '200': { content: { 'application/json': { schema } } } } };
}

/** A `$ref` schema to a component. */
function ref(name: string): IOpenApiSchema {
  return { $ref: `#/components/schemas/${name}` };
}

/** Builds a document whose `paths` keys are in the order given. */
function documentOf(
  paths: Array<[string, IOpenApiPathItem]>,
  schemas: Record<string, IOpenApiSchema>,
  otherComponents: IOpenApiComponents = {},
): IOpenApiDocument {
  return {
    openapi: '3.1.0',
    info: { title: 'Test' },
    paths: Object.fromEntries(paths),
    components: { ...otherComponents, schemas },
  };
}

/** Guesses resources, names methods, then chooses models. */
function guessModelsOf(
  document: IOpenApiDocument,
  isModelNameFree?: (className: string) => boolean,
): IModelGuess {
  const methods = methodGuessService.nameMethods(
    resourceGuessService.guess(document),
    new DiagnosticCollector(diagnosticCatalogue),
  );
  return modelGuessService.guessModels(document, methods, isModelNameFree);
}

/** Lists `resource.path:model` for every model, depth first. */
function describeModels(resource: IModelResource, parent = ''): string[] {
  const path = parent === '' ? resource.name : `${parent}.${resource.name}`;
  return [
    ...resource.models.map(({ name }) => `${path}:${name}`),
    ...resource.subresources.flatMap((child) => describeModels(child, path)),
  ];
}

describe('ModelGuessService', () => {
  it('adds _model to a name an enabled target takes, and leaves every other name', () => {
    const document = documentOf(
      [
        ['/accounts/{id}', { get: jsonResponse(ref('Account')) }],
        ['/errors/{id}', { get: jsonResponse(ref('Error')) }],
      ],
      { Account: { type: 'object' }, Error: { type: 'object' } },
    );
    const describeAll = (guess: IModelGuess): string[] =>
      guess.resources.flatMap((resource) => describeModels(resource));

    expect(describeAll(guessModelsOf(document))).toEqual(['accounts:account', 'errors:error']);
    expect(describeAll(guessModelsOf(document, (className) => className !== 'Error'))).toEqual([
      'accounts:account',
      'errors:error_model',
    ]);
  });

  it('numbers the added _model when another component or target has that name too', () => {
    const document = documentOf(
      [
        ['/errors/{id}', { get: jsonResponse(ref('Error')) }],
        ['/reports/{id}', { get: jsonResponse(ref('ErrorModel')) }],
      ],
      { Error: { type: 'object' }, ErrorModel: { type: 'object' } },
    );
    const describeFor = (...takenNames: string[]): string[] =>
      guessModelsOf(document, (className) => !takenNames.includes(className)).resources.flatMap(
        (resource) => describeModels(resource),
      );

    expect(describeFor('Error')).toEqual(['errors:error_model_2', 'reports:error_model']);
    expect(describeFor('Error', 'ErrorModel2')).toEqual([
      'errors:error_model_3',
      'reports:error_model',
    ]);
  });

  it('declares accounts.models.account from the retrieve response', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/accounts', { get: jsonResponse({ type: 'array', items: ref('Account') }), post: {} }],
          ['/accounts/{id}', { get: jsonResponse(ref('Account')) }],
        ],
        { Account: { type: 'object' } },
      ),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'accounts:account',
    ]);
    expect(guess.resources[0]?.models[0]).toEqual({
      name: 'account',
      componentName: 'Account',
      reference: '#/components/schemas/Account',
      source: ModelSelectionSource.retrieveResponse,
    });
    expect(guess.shared).toEqual([]);
  });

  it('reads the create response when retrieve names no component, and ignores inline schemas', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/accounts', { post: jsonResponse(ref('Account')) }],
          ['/accounts/{id}', { get: jsonResponse({ type: 'object' }) }],
          ['/tags', { post: jsonResponse({ type: 'object' }) }],
        ],
        { Account: { type: 'object' } },
      ),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'accounts:account',
    ]);
    expect(guess.resources[0]?.models[0]?.source).toBe(ModelSelectionSource.createResponse);
  });

  it('declares a component referenced at exactly 3 pointers and not at 2', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          [
            '/items',
            {
              get: jsonResponse({ properties: { value: ref('Money') } }),
              post: {
                requestBody: { content: { 'application/json': { schema: ref('Money') } } },
                ...jsonResponse({ properties: { tag: ref('Tag') } }),
              },
            },
          ],
          [
            '/items/{id}',
            { get: jsonResponse({ properties: { value: ref('Money'), tag: ref('Tag') } }) },
          ],
        ],
        { Money: { type: 'object' }, Tag: { type: 'object' } },
      ),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'items:money',
    ]);
    expect(guess.resources[0]?.models[0]?.source).toBe(ModelSelectionSource.repeatedReference);
  });

  it('moves a two-resource component to $shared', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/accounts/{id}', { get: jsonResponse(ref('Account')) }],
          ['/payments', { post: jsonResponse(ref('Account')) }],
        ],
        { Account: { type: 'object' } },
      ),
    );

    expect(guess.shared.map(({ name }) => name)).toEqual(['account']);
    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([]);
  });

  it('moves a nested resource model named like its resource class to $shared', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/store/order/{id}', { get: jsonResponse(ref('Order')) }],
          ['/store/inventory', { get: jsonResponse(ref('Inventory')) }],
          ['/pet/{id}', { get: jsonResponse(ref('Pet')) }],
        ],
        { Order: { type: 'object' }, Inventory: { type: 'object' }, Pet: { type: 'object' } },
      ),
    );

    expect(guess.shared.map(({ name }) => name)).toEqual(['order']);
  });

  it('shares a model of a resource that a shared model uses', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/items/{id}', { get: jsonResponse(ref('Item')) }],
          ['/orders/{id}', { get: jsonResponse(ref('Order')) }],
          ['/drafts/{id}', { get: jsonResponse(ref('Order')) }],
        ],
        { Item: { type: 'object' }, Order: { properties: { item: ref('Item') } } },
      ),
    );

    expect(guess.shared.map(({ name }) => name)).toEqual(['item', 'order']);
    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([]);
  });

  it('shares the models a shared model uses through others, declared or not', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/makers/{id}', { get: jsonResponse(ref('Maker')) }],
          ['/items/{id}', { get: jsonResponse(ref('Item')) }],
          ['/orders/{id}', { get: jsonResponse(ref('Order')) }],
          ['/drafts/{id}', { get: jsonResponse(ref('Order')) }],
          ['/users/{id}', { get: jsonResponse(ref('User')) }],
        ],
        {
          Item: { properties: { origin: ref('Origin') } },
          Maker: { type: 'object' },
          Order: { properties: { items: { type: 'array', items: ref('Item') } } },
          Origin: { properties: { maker: ref('Maker') } },
          User: { properties: { order: ref('Order') } },
        },
      ),
    );

    expect(guess.shared.map(({ name }) => name)).toEqual(['item', 'maker', 'order']);
    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual(['users:user']);
  });

  it('shares every model of a cycle that a shared model is in', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/items/{id}', { get: jsonResponse(ref('Item')) }],
          ['/orders/{id}', { get: jsonResponse(ref('Order')) }],
          ['/drafts/{id}', { get: jsonResponse(ref('Order')) }],
        ],
        {
          Item: { properties: { order: ref('Order') } },
          Order: { properties: { item: ref('Item') } },
        },
      ),
    );

    expect(guess.shared.map(({ name }) => name)).toEqual(['item', 'order']);
    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([]);
  });

  it('leaves undeclared a shared model named like a top-level resource class', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/pet/{id}', { get: jsonResponse(ref('Pet')) }],
          ['/store/{id}', { get: jsonResponse(ref('Pet')) }],
        ],
        { Pet: { type: 'object' } },
      ),
    );

    expect(guess.shared).toEqual([]);
    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([]);
  });

  it('does not count a self reference or a dangling reference', () => {
    const guess = guessModelsOf(
      documentOf([['/nodes', { get: jsonResponse({ properties: { x: ref('Missing') } }) }]], {
        Node: { properties: { a: ref('Node'), b: ref('Node'), c: ref('Node') } },
      }),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([]);
    expect(guess.shared).toEqual([]);
  });

  it('declares a repeated component no resource uses in $shared', () => {
    const guess = guessModelsOf(
      documentOf([], {
        Hidden: { type: 'object' },
        Holder: { properties: { a: ref('Hidden'), b: ref('Hidden'), c: ref('Hidden') } },
      }),
    );

    expect(guess.shared).toEqual([
      {
        name: 'hidden',
        componentName: 'Hidden',
        reference: '#/components/schemas/Hidden',
        source: ModelSelectionSource.repeatedReference,
      },
    ]);
  });

  it('counts references in path-level parameters and in components.parameters, requestBodies and responses', () => {
    const parameter = { name: 'q', in: 'query', schema: ref('Money') };
    const content = { 'application/json': { schema: ref('Money') } };
    const viaPathParameters = guessModelsOf(
      documentOf(
        [
          ['/a', { parameters: [parameter] }],
          ['/b', { parameters: [parameter] }],
          ['/c', { parameters: [parameter] }],
        ],
        { Money: { type: 'object' } },
      ),
    );
    const viaComponents = guessModelsOf(
      documentOf(
        [],
        { Money: { type: 'object' } },
        {
          parameters: { P: parameter },
          requestBodies: { B: { content } },
          responses: { R: { content } },
        },
      ),
    );

    expect(viaPathParameters.shared.map(({ name }) => name)).toEqual(['money']);
    expect(viaComponents.shared.map(({ name }) => name)).toEqual(['money']);
  });

  it('follows a components.responses reference one level to the item schema', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          [
            '/accounts/{id}',
            { get: { responses: { '200': { $ref: '#/components/responses/AccountOk' } } } },
          ],
        ],
        { Account: { type: 'object' } },
        {
          responses: { AccountOk: { content: { 'application/json': { schema: ref('Account') } } } },
        },
      ),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'accounts:account',
    ]);
  });

  it('puts a component a parent and its nested resource both use under the parent', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          ['/accounts/{id}', { get: jsonResponse(ref('Account')) }],
          ['/accounts/{id}/close', { post: jsonResponse(ref('Account')) }],
        ],
        { Account: { type: 'object' } },
      ),
    );

    expect(guess.shared).toEqual([]);
    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'accounts:account',
    ]);
  });

  it('reads the first three-digit 2xx response and ignores 2XX and default', () => {
    const guess = guessModelsOf(
      documentOf(
        [
          [
            '/accounts/{id}',
            {
              get: {
                responses: {
                  default: { content: { 'application/json': { schema: ref('Failure') } } },
                  '2XX': { content: { 'application/json': { schema: ref('Range') } } },
                  '200': { content: { 'application/json': { schema: { type: 'object' } } } },
                  '201': { content: { 'application/json': { schema: ref('Account') } } },
                },
              },
            },
          ],
        ],
        { Account: {}, Failure: {}, Range: {} },
      ),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'accounts:account',
    ]);
  });

  it('prefers application/json, else the first media type in code-point order', () => {
    const content = (types: Record<string, string>): IOpenApiOperation => ({
      responses: {
        '200': {
          content: Object.fromEntries(
            Object.entries(types).map(([type, name]) => [type, { schema: ref(name) }]),
          ),
        },
      },
    });
    const guess = guessModelsOf(
      documentOf(
        [
          ['/a/{id}', { get: content({ 'text/xml': 'Xml', 'application/json': 'Json' }) }],
          ['/b/{id}', { get: content({ 'text/xml': 'Xml', 'application/xml': 'AppXml' }) }],
        ],
        { Xml: {}, Json: {}, AppXml: {} },
      ),
    );

    expect(guess.resources.flatMap((resource) => describeModels(resource))).toEqual([
      'a:json',
      'b:app_xml',
    ]);
  });

  it('keeps the first component when two snake to the same model name in one scope', () => {
    const guess = guessModelsOf(
      documentOf([], {
        FooBar: { type: 'object' },
        foo_bar: { type: 'object' },
        Holder: {
          properties: {
            a: ref('FooBar'),
            b: ref('FooBar'),
            c: ref('FooBar'),
            d: ref('foo_bar'),
            e: ref('foo_bar'),
            f: ref('foo_bar'),
          },
        },
      }),
    );

    expect(guess.shared.map(({ componentName }) => componentName)).toEqual(['FooBar']);
  });

  it('gives the same models for shuffled paths and components', () => {
    const entries: Array<[string, IOpenApiPathItem]> = [
      ['/b/{id}', { get: jsonResponse(ref('B')) }],
      ['/a/{id}', { get: jsonResponse(ref('Item')) }],
      ['/c/{id}', { get: jsonResponse(ref('Item')) }],
    ];
    const first = guessModelsOf(documentOf(entries, { Item: {}, B: {} }));
    const second = guessModelsOf(documentOf([...entries].reverse(), { B: {}, Item: {} }));

    expect(second).toEqual(first);
    expect(first.shared.map(({ name }) => name)).toEqual(['item']);
    expect(first.resources.flatMap((resource) => describeModels(resource))).toEqual(['b:b']);
  });
});
