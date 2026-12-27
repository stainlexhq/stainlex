import type { IJsonObject } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { SpecNodeKind } from '../enums/spec-node-kind.enum.js';
import type { IExtensionWalk } from '../interfaces/i-extension-walk.js';
import { ComponentUseService } from './component-use.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const componentUseService = new ComponentUseService(openapiModule.specPointerService);

/** The pointer segments of an operation's first and second parameters. */
const firstParameter = ['paths', '/pets', 'get', 'parameters', '0'];
const secondParameter = ['paths', '/pets', 'get', 'parameters', '1'];

/**
 * Builds a walk that has recorded nothing.
 *
 * @returns the empty walk.
 */
function buildWalk(): IExtensionWalk {
  return {
    sites: [],
    requestBodyReferences: new Set(),
    parameterSchemaReferences: new Set(),
    successResponsePointers: new Set(),
    overriddenPointers: new Set(),
    useReferences: new Map(),
    allOfOwnerKinds: new Map(),
    pathParameterSchemaPointers: new Set(),
    collapsedVariantPointers: new Set(),
    foreignKeyPointers: new Map(),
    parameterContentSchemaPointers: new Set(),
  };
}

/**
 * Records a node, as the scan does when it enters it.
 *
 * @param node - the node.
 * @param kind - its kind, from where it sits.
 * @param segments - its path.
 * @param walk - the walk to record into.
 */
function record(
  node: IJsonObject,
  kind: SpecNodeKind,
  segments: readonly string[],
  walk: IExtensionWalk,
): void {
  componentUseService.recordUses({ node, kind, segments }, walk);
}

describe('ComponentUseService.recordUses (M2a task 9)', () => {
  it('records a property use, a lone allOf entry under its holder, and a collapsed union entry as schema', () => {
    const walk = buildWalk();
    const entry: IJsonObject = { $ref: '#/components/schemas/Gone' };
    const union: IJsonObject = { anyOf: [entry, { type: 'null' }] };
    record({ $ref: '#/components/schemas/Name' }, SpecNodeKind.property, ['a'], walk);
    record({ allOf: [{ $ref: '#/components/schemas/Flag' }] }, SpecNodeKind.property, ['b'], walk);
    record(union, SpecNodeKind.property, ['c'], walk);
    record(entry, SpecNodeKind.unionVariant, ['c', 'anyOf', '0'], walk);

    expect(walk.useReferences.get('#/components/schemas/Name')).toEqual([SpecNodeKind.property]);
    expect(walk.useReferences.get('#/components/schemas/Flag')).toEqual([SpecNodeKind.property]);
    expect(walk.useReferences.get('#/components/schemas/Gone')).toEqual([SpecNodeKind.schema]);
  });

  it("records a parameter's first content schema as its schema, a path parameter's as schema, and a later media type's as schema (fix round 3, N1)", () => {
    const walk = buildWalk();
    const query = {
      name: 'q',
      in: 'query',
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/Query' } },
        'text/plain': { schema: { $ref: '#/components/schemas/Later' } },
      },
    };
    const path = {
      name: 'id',
      in: 'path',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Path' } } },
    };
    const queryContent = [...firstParameter, 'content'];
    const pathContent = [...secondParameter, 'content', 'application/json', 'schema'];
    record(query, SpecNodeKind.parameter, firstParameter, walk);
    record(path, SpecNodeKind.parameter, secondParameter, walk);
    record(
      query.content['application/json'].schema,
      SpecNodeKind.schema,
      [...queryContent, 'application/json', 'schema'],
      walk,
    );
    record(
      query.content['text/plain'].schema,
      SpecNodeKind.schema,
      [...queryContent, 'text/plain', 'schema'],
      walk,
    );
    record(path.content['application/json'].schema, SpecNodeKind.schema, pathContent, walk);

    expect(walk.useReferences.get('#/components/schemas/Query')).toEqual([
      SpecNodeKind.parameterSchema,
    ]);
    expect(walk.useReferences.get('#/components/schemas/Later')).toEqual([SpecNodeKind.schema]);
    expect(walk.useReferences.get('#/components/schemas/Path')).toEqual([SpecNodeKind.schema]);
    expect(walk.pathParameterSchemaPointers).toContain(
      openapiModule.specPointerService.format(pathContent),
    );
  });

  it.each([
    ['a components/parameters entry', ['components', 'parameters', 'Query']],
    ['a path-item-level parameter', ['paths', '/pets', 'parameters', '0']],
  ])('records the content schema of %s as its schema (fix round 4)', (_label, segments) => {
    const walk = buildWalk();
    const schema: IJsonObject = { $ref: '#/components/schemas/Shared' };
    const parameter: IJsonObject = {
      name: 'q',
      in: 'query',
      content: { 'application/json': { schema } },
    };
    const schemaSegments = [...segments, 'content', 'application/json', 'schema'];
    record(parameter, SpecNodeKind.parameter, segments, walk);
    record(schema, SpecNodeKind.schema, schemaSegments, walk);

    expect(walk.parameterContentSchemaPointers).toContain(
      openapiModule.specPointerService.format(schemaSegments),
    );
    expect(walk.useReferences.get('#/components/schemas/Shared')).toEqual([
      SpecNodeKind.parameterSchema,
    ]);
  });
});
