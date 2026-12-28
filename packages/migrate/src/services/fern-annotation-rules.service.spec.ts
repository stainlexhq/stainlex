import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type IJsonObject, isJsonObject, isJsonValue } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IPointerPositionIndex } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { fernAnnotationSources } from '../constants/fern-annotation-rules.constant.js';
import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import {
  annotationEngine,
  createCollector,
  fernAnnotationRulesService,
} from './fern-import.spec-support.js';

/**
 * Every rule runs over a spec hand-written from Fern's documentation, each extension citing its
 * page (no pinned file carries `x-fern-*`: U-M19-3).
 */
const specPath = fileURLToPath(
  new URL('../../../../test/fixtures/import/fern/annotations/fern/openapi.yml', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const parsed = yamlSourceService.parse(
  specPath,
  new TextEncoder().encode(readFileSync(specPath, 'utf8')),
);
const document: IJsonObject =
  isJsonValue(parsed.data) && isJsonObject(parsed.data) ? parsed.data : {};
const noPositions: IPointerPositionIndex = { positionOf: () => null, configOriginOf: () => null };

const collector = createCollector();
const fragments: readonly IConfigFragment[] = annotationEngine.convert(
  { document, positions: noPositions, rules: fernAnnotationRulesService.rules },
  collector,
);

/** The value the annotations set at a key path. */
function valueAt(...keyPath: string[]): unknown {
  return fragments.find((fragment) => fragment.keyPath.join('.') === keyPath.join('.'))?.value;
}

/** The findings of one code whose message names the text. */
function findings(code: string, text: string): number {
  return collector.list().filter((d) => d.code === code && d.message.includes(text)).length;
}

describe('FernAnnotationRulesService', () => {
  it('gives every rule the config keys it may write', () => {
    expect(fernAnnotationRulesService.rules).toHaveLength(fernAnnotationSources.length);
    const ignoreRule = fernAnnotationRulesService.rules.find(
      ({ extensionName, placement }) =>
        extensionName === 'x-fern-ignore' && placement === AnnotationPlacement.operation,
    );
    expect(ignoreRule?.configKeys).toEqual(['unspecified_endpoints']);
  });

  it('x-fern-sdk-group-name and -method-name build the resource tree, a list nesting groups', () => {
    expect(valueAt('resources', 'plants', 'methods', 'list')).toMatchObject({
      endpoint: 'get /plants',
    });
    expect(
      valueAt('resources', 'plants', 'subresources', 'events', 'methods', 'stream'),
    ).toMatchObject({
      endpoint: 'post /events',
    });
    expect(valueAt('resources', 'overridden')).toBeUndefined();
  });

  it('x-fern-pagination becomes a cursor scheme, and the method points at it', () => {
    expect(valueAt('pagination')).toEqual([
      {
        name: 'fern_cursor_cursor_results_next',
        type: 'cursor',
        request: {
          cursor: {
            type: 'string',
            'x-stainless-pagination-property': { purpose: 'next_cursor_param' },
          },
        },
        response: {
          results: { type: 'array', 'x-stainless-pagination-property': { purpose: 'items' } },
          next: {
            type: 'string',
            'x-stainless-pagination-property': { purpose: 'next_cursor_field' },
          },
        },
      },
    ]);
    expect(valueAt('resources', 'plants', 'methods', 'list')).toMatchObject({
      paginated: 'fern_cursor_cursor_results_next',
    });
  });

  it('x-fern-streaming becomes SSE streaming switched by the request parameter; the rest is reported', () => {
    expect(
      valueAt('resources', 'plants', 'subresources', 'events', 'methods', 'stream'),
    ).toMatchObject({
      streaming: { type: 'sse', param_discriminator: 'stream' },
    });
    expect(findings('Import/PartialMapping', '`terminator`')).toBe(1);
  });

  it('x-fern-ignore on operations leaves every endpoint unspecified, in one list', () => {
    expect(valueAt('unspecified_endpoints')).toEqual(['get /internal', 'get /internal-health']);
  });

  it('x-fern-global-headers becomes a client option sent in the header', () => {
    expect(valueAt('client_settings', 'opts', 'version')).toEqual({
      type: 'string',
      send_in_header: 'X-API-Version',
      nullable: true,
      default: '2024-02-08',
    });
  });

  it('x-fern-idempotency-headers keeps the first header and reports the rest', () => {
    expect(valueAt('client_settings', 'idempotency')).toEqual({ header: 'Idempotency-Key' });
    expect(findings('Import/PartialMapping', 'Idempotency-Expiration')).toBe(1);
  });

  it('x-fern-retries disabled sets the method retries to 0', () => {
    expect(valueAt('resources', 'plants', 'methods', 'create')).toMatchObject({
      default_request_options: { max_retries: 0 },
    });
  });

  it('x-fern-sdk-variables becomes a client option that fills the path parameter', () => {
    expect(valueAt('client_settings', 'opts', 'warehouse_id')).toEqual({
      type: 'string',
      description: 'Identifier of the warehouse',
      read_env: 'STORE_WAREHOUSE_ID',
      send_as_path_param: 'warehouseId',
    });
  });

  it('x-fern-availability deprecated carries its message; a beta badge is a Note', () => {
    expect(valueAt('resources', 'plants', 'methods', 'create')).toMatchObject({
      deprecated: 'Use PUT /plants instead.',
    });
    expect(findings('Import/NotImported', 'availability `beta`')).toBe(1);
  });

  it('x-fern-examples feeds the first example into the README default and reports the second', () => {
    expect(valueAt('readme', 'example_requests', 'default')).toEqual({
      type: 'request',
      endpoint: 'post /plants',
      params: { name: 'Fern' },
    });
    expect(findings('Import/PartialMapping', '1 further example')).toBe(1);
  });

  it('x-fern-mcp-name and -description join into methods.*.mcp', () => {
    expect(valueAt('resources', 'plants', 'methods', 'create')).toMatchObject({
      mcp: { tool_name: 'add_plant', description: 'Adds a plant to the store.' },
    });
  });

  it('reports each extension that has no key, one finding per occurrence', () => {
    for (const [code, text] of [
      ['Import/NoEquivalent', 'x-fern-ignore` on a schema'],
      ['Import/NoEquivalent', 'x-fern-ignore` on a parameter'],
      ['Import/NoEquivalent', 'x-fern-type-name'],
      ['Import/NoEquivalent', 'x-fern-parameter-name'],
      ['Import/NoEquivalent', 'x-fern-webhook'],
      ['Import/NotImported', 'x-fern-deprecation'],
      ['Import/NotImported', 'x-fern-explorer'],
    ] as const) {
      expect(findings(code, text), text).toBe(1);
    }
  });

  it('reports a value it cannot carry instead of dropping it', () => {
    expect(findings('Import/PartialMapping', '`x-fern-retries` without `disabled: true`')).toBe(1);
    expect(findings('Import/PartialMapping', 'not one Fern documents')).toBe(1);
    expect(findings('Import/PartialMapping', '`x-fern-ignore` is not `true` or `false`')).toBe(1);
  });

  it('a Cannot-map extension is a finding, never a key', () => {
    const audience = collector
      .list()
      .find((d) => d.code === 'Import/NoEquivalent' && d.message.includes('x-fern-audiences'));
    expect(audience?.severity).toBe(DiagnosticSeverity.warning);
    expect(JSON.stringify(fragments)).not.toContain('audience');
  });
});
