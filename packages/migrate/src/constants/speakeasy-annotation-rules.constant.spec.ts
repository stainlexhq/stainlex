import { createConfigModule, isJsonArray, type JsonValue } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { beforeAll, describe, expect, it } from 'vitest';

import type { ISpeakeasyAnnotationRun } from '../interfaces/i-speakeasy-annotation-run.js';
import { convertAnnotationFixture } from '../services/speakeasy-importer.spec-support.js';
import { speakeasyAnnotationRules } from './speakeasy-annotation-rules.constant.js';

const { keyOwnershipRegistryService } = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
);

/** The value the run sets at a key path, or `undefined`. */
function valueAt(run: ISpeakeasyAnnotationRun, ...keyPath: string[]): JsonValue | undefined {
  return run.fragments.find((fragment) => fragment.keyPath.join('.') === keyPath.join('.'))?.value;
}

/** The messages of the run's findings with a code. */
function messagesOf(run: ISpeakeasyAnnotationRun, code: string): readonly string[] {
  return run.findings.filter((finding) => finding.code === code).map(({ message }) => message);
}

describe('speakeasyAnnotationRules', () => {
  let operations: ISpeakeasyAnnotationRun;
  let document: ISpeakeasyAnnotationRun;

  beforeAll(async () => {
    operations = await convertAnnotationFixture('operations.yaml');
    document = await convertAnnotationFixture('document.yaml');
  });

  it('names only documented keys in every non-slot declaration', () => {
    const keys = speakeasyAnnotationRules
      .flatMap(({ configKeys }) => configKeys)
      .filter((key) => !key.startsWith('$'))
      .map((key) => key.replace(/[$][a-z_]+/g, '*'));

    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(
        keyOwnershipRegistryService.ownerOf(key) !== null ||
          keyOwnershipRegistryService.hasDocumentedDescendants(key),
      ).toBe(true);
    }
  });

  it('x-speakeasy-group and -name-override place the method, dotted groups nested', () => {
    expect(valueAt(operations, 'resources', 'events', 'methods', 'list')).toEqual(
      expect.objectContaining({ endpoint: 'get /events' }),
    );
    expect(
      valueAt(operations, 'resources', 'users', 'subresources', 'admins', 'methods', 'list'),
    ).toEqual(expect.objectContaining({ endpoint: 'get /users' }));
  });

  it('x-speakeasy-pagination offsetLimit with a page input is a page_number scheme; limit is reported', () => {
    const pagination = valueAt(operations, 'pagination');
    const [pageScheme] = isJsonArray(pagination) ? pagination : [];

    expect(pageScheme).toEqual({
      name: 'speakeasy_page_number_page_data_pages',
      type: 'page_number',
      request: {
        page: {
          type: 'integer',
          'x-stainless-pagination-property': { purpose: 'page_number_param' },
        },
      },
      response: {
        data: { type: 'array', 'x-stainless-pagination-property': { purpose: 'items' } },
        pages: {
          type: 'integer',
          'x-stainless-pagination-property': { purpose: 'total_page_count_field' },
        },
      },
    });
    expect(messagesOf(operations, 'Import/PartialMapping')).toContainEqual(
      expect.stringContaining('its `limit` input is not carried'),
    );
  });

  it('x-speakeasy-pagination cursor in the request body, and url, map to their schemes', () => {
    const schemes = valueAt(operations, 'pagination');
    const items = { type: 'array', 'x-stainless-pagination-property': { purpose: 'items' } };

    expect(schemes).toContainEqual({
      name: 'speakeasy_cursor_after_items_next',
      type: 'cursor',
      param_location: 'body',
      request: {
        after: {
          type: 'string',
          'x-stainless-pagination-property': { purpose: 'next_cursor_param' },
        },
      },
      response: {
        items,
        next: {
          type: 'string',
          'x-stainless-pagination-property': { purpose: 'next_cursor_field' },
        },
      },
    });
    expect(schemes).toContainEqual({
      name: 'speakeasy_cursor_url_links_next',
      type: 'cursor_url',
      request: {},
      response: {
        links: items,
        next: {
          type: 'string',
          'x-stainless-pagination-property': { purpose: 'cursor_url_field' },
        },
      },
    });
  });

  it('x-speakeasy-pagination with a path deeper than one property is reported, not guessed', () => {
    expect(valueAt(operations, 'resources', 'deep', 'methods', 'list')).toBe('get /deep');
    expect(messagesOf(operations, 'Import/PartialMapping')).toContainEqual(
      expect.stringContaining('/paths/~1deep/get'),
    );
  });

  it('x-speakeasy-deprecation-message, -usage-example and -mcp become method settings', () => {
    expect(
      valueAt(operations, 'resources', 'users', 'subresources', 'admins', 'methods', 'list'),
    ).toEqual({
      endpoint: 'get /users',
      paginated: 'speakeasy_page_number_page_data_pages',
      deprecated: 'Use /v2/users.',
      mcp: { tool_name: 'list_users', description: 'Lists the users.' },
    });
    expect(valueAt(operations, 'readme', 'example_requests')).toEqual({
      default: { type: 'request', endpoint: 'get /users' },
      headline: { type: 'request', endpoint: 'get /users' },
    });
  });

  it('x-speakeasy-mcp names what has no key: scopes and the hints', () => {
    expect(messagesOf(operations, 'Import/NoEquivalent')).toContainEqual(
      expect.stringContaining('scopes, readOnlyHint have no stainlex key'),
    );
  });

  it('x-speakeasy-mcp disabled turns the tool off', () => {
    expect(valueAt(operations, 'resources', 'tools', 'methods', 'run')).toEqual({
      endpoint: 'post /tools',
      mcp: false,
    });
  });

  it('x-speakeasy-ignore on two operations keeps both as unspecified endpoints', () => {
    expect(valueAt(operations, 'unspecified_endpoints')).toEqual(['get /internal', 'get /legacy']);
  });

  it('x-speakeasy-ignore on a schema or parameter, and enum descriptions, are reported', () => {
    const messages = messagesOf(operations, 'Import/NoEquivalent');

    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-ignore at /components/schemas/Hidden'),
    );
    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-ignore at /components/parameters/Trace'),
    );
    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-enum-descriptions at /components/schemas/Color'),
    );
  });

  it('x-speakeasy-usage-example on two operations keeps the first and reports the second', () => {
    expect(valueAt(operations, 'readme', 'example_requests')).toEqual(
      expect.objectContaining({ default: { type: 'request', endpoint: 'get /users' } }),
    );
    expect(messagesOf(operations, 'Import/PartialMapping')).toContainEqual(
      expect.stringContaining('/paths/~1events/get'),
    );
  });

  it('x-speakeasy-errors, -enums, -entity and a schema name override are reported, not carried', () => {
    const messages = messagesOf(operations, 'Import/NoEquivalent');

    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-errors at /paths/~1tools/post'),
    );
    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-enums at /components/schemas/Color'),
    );
    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-entity at /components/schemas/Color'),
    );
    expect(messages).toContainEqual(
      expect.stringContaining('x-speakeasy-name-override at /components/schemas/Color'),
    );
    expect(operations.findings.every(({ severity }) => severity !== DiagnosticSeverity.fatal)).toBe(
      true,
    );
  });

  it('x-speakeasy-retries on the document: milliseconds become seconds, the rest is reported', () => {
    expect(valueAt(document, 'client_settings', 'default_retries')).toEqual({
      initial_delay_seconds: 0.5,
      max_delay_seconds: 60,
    });
    expect(messagesOf(document, 'Import/NoEquivalent')).toContainEqual(
      expect.stringContaining('maxElapsedTime, exponent, statusCodes, retryConnectionErrors'),
    );
  });

  it('x-speakeasy-globals become client options, a $ref parameter inlined', () => {
    expect(valueAt(document, 'client_settings', 'opts', 'customer_id')).toEqual({
      type: 'integer',
      description: 'The customer.',
      send_as_query_param: 'customerId',
    });
    expect(valueAt(document, 'client_settings', 'opts', 'x_region')).toEqual({
      type: 'string',
      send_in_header: 'X-Region',
    });
  });

  it('x-speakeasy-server-id names an environment after the server', () => {
    expect(valueAt(document, 'environments', 'prod')).toBe('https://api.example.com');
    expect(valueAt(document, 'environments', 'sandbox')).toBe('https://sandbox.example.com');
  });

  it('x-speakeasy-extension-rewrite makes a foreign extension read as its Speakeasy twin', () => {
    expect(valueAt(document, 'resources', 'things', 'methods', 'list')).toBe('get /things');
  });
});
