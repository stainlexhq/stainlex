import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  documentedDefaultKeys,
  honouredKeys,
  type ITransformConfig,
  KeyOwnershipRegistryService,
  keyOwnership,
  KeyPathService,
  partlyHonouredKeys,
  publishedSpecKeys,
  undocumentedEffectKeys,
  UnhonouredKeyReportService,
} from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { extensionCatalogue } from '../constants/extension-catalogue.constant.js';
import { honouredExtensions } from '../constants/honoured-extensions.constant.js';
import { HonouredExtensionScope } from '../enums/honoured-extension-scope.enum.js';
import type { IExtensionScanTargets } from '../interfaces/i-extension-scan-targets.js';
import type { IHonouredExtension } from '../interfaces/i-honoured-extension.js';
import { ComponentUseService } from './component-use.service.js';
import { EndpointAccountingService } from './endpoint-accounting.service.js';
import { EndpointShapeService } from './endpoint-shape.service.js';
import { ExtensionScanService } from './extension-scan.service.js';
import { ExtensionScopeService } from './extension-scope.service.js';
import { ExtensionValueService } from './extension-value.service.js';
import { MediaTypeChoiceService } from './media-type-choice.service.js';
import { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import { SpecReachabilityService } from './spec-reachability.service.js';
import { TargetAttributeService } from './target-attribute.service.js';
import { createUploadSchemaWalkService } from './type-reference.spec-support.js';

const { yamlSourceService } = createSourcePositionsModule();
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const keyPathService = new KeyPathService();
const keyOwnershipRegistryService = new KeyOwnershipRegistryService(keyOwnership, keyPathService);
const unhonouredKeyReportService = new UnhonouredKeyReportService(
  keyOwnershipRegistryService,
  keyPathService,
  {
    honouredKeys,
    partlyHonouredKeys,
    undocumentedEffectKeys,
    publishedSpecKeys,
    documentedDefaultKeys,
  },
);
const extensionValueService = new ExtensionValueService(openapiModule.referenceResolverService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-extension-scan-'));
const typescriptOnly: IExtensionScanTargets = {
  enabledTargets: ['typescript'],
  generatedTargets: ['typescript'],
};

interface IScanOptions {
  targets?: IExtensionScanTargets;
  transforms?: readonly ITransformConfig[];
  /** The honoured extensions, honoured anywhere; none by default. */
  honoured?: readonly string[];
  /** The honoured extensions with their scopes, in place of `honoured`. */
  scopedHonoured?: readonly IHonouredExtension[];
  /** The component schemas a declared model names; every one by default. */
  writtenModels?: readonly string[];
  /** Whether every endpoint is bound to a method; true by default. */
  hasWrittenEndpoints?: boolean;
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Loads a spec and scans it with nothing honoured, so every catalogued extension at a valid
 * placement is `Config/NotYetHonoured`.
 *
 * @param specLines - the spec after its `openapi` and `info` header, already indented.
 * @param options - the targets, the written endpoints and models, any transforms and honoured list.
 * @returns every diagnostic the scan raised.
 */
async function scan(
  specLines: readonly string[],
  options: IScanOptions = {},
): Promise<readonly IDiagnostic[]> {
  const specPath = join(temporaryDirectory, 'openapi.yml');
  writeFileSync(
    specPath,
    ['openapi: 3.0.3', 'info: { title: T, version: "1" }', ...specLines].join('\n'),
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: options.transforms ?? [],
      configPositions: null,
    },
    collector,
  );
  if (spec === null) {
    throw new Error(`the spec did not load: ${JSON.stringify(collector.list())}`);
  }
  const { specPointerService } = openapiModule;
  const writtenEndpoints =
    options.hasWrittenEndpoints === false
      ? []
      : new EndpointAccountingService(
          specPointerService,
          keyPathService,
          new EndpointShapeService(
            specPointerService,
            openapiModule.referenceResolverService,
            new SchemaDiagnosticService(specPointerService),
            new MediaTypeChoiceService(
              new TargetAttributeService(),
              new SchemaDiagnosticService(specPointerService),
              specPointerService,
              createUploadSchemaWalkService(openapiModule),
            ),
          ),
        ).listEndpoints(spec, collector, ['typescript']);
  const writtenModels =
    options.writtenModels ?? Object.keys(spec.document.components?.schemas ?? {});
  new ExtensionScanService(
    {
      specPointerService,
      keyOwnershipRegistryService,
      unhonouredKeyReportService,
      specReachabilityService: new SpecReachabilityService(specPointerService),
      extensionValueService,
      extensionScopeService: new ExtensionScopeService(specPointerService, extensionValueService),
      componentUseService: new ComponentUseService(specPointerService),
    },
    options.scopedHonoured ??
      (options.honoured ?? []).map((name) => ({ name, scope: HonouredExtensionScope.anywhere })),
  ).scan(
    spec,
    {
      ...(options.targets ?? typescriptOnly),
      writtenEndpoints,
      writtenModelReferences: writtenModels.map((name) => `#/components/schemas/${name}`),
      writtenWebhookOperations: [],
      reportedSchemaFindings: new Set(),
    },
    collector,
  );
  return collector.list();
}

const accountSchema = [
  'paths: {}',
  'components:',
  '  schemas:',
  '    Account:',
  '      type: object',
  '      properties:',
  '        id: { type: string }',
];

describe('the extension catalogue', () => {
  it('holds F8 table rows and F30 data alias: 30 unique extensions, each with a placement and an owner', () => {
    const names = extensionCatalogue.map(({ name }) => name);

    expect(extensionCatalogue).toHaveLength(30);
    expect(new Set(names).size).toBe(30);
    expect(
      extensionCatalogue.every(({ placements, owner }) => placements.length > 0 && owner !== ''),
    ).toBe(true);
  });
});

describe('ExtensionScanService', () => {
  it('f8-acceptance-3: x-stainless-modle warns suggesting x-stainless-model', async () => {
    const diagnostics = await scan([...accountSchema, '      x-stainless-modle: true']);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'Config/UndocumentedKey',
      severity: DiagnosticSeverity.warning,
      fix: 'Did you mean x-stainless-model?',
    });
    expect(diagnostics[0]?.location.spec?.jsonPointer).toBe(
      '/components/schemas/Account/x-stainless-modle',
    );
  });

  it('x-stainless-variantName on an operation is OAS/ExtensionMisplaced naming the union-variant placement', async () => {
    const diagnostics = await scan([
      'paths:',
      '  /accounts:',
      '    get:',
      '      x-stainless-variantName: Foo',
      '      responses: { "200": { description: ok } }',
    ]);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'OAS/ExtensionMisplaced',
      severity: DiagnosticSeverity.warning,
    });
    expect(diagnostics[0]?.message).toContain('unionVariant');
    expect(diagnostics[0]?.location.spec?.jsonPointer).toBe(
      '/paths/~1accounts/get/x-stainless-variantName',
    );
  });

  it('x-stainless-terraform-configurability with terraform not enabled is a Config/NotYetHonoured note', async () => {
    const diagnostics = await scan([
      ...accountSchema,
      '        name: { type: string, x-stainless-terraform-configurability: computed }',
    ]);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.note,
    });
  });

  it('a not-yet-honoured extension is a Warning when its target has no writer, an Error when its output would change', async () => {
    const lines = [
      ...accountSchema,
      '        name: { type: string, x-stainless-terraform-configurability: computed }',
    ];
    const unshipped = await scan(lines, {
      targets: { enabledTargets: ['typescript', 'terraform'], generatedTargets: ['typescript'] },
    });
    const generated = await scan(lines, {
      targets: { enabledTargets: ['terraform'], generatedTargets: ['terraform'] },
    });
    const featureOwned = await scan([...accountSchema, '      x-stainless-skip: true']);

    expect(unshipped[0]?.severity).toBe(DiagnosticSeverity.warning);
    expect(generated[0]?.severity).toBe(DiagnosticSeverity.error);
    expect(featureOwned[0]).toMatchObject({
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
    });
  });

  it('an extension a transform adds is scanned, one it removes is not', async () => {
    const diagnostics = await scan(
      [...accountSchema, '    Old:', '      type: object', '      x-stainless-bogus: true'],
      {
        transforms: [
          {
            command: 'merge',
            args: { target: '$.components.schemas.Account', value: { 'x-stainless-nope': 1 } },
          },
          { command: 'remove', args: { target: '$.components.schemas.Old' } },
        ],
      },
    );

    expect(diagnostics.map(({ code }) => code)).toEqual(['Config/UndocumentedKey']);
    expect(diagnostics[0]?.message).toContain('x-stainless-nope');
  });

  it('reads an extension on a schema that a request body references as a request-body schema', async () => {
    const diagnostics = await scan([
      'paths:',
      '  /accounts:',
      '    post:',
      '      requestBody:',
      '        content:',
      '          application/json:',
      '            schema: { $ref: "#/components/schemas/Create" }',
      '      responses: { "200": { description: ok } }',
      'components:',
      '  schemas:',
      '    Create: { type: object, x-stainless-param: false }',
      '    Other: { type: object, x-stainless-param: false }',
    ]);

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      ['Config/NotYetHonoured', '/components/schemas/Create/x-stainless-param'],
      ['OAS/ExtensionMisplaced', '/components/schemas/Other/x-stainless-param'],
    ]);
  });

  it('places extensions on a property, an enum, a union variant, a parameter, a media type and a security scheme', async () => {
    const diagnostics = await scan([
      'paths:',
      '  /accounts:',
      '    get:',
      '      parameters:',
      '        - { name: a, in: query, schema: { type: string }, x-stainless-useDefault: true }',
      '      responses:',
      '        "200":',
      '          description: ok',
      '          content:',
      '            application/json: { x-stainless-only: [go], schema: { type: string } }',
      'components:',
      '  securitySchemes:',
      '    key: { type: apiKey, in: header, name: k, x-stainless-auth: { scheme_keyword: Token } }',
      '  schemas:',
      '    Kind: { type: string, enum: [a], x-stainless-const: true, x-stainless-renameMap: { b: a } }',
      '    Either:',
      '      oneOf:',
      '        - { type: string, x-stainless-variantName: Text }',
      '    Page:',
      '      type: object',
      '      properties:',
      '        data: { type: array, items: { type: string }, x-stainless-collection-type: set }',
    ]);

    expect(diagnostics.map(({ code }) => code)).toEqual(Array(7).fill('Config/NotYetHonoured'));
  });

  it('x-stainless-const on a multi-member enum is OAS/ExtensionMisplaced', async () => {
    const diagnostics = await scan([
      'paths: {}',
      'components:',
      '  schemas:',
      '    Kind: { type: string, enum: [a, b], x-stainless-const: true }',
    ]);

    expect(diagnostics.map(({ code }) => code)).toEqual(['OAS/ExtensionMisplaced']);
  });

  it('a value of the wrong JSON kind with no owner code is OAS/ExtensionShapeInvalid', async () => {
    const diagnostics = await scan([
      'paths: {}',
      'components:',
      '  schemas:',
      '    Kind: { type: string, x-stainless-deprecation-message: 3 }',
      '    Any: { x-stainless-any: false }',
    ]);

    expect(diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['OAS/ExtensionShapeInvalid', DiagnosticSeverity.warning],
      ['OAS/ExtensionShapeInvalid', DiagnosticSeverity.warning],
    ]);
  });

  it('a non-object x-stainless-renameMap on an enum is OAS/ExtensionShapeInvalid (ruling F-c)', async () => {
    const diagnostics = await scan([
      'paths: {}',
      'components:',
      '  schemas:',
      '    Kind: { type: string, enum: [a, b], x-stainless-renameMap: abc }',
    ]);

    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      ['OAS/ExtensionShapeInvalid', 'x-stainless-renameMap must be a mapping, so it is ignored.'],
    ]);
  });

  it('a wrong-typed x-stainless-param is OAS/ExtensionShapeInvalid at its key, not dropped', async () => {
    const diagnostics = await scan([
      'paths:',
      '  /a:',
      '    post:',
      '      requestBody:',
      '        content:',
      '          application/json:',
      '            schema: { type: object, x-stainless-param: 5 }',
      '      responses: { "204": { description: ok } }',
      '  /b:',
      '    post:',
      '      requestBody:',
      '        content:',
      '          application/json:',
      '            schema: { type: object, x-stainless-param: true }',
      '      responses: { "204": { description: ok } }',
    ]);

    expect(
      diagnostics.map(({ code, message, location }) => [code, message, location.spec?.line]),
    ).toEqual([
      [
        'OAS/ExtensionShapeInvalid',
        'x-stainless-param must be a name or false, so it is ignored.',
        9,
      ],
      [
        'OAS/ExtensionShapeInvalid',
        'x-stainless-param must be a name or false, so it is ignored.',
        16,
      ],
    ]);
  });

  it('does not read x-stainless keys inside an example or a property that is named like one', async () => {
    const diagnostics = await scan([
      'paths: {}',
      'components:',
      '  schemas:',
      '    Odd:',
      '      type: object',
      '      example: { x-stainless-bogus: 1 }',
      '      properties:',
      '        x-stainless-bogus: { type: string }',
    ]);

    expect(diagnostics).toEqual([]);
  });

  it('an unhonoured extension is a Note on a schema no method or model reaches, an Error on one a method returns', async () => {
    const lines = [
      'paths:',
      '  /accounts:',
      '    get:',
      '      responses:',
      '        "200":',
      '          description: ok',
      '          content:',
      '            application/json:',
      '              schema: { $ref: "#/components/schemas/Used" }',
      'components:',
      '  schemas:',
      '    Used: { type: object, properties: { part: { $ref: "#/components/schemas/Nested" } } }',
      '    Nested: { type: object, x-stainless-skip: true }',
      '    Unused: { type: object, x-stainless-skip: true }',
    ];

    const diagnostics = await scan(lines, { writtenModels: [] });

    expect(
      diagnostics.map(({ severity, location }) => [severity, location.spec?.jsonPointer]),
    ).toEqual([
      [DiagnosticSeverity.error, '/components/schemas/Nested/x-stainless-skip'],
      [DiagnosticSeverity.note, '/components/schemas/Unused/x-stainless-skip'],
    ]);
  });

  it('follows a percent-encoded $ref fragment to the schema it names when judging reachability (triage #22)', async () => {
    const lines = [
      'paths:',
      '  /accounts:',
      '    get:',
      '      responses:',
      '        "200":',
      '          description: ok',
      '          content:',
      '            application/json:',
      '              schema: { $ref: "#/components/schemas/Used%20Account" }',
      'components:',
      '  schemas:',
      '    Used Account: { type: object, x-stainless-skip: true }',
    ];

    const diagnostics = await scan(lines, { writtenModels: [] });

    expect(
      diagnostics.map(({ severity, location }) => [severity, location.spec?.jsonPointer]),
    ).toEqual([[DiagnosticSeverity.error, '/components/schemas/Used Account/x-stainless-skip']]);
  });

  it('keeps a declared model whose name holds a literal %41 as written, without decoding it', async () => {
    const lines = [
      'paths: {}',
      'components:',
      '  schemas:',
      '    Odd%41: { type: object, x-stainless-skip: true }',
      '    OddA: { type: object, x-stainless-skip: true }',
    ];

    const diagnostics = await scan(lines, { writtenModels: ['Odd%41'] });

    expect(
      diagnostics.map(({ severity, location }) => [severity, location.spec?.jsonPointer]),
    ).toEqual([
      [DiagnosticSeverity.error, '/components/schemas/Odd%41/x-stainless-skip'],
      [DiagnosticSeverity.note, '/components/schemas/OddA/x-stainless-skip'],
    ]);
  });

  it('an extension on an operation no method binds is a Note; a declared model makes its schema written', async () => {
    const lines = [
      'paths:',
      '  /accounts:',
      '    get: { x-stainless-snippets: {}, responses: { "200": { description: ok } } }',
      'components:',
      '  schemas:',
      '    Account: { type: object, x-stainless-skip: true }',
    ];

    const unbound = await scan(lines, { hasWrittenEndpoints: false, writtenModels: [] });
    const declared = await scan(lines, { hasWrittenEndpoints: false });

    expect(unbound.map(({ severity }) => severity)).toEqual([
      DiagnosticSeverity.note,
      DiagnosticSeverity.note,
    ]);
    expect(declared.map(({ severity }) => severity)).toEqual([
      DiagnosticSeverity.error,
      DiagnosticSeverity.note,
    ]);
  });

  it('reads x-stainless-nominal on a const union variant and x-stainless-pagination-property on a query parameter schema as placed', async () => {
    const diagnostics = await scan([
      'paths:',
      '  /accounts:',
      '    get:',
      '      parameters:',
      '        - name: after_id',
      '          in: query',
      '          schema: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
      '      responses: { "200": { description: ok } }',
      'components:',
      '  schemas:',
      '    Either:',
      '      anyOf:',
      '        - { const: a, description: A, x-stainless-nominal: true }',
    ]);

    expect(diagnostics.map(({ code }) => code)).toEqual([
      'Config/NotYetHonoured',
      'Config/NotYetHonoured',
    ]);
  });

  it('is silent about an extension in the honoured list', async () => {
    const diagnostics = await scan([...accountSchema, '      x-stainless-skip: true'], {
      honoured: ['x-stainless-skip'],
    });

    expect(diagnostics).toEqual([]);
  });

  it('honours a model extension only on a declared model, and x-stainless-model only on a component schema', async () => {
    const lines = [
      'paths:',
      '  /accounts:',
      '    get:',
      '      x-stainless-deprecation-message: Gone.',
      '      deprecated: true',
      '      responses:',
      '        "200":',
      '          description: ok',
      '          content:',
      '            application/json:',
      '              schema:',
      '                type: object',
      '                x-stainless-model: accounts.inline',
      '                properties: { parts: { type: array, items: { $ref: "#/components/schemas/Nested" } } }',
      'components:',
      '  schemas:',
      '    Account: { type: object, x-stainless-model: accounts.account, x-stainless-skip: [go] }',
      '    Nested: { type: object, x-stainless-skip: true }',
    ];

    const diagnostics = await scan(lines, {
      writtenModels: ['Account'],
      scopedHonoured: honouredExtensions,
    });

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      [
        'Config/NotYetHonoured',
        '/paths/~1accounts/get/responses/200/content/application~1json/schema/x-stainless-model',
      ],
      ['Config/NotYetHonoured', '/components/schemas/Nested/x-stainless-skip'],
    ]);
  });

  it("honours x-stainless-deprecation-message on an operation, a declared model, a property, a union variant and a parameter's schema, and nowhere else", async () => {
    const diagnostics = await scan(
      [
        'paths:',
        '  /accounts:',
        '    get:',
        '      x-stainless-deprecation-message: Gone.',
        '      deprecated: true',
        '      parameters:',
        '        - name: limit',
        '          in: query',
        '          schema: { type: integer, deprecated: true, x-stainless-deprecation-message: Parameter. }',
        '      responses: { "200": { description: ok } }',
        'components:',
        '  schemas:',
        '    Account:',
        '      type: object',
        '      deprecated: true',
        '      x-stainless-deprecation-message: Model.',
        '      properties:',
        '        old: { type: string, deprecated: true, x-stainless-deprecation-message: Property. }',
        '        tags:',
        '          type: array',
        '          items: { type: string, deprecated: true, x-stainless-deprecation-message: Item. }',
        '        shape:',
        '          anyOf:',
        '            - { type: string }',
        '            - { type: integer, deprecated: true, x-stainless-deprecation-message: Variant. }',
      ],
      { writtenModels: ['Account'], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      [
        'Config/NotYetHonoured',
        '/components/schemas/Account/properties/tags/items/x-stainless-deprecation-message',
      ],
    ]);
  });
});

describe('ExtensionScanService: the x-stainlex- family and foreign annotations (task 1506)', () => {
  it('warns on an unknown x-stainlex- extension', async () => {
    const diagnostics = await scan([...accountSchema, '      x-stainlex-bogus: true']);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'Config/UndocumentedKey',
      severity: DiagnosticSeverity.warning,
      message: 'x-stainlex-bogus is not a documented stainlex extension.',
    });
    expect(diagnostics[0]?.location.spec?.jsonPointer).toBe(
      '/components/schemas/Account/x-stainlex-bogus',
    );
  });

  it('does not alias x-stainlex-skip to x-stainless-skip', async () => {
    const diagnostics = await scan([...accountSchema, '      x-stainlex-skip: true'], {
      honoured: ['x-stainless-skip'],
    });

    expect(diagnostics.map(({ code }) => code)).toEqual(['Config/UndocumentedKey']);
  });

  it('notes unread x-fern- annotations once with their count', async () => {
    const diagnostics = await scan([
      ...accountSchema,
      '      x-fern-sdk-group-name: accounts',
      '        ',
      '    Other:',
      '      type: object',
      '      x-fern-type-name: Other',
      '      x-speakeasy-name-override: Different',
    ]);

    expect(diagnostics.map(({ code, severity, message }) => [code, severity, message])).toEqual([
      [
        'Import/ForeignAnnotationsUnread',
        DiagnosticSeverity.note,
        '2 x-fern-* annotations are not read: stainlex converts them to config once, at import.',
      ],
      [
        'Import/ForeignAnnotationsUnread',
        DiagnosticSeverity.note,
        '1 x-speakeasy-* annotation is not read: stainlex converts them to config once, at import.',
      ],
    ]);
    expect(diagnostics[0]?.location.spec?.jsonPointer).toBe(
      '/components/schemas/Account/x-fern-sdk-group-name',
    );
  });
});

describe('ExtensionScanService: skip and deprecation on referenced components (M2a task 9; F-3 to F-5)', () => {
  it('honours skip and deprecation on a component reached only by properties, union variants and lone allOf entries, and on an allOf entry with skip true (M2a task 9)', async () => {
    const diagnostics = await scan(
      [
        'paths: {}',
        'components:',
        '  schemas:',
        '    Account:',
        '      type: object',
        '      properties:',
        '        app_count: { $ref: "#/components/schemas/AppCount" }',
        '        pending: { allOf: [{ $ref: "#/components/schemas/Pending" }] }',
        '        created_at: { $ref: "#/components/schemas/CreatedAt" }',
        '        seen_at:',
        '          allOf: [{ type: string, x-stainless-skip: true }, { type: string }]',
        '        listed_at:',
        '          allOf: [{ type: string, x-stainless-skip: [terraform] }, { type: string }]',
        '        action: { anyOf: [{ $ref: "#/components/schemas/Https" }, { type: string }] }',
        '    AppCount: { type: integer, x-stainless-skip: true }',
        '    Pending: { type: boolean, deprecated: true, x-stainless-deprecation-message: Gone. }',
        '    CreatedAt:',
        '      allOf: [{ type: string, x-stainless-skip: true }, { type: string }]',
        '    Https: { type: object, x-stainless-skip: [terraform] }',
      ],
      { writtenModels: ['Account'], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      [
        'Config/NotYetHonoured',
        '/components/schemas/Account/properties/listed_at/allOf/0/x-stainless-skip',
      ],
    ]);
  });

  it('the same component also used as a response root keeps Config/NotYetHonoured there (Review Focus 3)', async () => {
    const diagnostics = await scan(
      [
        'paths:',
        '  /flags:',
        '    get:',
        '      responses:',
        '        "200":',
        '          description: ok',
        '          content: { application/json: { schema: { $ref: "#/components/schemas/Flag" } } }',
        'components:',
        '  schemas:',
        '    Account:',
        '      type: object',
        '      properties: { flag: { $ref: "#/components/schemas/Flag" } }',
        '    Flag: { type: boolean, deprecated: true, x-stainless-deprecation-message: Gone., x-stainless-skip: [go] }',
      ],
      { writtenModels: ['Account'], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      ['Config/NotYetHonoured', '/components/schemas/Flag/x-stainless-deprecation-message'],
      ['Config/NotYetHonoured', '/components/schemas/Flag/x-stainless-skip'],
    ]);
  });

  it("a query parameter's schema honours x-stainless-skip [typescript]; a path parameter's stays NotYetHonoured; a request-body schema's [terraform] raises nothing", async () => {
    const diagnostics = await scan(
      [
        'paths:',
        '  /accounts/{id}/{region}:',
        '    post:',
        '      parameters:',
        '        - { name: id, in: path, required: true, schema: { type: string, x-stainless-skip: [typescript] } }',
        '        - { name: legacy, in: query, schema: { type: boolean, x-stainless-skip: [typescript] } }',
        '        - { name: region, in: path, required: true, schema: { type: string, x-stainless-skip: [terraform] } }',
        '      requestBody:',
        '        content:',
        '          application/json:',
        '            schema: { type: object, x-stainless-skip: [terraform], properties: { a: { type: string } } }',
        '      responses: { "200": { description: ok } }',
      ],
      { scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      [
        'Config/NotYetHonoured',
        '/paths/~1accounts~1{id}~1{region}/post/parameters/0/schema/x-stainless-skip',
      ],
    ]);
  });

  it("an allOf entry's skip true inside a declared model, and a path parameter's deprecation, stay NotYetHonoured", async () => {
    const diagnostics = await scan(
      [
        'paths:',
        '  /accounts/{id}:',
        '    get:',
        '      parameters:',
        '        - name: id',
        '          in: path',
        '          required: true',
        '          schema: { type: string, deprecated: true, x-stainless-deprecation-message: Gone. }',
        '      responses: { "200": { description: ok } }',
        'components:',
        '  schemas:',
        '    Account:',
        '      type: object',
        '      properties: { stamp: { $ref: "#/components/schemas/Stamp" } }',
        '    Stamp:',
        '      allOf: [{ type: object, x-stainless-skip: true }, { type: object }]',
      ],
      { writtenModels: ['Account', 'Stamp'], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      [
        'Config/NotYetHonoured',
        '/paths/~1accounts~1{id}/get/parameters/0/schema/x-stainless-deprecation-message',
      ],
      ['Config/NotYetHonoured', '/components/schemas/Stamp/allOf/0/x-stainless-skip'],
    ]);
  });

  it('a component behind the sole non-null union entry, which collapses to it, keeps Config/NotYetHonoured (fix round 1, C1)', async () => {
    const diagnostics = await scan(
      [
        'paths: {}',
        'components:',
        '  schemas:',
        '    Account:',
        '      type: object',
        '      properties:',
        '        nul: { anyOf: [{ $ref: "#/components/schemas/NSkip" }, { type: "null" }] }',
        '        dep: { oneOf: [{ $ref: "#/components/schemas/NDep" }] }',
        '        both: { anyOf: [{ $ref: "#/components/schemas/Kept" }, { type: string }] }',
        '    NSkip: { type: string, x-stainless-skip: true }',
        '    NDep: { type: string, deprecated: true, x-stainless-deprecation-message: Gone. }',
        '    Kept: { type: integer, x-stainless-skip: [go] }',
      ],
      { writtenModels: ['Account'], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      ['Config/NotYetHonoured', '/components/schemas/NSkip/x-stainless-skip'],
      ['Config/NotYetHonoured', '/components/schemas/NDep/x-stainless-deprecation-message'],
    ]);
  });

  it("a query parameter's $ref and allOf skip are honoured; a path parameter's stay NotYetHonoured, except skip false (fix round 1, I2, I4)", async () => {
    const diagnostics = await scan(
      [
        'paths:',
        '  /accounts/{id}/{slug}:',
        '    get:',
        '      parameters:',
        '        - { name: id, in: path, required: true, schema: { $ref: "#/components/schemas/PathDep" } }',
        '        - { name: slug, in: path, required: true, schema: { type: string, x-stainless-skip: false } }',
        '        - { name: q, in: query, schema: { $ref: "#/components/schemas/QueryDep" } }',
        '        - name: composed',
        '          in: query',
        '          schema: { allOf: [{ type: string, x-stainless-skip: true }, { type: string }] }',
        '      responses: { "200": { description: ok } }',
        'components:',
        '  schemas:',
        '    PathDep: { type: string, deprecated: true, x-stainless-deprecation-message: Gone. }',
        '    QueryDep: { type: string, x-stainless-skip: [typescript] }',
      ],
      { writtenModels: [], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      ['Config/NotYetHonoured', '/components/schemas/PathDep/x-stainless-deprecation-message'],
    ]);
  });

  it('an inline skip or deprecation on a union entry the union collapses to stays NotYetHonoured (fix round 2)', async () => {
    const diagnostics = await scan(
      [
        'paths: {}',
        'components:',
        '  schemas:',
        '    Account:',
        '      type: object',
        '      properties:',
        '        nul: { anyOf: [{ type: string, x-stainless-skip: true }, { type: "null" }] }',
        '        dep: { oneOf: [{ type: string, deprecated: true, x-stainless-deprecation-message: Gone. }] }',
        '        two: { anyOf: [{ type: string, x-stainless-skip: [go] }, { type: integer }] }',
      ],
      { writtenModels: ['Account'], scopedHonoured: honouredExtensions },
    );

    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      [
        'Config/NotYetHonoured',
        '/components/schemas/Account/properties/nul/anyOf/0/x-stainless-skip',
      ],
      [
        'Config/NotYetHonoured',
        '/components/schemas/Account/properties/dep/oneOf/0/x-stainless-deprecation-message',
      ],
    ]);
  });
});
