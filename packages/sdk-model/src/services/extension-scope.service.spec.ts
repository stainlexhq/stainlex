import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { HonouredExtensionScope } from '../enums/honoured-extension-scope.enum.js';
import { SpecNodeKind } from '../enums/spec-node-kind.enum.js';
import type { IExtensionScanContext } from '../interfaces/i-extension-scan-context.js';
import type { IExtensionSite } from '../interfaces/i-extension-site.js';
import type { IExtensionWalk } from '../interfaces/i-extension-walk.js';
import { ExtensionScopeService } from './extension-scope.service.js';
import { ExtensionValueService } from './extension-value.service.js';

const { yamlSourceService } = createSourcePositionsModule();
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const extensionScopeService = new ExtensionScopeService(
  openapiModule.specPointerService,
  new ExtensionValueService(openapiModule.referenceResolverService),
);

/** A scan context in which no component schema is a declared model. */
const noDeclaredModels: IExtensionScanContext = {
  enabledTargets: ['typescript'],
  generatedTargets: ['typescript'],
  writtenEndpoints: [],
  writtenModelReferences: [],
  writtenWebhookOperations: [],
  reportedSchemaFindings: new Set(),
};

/** A walk that has recorded nothing. */
const emptyWalk: IExtensionWalk = {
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

/** Builds the site of `x-stainless-skip` on a node of the given kind and pointer. */
function buildSite(kind: SpecNodeKind, segments: readonly string[]): IExtensionSite {
  const nodePointer = openapiModule.specPointerService.format(segments);
  return {
    node: { 'x-stainless-skip': true },
    kind,
    segments,
    name: 'x-stainless-skip',
    nodePointer,
    keyPointer: `${nodePointer}/x-stainless-skip`,
  };
}

describe('ExtensionScopeService.isWithinScope', () => {
  it("a property site is within targetInclusionPlacement; a path parameter's schema skipped in typescript is not", () => {
    const property = buildSite(SpecNodeKind.property, [
      'components',
      'schemas',
      'Pet',
      'properties',
      'name',
    ]);
    const parameterSchema = buildSite(SpecNodeKind.parameterSchema, [
      'paths',
      '/pets',
      'get',
      'parameters',
      '0',
      'schema',
    ]);
    const scope = HonouredExtensionScope.targetInclusionPlacement;

    expect(extensionScopeService.isWithinScope(scope, property, emptyWalk, noDeclaredModels)).toBe(
      true,
    );
    expect(
      extensionScopeService.isWithinScope(
        scope,
        parameterSchema,
        { ...emptyWalk, pathParameterSchemaPointers: new Set([parameterSchema.nodePointer]) },
        noDeclaredModels,
      ),
    ).toBe(false);
    expect(
      extensionScopeService.isWithinScope(scope, parameterSchema, emptyWalk, noDeclaredModels),
    ).toBe(true);
  });

  it("reads a deprecation on a parameter's content schema as on its own schema, except a path parameter's (fix round 3, N1)", () => {
    const site = buildSite(SpecNodeKind.schema, [
      'paths',
      '/pets',
      'get',
      'parameters',
      '0',
      'content',
      'application/json',
      'schema',
    ]);
    const deprecation = { ...site, name: 'x-stainless-deprecation-message' };
    const contentWalk = {
      ...emptyWalk,
      parameterContentSchemaPointers: new Set([site.nodePointer]),
    };
    const scope = HonouredExtensionScope.deprecationPlacement;

    expect(
      extensionScopeService.isWithinScope(scope, deprecation, emptyWalk, noDeclaredModels),
    ).toBe(false);
    expect(
      extensionScopeService.isWithinScope(scope, deprecation, contentWalk, noDeclaredModels),
    ).toBe(true);
    expect(
      extensionScopeService.isWithinScope(
        scope,
        deprecation,
        { ...contentWalk, pathParameterSchemaPointers: new Set([site.nodePointer]) },
        noDeclaredModels,
      ),
    ).toBe(false);
  });
});
