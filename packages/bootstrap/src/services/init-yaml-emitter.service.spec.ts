import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { type IJsonObject, isJsonObject, isJsonValue } from '@stainlex/config';
import type {
  IOpenApiDocument,
  IOpenApiOperation,
  IOpenApiPathItem,
  IOpenApiSchema,
} from '@stainlex/openapi';
import { YamlSourceService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createTestBootstrapModule, noPositions } from './bootstrap.spec-support.js';
import type { IAssistProvider } from '../ports/assist-provider.port.js';

const {
  resourceGuessService,
  methodGuessService,
  modelGuessService,
  paginationGuessService,
  authGuessService,
  initYamlEmitterService,
} = createTestBootstrapModule();

/** A list operation answering 200 with a JSON object of the given properties. */
function listOperation(properties: IOpenApiOperation['parameters'] = []): IOpenApiOperation {
  return {
    parameters: properties,
    responses: {
      '200': {
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                data: {
                  type: 'array',
                  items: { type: 'object', properties: { id: { type: 'string' } } },
                },
                has_more: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  };
}

/** A `GET` that answers 200 with the `Shared` component, used twice so it is declared in `$shared`. */
function sharedResponse(): IOpenApiOperation {
  return {
    responses: {
      '200': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Shared' } } },
      },
    },
  };
}

/** Emits the config `init` proposes for the paths, with the assist providers given. */
function emitFor(
  paths: Record<string, IOpenApiPathItem>,
  assistProviders: IAssistProvider[] = [],
  targets: readonly string[] = ['typescript'],
): string {
  const document: IOpenApiDocument = { openapi: '3.1.0', info: { title: 'Acme Inc' }, paths };
  const resourceGuess = resourceGuessService.guess(document);
  const methods = methodGuessService.nameMethods(
    resourceGuess,
    new DiagnosticCollector(diagnosticCatalogue),
  );
  return initYamlEmitterService.emit({
    organizationName: 'Acme Inc',
    methods,
    models: modelGuessService.guessModels(document, methods),
    pagination: paginationGuessService.guessPagination(document, methods),
    auth: authGuessService.guess(document, {
      org: 'Acme Inc',
      collector: new DiagnosticCollector(diagnosticCatalogue),
      positions: noPositions,
      targets,
      isClientOptionNameFree: () => true,
    }),
    unspecifiedOperations: resourceGuess.unspecifiedOperations,
    assistProviders,
  });
}

/** The parsed config data. */
function parse(text: string): IJsonObject {
  const { data } = new YamlSourceService().parse('init.yml', new TextEncoder().encode(text));
  return isJsonValue(data) && isJsonObject(data) ? data : {};
}

describe('InitYamlEmitterService', () => {
  it('writes the stainlex modeline first', () => {
    const text = emitFor({ '/cards': { get: listOperation() } });

    expect(text.split('\n')[0]).toBe(
      '# yaml-language-server: $schema=https://stainlex.dev/schema/stainlex.json',
    );
  });

  it('writes paginated: true on every list that fits no scheme, top-level lists included', () => {
    const text = emitFor({
      '/': { get: listOperation() },
      '/accounts': { get: listOperation() },
    });

    expect(text).toContain('# init: pagination-unmatched-list\n');
    expect(text).toMatch(
      /\$client:\n {4}# init: method-names-from-rest-shape\n {4}methods:\n {6}# init: pagination-unmatched-list\n {6}list:\n {8}endpoint: get \/\n {8}paginated: true\n/,
    );
    expect(text).toMatch(
      /accounts:\n[\s\S]*list:\n {8}endpoint: get \/accounts\n {8}paginated: true\n/,
    );
  });

  it('writes the shorthand for a list a scheme fits, with the item field under the items array', () => {
    const text = emitFor({
      '/cards': {
        get: listOperation([{ name: 'starting_after', in: 'query', schema: { type: 'string' } }]),
      },
    });

    expect(text).toContain('list: get /cards\n');
    expect(text).not.toContain('paginated');
    expect(text).toContain('# init: pagination-matched-lists\npagination:\n');
    expect(parse(text).pagination).toEqual([
      {
        name: 'cursor_id_page',
        type: 'cursor_id',
        request: {
          starting_after: {
            type: 'string',
            'x-stainless-pagination-property': { purpose: 'next_cursor_id_param' },
          },
        },
        response: {
          data: {
            type: 'array',
            'x-stainless-pagination-property': { purpose: 'items' },
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                  'x-stainless-pagination-property': { purpose: 'cursor_item_id' },
                },
              },
            },
          },
          has_more: {
            type: 'boolean',
            'x-stainless-pagination-property': { purpose: 'has_next_page' },
          },
        },
      },
    ]);
  });

  it('puts a rule comment above each guessed block and the required keys in the config', () => {
    const text = emitFor({ '/cards': { get: listOperation() } });

    expect(text.split('\n').slice(1, 7)).toEqual([
      '# init: organization-name',
      'organization:',
      '  name: Acme Inc',
      '# init: edition-newest-verified',
      expect.stringMatching(/^edition: \d{4}-\d{2}-\d{2}$/),
      '# init: targets-shipped-writers',
    ]);
    expect(text).toContain('    package_name: acme-inc\n');
    expect(text).toContain('# init: resource-from-path\n  cards:\n');
  });

  it('writes every target asked for, and the docs site, which has no edition, as an empty mapping', () => {
    const text = emitFor({ '/cards': { get: listOperation() } }, [], ['typescript', 'docs']);

    expect(parse(text).targets).toEqual({
      typescript: { package_name: 'acme-inc', edition: 'typescript.2025-10-10' },
      docs: {},
    });
  });

  it('asks no assist provider unless one is registered, and takes comment lines only from one', () => {
    const plain = emitFor({ '/cards': { get: listOperation() } });
    let calls = 0;
    const provider: IAssistProvider = {
      suggestComments: () => {
        calls += 1;
        return [{ segments: ['resources', 'cards'], text: 'consider payment_cards' }];
      },
    };

    const assisted = emitFor({ '/cards': { get: listOperation() } }, [provider]);

    expect(calls).toBe(1);
    expect(assisted).toContain('  # consider payment_cards\n  cards:\n');
    expect(assisted.replace('  # consider payment_cards\n', '')).toBe(plain);
  });

  it('lists an operation whose only response is default in unspecified_endpoints, with its reason', () => {
    const text = emitFor({
      '/cards': { get: listOperation() },
      '/cards/{id}': { delete: { responses: { default: { description: 'x' } } } },
    });

    expect(text).toContain(
      '# init: default-only-response\nunspecified_endpoints:\n  - delete /cards/{id}\n',
    );
    expect(text).not.toContain('unspecified_endpoints:\n  - get');
  });

  it('prints integer-like names and $shared in the documented order, not JavaScript key order', () => {
    const shared: IOpenApiSchema = { type: 'object', properties: { id: { type: 'string' } } };
    const document: IOpenApiDocument = {
      openapi: '3.1.0',
      info: { title: 'Acme' },
      components: { schemas: { Shared: shared } },
      paths: {
        '/2/{id}': { get: sharedResponse() },
        '/10/{id}': { get: sharedResponse() },
      },
    };
    const resourceGuess = resourceGuessService.guess(document);
    const methods = methodGuessService.nameMethods(
      resourceGuess,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    const text = initYamlEmitterService.emit({
      organizationName: 'Acme',
      methods,
      models: modelGuessService.guessModels(document, methods),
      pagination: paginationGuessService.guessPagination(document, methods),
      auth: authGuessService.guess(document, {
        org: 'Acme',
        collector: new DiagnosticCollector(diagnosticCatalogue),
        positions: noPositions,
        targets: [],
        isClientOptionNameFree: () => true,
      }),
      unspecifiedOperations: [],
      assistProviders: [],
    });

    const keys = text
      .slice(text.indexOf('resources:'))
      .split('\n')
      .filter((line) => /^ {2}\S/.test(line) && !line.trimStart().startsWith('#'))
      .map((line) => line.trim());
    expect(keys).toEqual(['$shared:', '"10":', '"2":']);
  });
});
