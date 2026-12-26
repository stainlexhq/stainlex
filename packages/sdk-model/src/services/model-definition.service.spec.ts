import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule, KeyPathService } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { listPropertyOnlyNullableReferences } from '../constants/nullable-component.constant.js';
import { ModelWireUse } from '../enums/model-wire-use.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IDeclaredModel } from '../interfaces/i-declared-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import { ConfigKeyOrderService } from './config-key-order.service.js';
import { ModelAttributeService } from './model-attribute.service.js';
import { ModelDeclarationService } from './model-declaration.service.js';
import { ModelExtensionService } from './model-extension.service.js';
import { ModelDefinitionService } from './model-definition.service.js';
import { ModelNamingService } from './model-naming.service.js';
import { ModelReferenceService } from './model-reference.service.js';
import { NamingOverrideExtensionService } from './naming-override-extension.service.js';
import { NestedTypeNamingService } from './nested-type-naming.service.js';
import { SchemaDiagnosticService } from './schema-diagnostic.service.js';
import { SchemaExtensionService } from './schema-extension.service.js';
import { SharedModelClosureService } from './shared-model-closure.service.js';
import { TargetAttributeService } from './target-attribute.service.js';
import { createTypeReferenceService, defaultCasing } from './type-reference.spec-support.js';

const acmeSpecPath = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/openapi.yml', import.meta.url),
);
const referenceChainSpecPath = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-model/reference-chain.yaml', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const configKeyOrderService = new ConfigKeyOrderService(new KeyPathService());
const typeReferenceService = createTypeReferenceService(openapiModule);
const schemaDiagnosticService = new SchemaDiagnosticService(openapiModule.specPointerService);
const modelNamingService = new ModelNamingService();
const namingOverrideExtensionService = new NamingOverrideExtensionService(schemaDiagnosticService);
const schemaExtensionService = new SchemaExtensionService(
  schemaDiagnosticService,
  new TargetAttributeService(),
  namingOverrideExtensionService,
  openapiModule.referenceResolverService,
);
const modelAttributeService = new ModelAttributeService(
  new TargetAttributeService(),
  schemaExtensionService,
);
const modelDeclarationService = new ModelDeclarationService({
  modelReferenceService: new ModelReferenceService(
    openapiModule.specPointerService,
    openapiModule.transformTargetService,
    openapiModule.referenceResolverService,
    modelNamingService,
  ),
  typeReferenceService,
  modelNamingService,
  modelAttributeService,
  modelExtensionService: new ModelExtensionService({
    specPointerService: openapiModule.specPointerService,
    schemaDiagnosticService,
    schemaExtensionService,
    targetAttributeService: new TargetAttributeService(),
    modelNamingService,
  }),
  schemaDiagnosticService,
  keyPathService: new KeyPathService(),
});
const modelDefinitionService = new ModelDefinitionService({
  specPointerService: openapiModule.specPointerService,
  typeReferenceService,
  nestedTypeNamingService: new NestedTypeNamingService(new ModelNamingService()),
  namingOverrideExtensionService,
  modelNamingService,
  sharedModelClosureService: new SharedModelClosureService(new KeyPathService()),
});
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-model-definition-'));

interface IResolveOutcome {
  declaredModels: readonly IDeclaredModel[];
  definitions: readonly IModelDefinition[];
  diagnostics: readonly IDiagnostic[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Resolves and defines the declared models of a config written against a spec.
 *
 * @param modelLines - the `models:` entries of an `accounts` resource, already indented.
 * @param specPath - the spec to resolve against; the acme M0 spec by default.
 * @param otherResourceLines - further resources after `accounts`, already indented.
 * @param isReferenceNamed - whether a `$ref` to a declared model names it, as the builder's context
 *   does; by default every `$ref` is expanded.
 * @returns the declared models, their definitions and every diagnostic raised.
 */
async function resolveModels(
  modelLines: string,
  specPath = acmeSpecPath,
  otherResourceLines = '',
  isReferenceNamed = false,
): Promise<IResolveOutcome> {
  const configPath = join(temporaryDirectory, 'stainlex.yml');
  writeFileSync(
    configPath,
    `organization: { name: acme }\nenvironments: {}\nreadme: {}\nresources:\n  accounts:\n    models:\n${modelLines}${otherResourceLines}`,
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(document, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the inputs did not load');
  }
  const declarationContext = {
    spec,
    collector,
    reportedSchemaFindings: new Set<string>(),
    config,
    configDocument: document,
    keyOrder: configKeyOrderService.index(document.positions),
    casing: defaultCasing,
    reservedTypeNames: [],
    generatedTargets: ['typescript'],
  };
  const declaredModels = modelDeclarationService.resolveDeclaredModels(declarationContext);
  const definitions = modelDefinitionService.buildModelDefinitions(declaredModels, {
    ...declarationContext,
    modelNamesByReference: new Map<string, string>(
      isReferenceNamed
        ? declaredModels.flatMap(({ name, reference }) =>
            reference === null ? [] : [[reference, name] as const],
          )
        : [],
    ),
    modelNamesByDuplicatePointer: new Map<string, string>(),
    propertyOnlyNullableReferences: isReferenceNamed
      ? listPropertyOnlyNullableReferences(spec)
      : new Set<string>(),
    isVariantTitleFirst: false,
    namingOverrideCarriers: new Map(),
    sharedTypes: null,
    ownModelPointer: null,
    direction: null,
    isMultipartBody: false,
  });
  return { declaredModels, definitions, diagnostics: collector.list() };
}

/** The definition of `AccountAlias`, a declared model whose schema is a bare `$ref` chain. */
const accountAliasDefinition: IModelDefinition = {
  name: 'AccountAlias',
  nameBeforeClassRename: null,
  configKeyPath: 'resources.accounts.models.account_alias',
  specPointer: '/components/schemas/AccountAlias',
  resourcePath: ['accounts'],
  isStandaloneApi: false,
  description: null,
  additionalProperties: null,
  isClosed: false,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
  nonObjectType: null,
  aliasOf: null,
  deprecation: null,
  paramsModelName: null,
  excludedTargets: [],
  isForced: false,
  isParamsForced: false,
  keepsGoParamsName: false,
  namingOverrides: [],
  wireUse: ModelWireUse.response,
  isReachedByMethod: false,
  isReachedByForcedModel: false,
  properties: [
    {
      wireName: 'id',
      specPointer: '/components/schemas/AccountAlias/properties/id',
      type: {
        kind: TypeReferenceKind.primitive,
        primitive: PrimitiveKind.string,
        format: null,
        constraints: null,
        isNullable: false,
        isRecursionCut: false,
      },
      isRequired: true,
      description: null,
      paginationPurpose: null,
      excludedTargets: [],
      example: null,
      deprecation: null,
      terraform: null,
      defaultValue: null,
      cliDataAliases: [],
      isReadOnly: false,
      isWriteOnly: false,
    },
  ],
};

describe('ModelDefinitionService', () => {
  it('reads a bare name and a full reference alike, naming each model in PascalCase', async () => {
    const { declaredModels, diagnostics } = await resolveModels(
      "      account: Account\n      primary_account: '#/components/schemas/Account'\n",
    );

    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Model/DuplicateDefinition',
        'The model PrimaryAccount has the same schema as Account, which names every use of it.',
      ],
    ]);
    expect(declaredModels.map((model) => [model.name, model.reference])).toEqual([
      ['Account', '#/components/schemas/Account'],
      ['PrimaryAccount', '#/components/schemas/Account'],
    ]);
  });

  it('reports a model whose schema is missing as OAS/ReferenceNotFound and leaves it out', async () => {
    const { declaredModels, diagnostics } = await resolveModels('      ghost: Ghost\n');

    expect(declaredModels).toEqual([]);
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.message])).toEqual([
      [
        'OAS/ReferenceNotFound',
        "The reference '#/components/schemas/Ghost' points at nothing, or at the wrong kind of node, in this spec.",
      ],
    ]);
  });

  it('reads the object form: openapi_uri, force_generation, deprecated, skip and only', async () => {
    const { definitions, diagnostics } = await resolveModels(
      [
        "      account: { openapi_uri: '#/components/schemas/Account', force_generation: true, deprecated: Use Ledger., skip: [go] }",
        "      legacy_account: { openapi_uri: '#/components/schemas/Account', only: [node, python] }",
        '',
      ].join('\n'),
    );

    expect(diagnostics.map(({ code }) => code)).toEqual(['Model/DuplicateDefinition']);
    expect(
      definitions.map(({ name, isForced, deprecation, excludedTargets }) => [
        name,
        isForced,
        deprecation,
        excludedTargets,
      ]),
    ).toEqual([
      ['Account', true, { defaultMessage: 'Use Ledger.', byTarget: [] }, ['go']],
      [
        'LegacyAccount',
        false,
        null,
        [
          'go',
          'java',
          'kotlin',
          'ruby',
          'terraform',
          'cli',
          'php',
          'csharp',
          'sql',
          'http',
          'openapi',
        ],
      ],
    ]);
  });

  it('reads a JSONPath that matches exactly one schema, and reports one that does not as Model/NotFound', async () => {
    const { declaredModels, diagnostics } = await resolveModels(
      [
        "      account: '$.components.schemas.Account'",
        "      ghost: '$.components.schemas.Ghost'",
        '',
      ].join('\n'),
    );

    expect(declaredModels.map(({ name, reference }) => [name, reference])).toEqual([
      ['Account', '#/components/schemas/Account'],
    ]);
    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Model/NotFound',
        'The model accounts.ghost $.components.schemas.Ghost matches 0 schemas, and must match exactly one, so it is left out.',
      ],
    ]);
  });

  it('reports a JMESPath value as Config/NotYetHonoured, not as a dangling reference, and leaves the model out', async () => {
    const { declaredModels, diagnostics } = await resolveModels(
      "      account: 'components.schemas.Account'\n",
    );

    expect(declaredModels).toEqual([]);
    expect(diagnostics.map(({ code, severity, message }) => [code, severity, message])).toEqual([
      [
        'Config/NotYetHonoured',
        'error',
        'The model accounts.account names its schema with the JMESPath query components.schemas.Account, which is not honoured yet, so it is left out.',
      ],
    ]);
  });

  it('gives each of two models with equal schemas only the $refs to its own schema, with no Model/DuplicateDefinition', async () => {
    const specPath = join(temporaryDirectory, 'equal-shapes.yaml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: Equal shapes, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Account: { type: object, properties: { id: { type: string } } }',
        '    Ledger: { type: object, properties: { id: { type: string } } }',
        '',
      ].join('\n'),
    );
    const { declaredModels, diagnostics } = await resolveModels(
      '      account: Account\n      ledger: Ledger\n',
      specPath,
    );

    expect(diagnostics).toEqual([]);
    expect(declaredModels.map(({ name, reference }) => [name, reference])).toEqual([
      ['Account', '#/components/schemas/Account'],
      ['Ledger', '#/components/schemas/Ledger'],
    ]);
  });

  it('defines an alias as a re-export of its target, and reports an alias to no model as Model/NotFound', async () => {
    const { definitions, diagnostics } = await resolveModels(
      [
        '      account: Account',
        '      primary: { type: alias, to: accounts.account }',
        '      ghost: { type: alias, to: accounts.nothing }',
        '',
      ].join('\n'),
    );

    expect(
      definitions.map(({ name, aliasOf, properties }) => [name, aliasOf, properties.length]),
    ).toEqual([
      ['Account', null, 3],
      ['Primary', 'Account', 0],
    ]);
    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Model/NotFound',
        'The model accounts.ghost links to accounts.nothing, which is not a declared model.',
      ],
    ]);
  });

  it('reports two models with one type name as Model/DuplicateName and keeps the first', async () => {
    const { definitions, diagnostics } = await resolveModels(
      '      account: Account\n',
      acmeSpecPath,
      '  ledgers:\n    models:\n      account: Account\n',
    );

    expect(definitions.map(({ resourcePath }) => resourcePath)).toEqual([['accounts']]);
    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Model/DuplicateName',
        'The model ledgers.account is named Account, as accounts.account already is, so it is left out.',
      ],
    ]);
  });

  it('reads x-stainless-model, its deprecation and a malformed one as Model/XStainlessInvalidSyntax', async () => {
    const specPath = join(temporaryDirectory, 'x-stainless-model.yaml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: Model API, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Card:',
        '      x-stainless-model: accounts.card',
        '      deprecated: true',
        '      x-stainless-deprecation-message: Use Account.',
        '      type: object',
        '      properties: { id: { type: string } }',
        '    Shared:',
        '      x-stainless-model: { path: $shared.shared_thing, force_generation: true }',
        '      type: object',
        '      properties: { name: { type: string } }',
        '    Broken:',
        '      x-stainless-model: not-dotted',
        '      type: object',
        '      properties: { id: { type: integer } }',
        '    Lost:',
        '      x-stainless-model: nowhere.lost',
        '      type: object',
        '      properties: { id: { type: boolean } }',
        '',
      ].join('\n'),
    );
    const { definitions, diagnostics } = await resolveModels('      {}\n', specPath);

    expect(
      definitions.map(({ name, resourcePath, deprecation, isForced }) => [
        name,
        resourcePath,
        deprecation,
        isForced,
      ]),
    ).toEqual([
      ['Card', ['accounts'], { defaultMessage: 'Use Account.', byTarget: [] }, false],
      ['SharedThing', ['$shared'], null, true],
    ]);
    expect(diagnostics.map(({ code }) => code)).toEqual([
      'Model/XStainlessInvalid',
      'Model/XStainlessInvalidSyntax',
    ]);
  });

  it('defines a declared model whose schema is a bare $ref from the schema at the end of the chain', async () => {
    const { definitions, diagnostics } = await resolveModels(
      '      account_alias: AccountAlias\n',
      referenceChainSpecPath,
    );

    expect(diagnostics).toEqual([]);
    expect(definitions).toEqual([accountAliasDefinition]);
  });

  it('records the resource that declares each model', async () => {
    const { definitions } = await resolveModels(
      '      account: Account\n',
      acmeSpecPath,
      '  ledgers:\n    models:\n      ledger_account: Account\n',
    );

    expect(definitions.map((definition) => [definition.name, definition.resourcePath])).toEqual([
      ['Account', ['accounts']],
      ['LedgerAccount', ['ledgers']],
    ]);
  });

  it('escapes ~ and / in a bare model name when it becomes a schema reference', async () => {
    const { diagnostics } = await resolveModels("      odd: 'a~b/c'\n");

    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "The reference '#/components/schemas/a~0b~1c' points at nothing, or at the wrong kind of node, in this spec.",
    ]);
  });
  it('f8-acceptance-4: x-stainless-skip [go] excludes the model for go only', async () => {
    const specPath = join(temporaryDirectory, 'skip-go.yaml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: Skip API, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Account:',
        '      x-stainless-skip: [go]',
        '      type: object',
        '      properties: { id: { type: string } }',
        '',
      ].join('\n'),
    );
    const { definitions, diagnostics } = await resolveModels('      account: Account\n', specPath);

    expect(diagnostics).toEqual([]);
    expect(definitions.map(({ name, excludedTargets }) => [name, excludedTargets])).toEqual([
      ['Account', ['go']],
    ]);
  });
  it('reports an alias with no to as Model/NotFound and leaves it out', async () => {
    const { definitions, diagnostics } = await resolveModels('      primary: { type: alias }\n');

    expect(definitions).toEqual([]);
    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Model/NotFound',
        'The model accounts.primary is an alias that gives no to, so it is left out.',
      ],
    ]);
  });

  it('reads a nested x-stainless-model path, and reports one through a sub-resource the config lacks', async () => {
    const specPath = join(temporaryDirectory, 'x-stainless-model-nested.yaml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: Model API, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Card:',
        '      x-stainless-model: accounts.ledgers.card',
        '      type: object',
        '      properties: { id: { type: string } }',
        '    Lost:',
        '      x-stainless-model: accounts.nowhere.lost',
        '      type: object',
        '      properties: { id: { type: boolean } }',
        '',
      ].join('\n'),
    );

    const { definitions, diagnostics } = await resolveModels(
      '      {}\n',
      specPath,
      '    subresources:\n      ledgers:\n        models: {}\n',
    );

    expect(definitions.map(({ name, resourcePath }) => [name, resourcePath])).toEqual([
      ['Card', ['accounts', 'ledgers']],
    ]);
    expect(diagnostics.map(({ code, message }) => [code, message])).toEqual([
      [
        'Model/XStainlessInvalid',
        'x-stainless-model names the resource accounts.nowhere, which the config does not have.',
      ],
    ]);
  });

  it('checks the object form of x-stainless-model: a bad shape, an unknown key and a deduplicate entry that names no schema', async () => {
    const specPath = join(temporaryDirectory, 'x-stainless-model-object.yaml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: Model API, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Bad:',
        '      x-stainless-model: { path: accounts.bad, skip: go }',
        '      type: object',
        '      properties: { id: { type: string } }',
        '    Odd:',
        '      x-stainless-model: { path: accounts.odd, colour: blue, deduplicate: [Other] }',
        '      type: object',
        '      properties: { name: { type: string } }',
        '',
      ].join('\n'),
    );
    const { definitions, diagnostics } = await resolveModels('      {}\n', specPath);

    expect(definitions.map(({ name, excludedTargets }) => [name, excludedTargets])).toEqual([
      ['Odd', []],
    ]);
    expect(diagnostics.map(({ code, location }) => [code, location.spec?.jsonPointer])).toEqual([
      ['Model/NotFound', '/components/schemas/Odd/x-stainless-model'],
      ['Model/XStainlessInvalidSyntax', '/components/schemas/Bad/x-stainless-model/skip'],
      ['Config/UndocumentedKey', '/components/schemas/Odd/x-stainless-model/colour'],
    ]);
  });

  it('reads x-stainless-model in the order the spec writes the schemas, integer-like names included', async () => {
    const specPath = join(temporaryDirectory, 'x-stainless-model-order.yaml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: Model API, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        "    '20':",
        '      x-stainless-model: accounts.second',
        '      type: object',
        '      properties: { id: { type: string } }',
        "    '10':",
        '      x-stainless-model: accounts.first',
        '      type: object',
        '      properties: { name: { type: string } }',
        '',
      ].join('\n'),
    );
    const { definitions } = await resolveModels('      {}\n', specPath);

    expect(definitions.map(({ name }) => name)).toEqual(['Second', 'First']);
  });
});

describe('ModelDefinitionService: nullable components (M7 parity round 5)', () => {
  it('task ants5: a nullable component used only as properties is declared without null, and each property takes it', async () => {
    const specPath = join(temporaryDirectory, 'nullable-components.yml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: t, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    IterationsUsage:',
        '      anyOf:',
        '        - type: array',
        '          items: { type: string }',
        '        - type: "null"',
        '    GpuStatus:',
        '      type: object',
        '      nullable: true',
        '      properties: { mode: { type: string } }',
        '    Usage:',
        '      type: object',
        '      required: [iterations]',
        '      properties:',
        "        iterations: { $ref: '#/components/schemas/IterationsUsage' }",
        "        gpu: { $ref: '#/components/schemas/GpuStatus' }",
        '',
      ].join('\n'),
    );

    const { definitions } = await resolveModels(
      '      iterations_usage: IterationsUsage\n      gpu_status: GpuStatus\n      usage: Usage\n',
      specPath,
      '',
      true,
    );

    const byName = new Map(definitions.map((definition) => [definition.name, definition]));
    expect(byName.get('IterationsUsage')?.nonObjectType).toMatchObject({
      kind: TypeReferenceKind.array,
      isNullable: false,
    });
    expect(byName.get('Usage')?.properties.map(({ wireName, type }) => [wireName, type])).toEqual([
      [
        'iterations',
        {
          kind: TypeReferenceKind.model,
          name: 'IterationsUsage',
          isNullable: true,
          isEmptyObject: false,
        },
      ],
      [
        'gpu',
        {
          kind: TypeReferenceKind.model,
          name: 'GPUStatus',
          isNullable: true,
          isEmptyObject: false,
        },
      ],
    ]);
  });
  it('fix round 2: a nullable component with any use other than a property keeps its null on the declaration, and its property does not double it', async () => {
    const specPath = join(temporaryDirectory, 'mixed-nullable-component.yml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: t, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Tags:',
        '      anyOf:',
        '        - type: array',
        '          items: { type: string }',
        '        - type: "null"',
        '    Record:',
        '      type: object',
        '      properties:',
        "        tags: { $ref: '#/components/schemas/Tags' }",
        "        history: { type: array, items: { $ref: '#/components/schemas/Tags' } }",
        '',
      ].join('\n'),
    );

    const { definitions } = await resolveModels(
      '      tags: Tags\n      record: Record\n',
      specPath,
      '',
      true,
    );

    const byName = new Map(definitions.map((definition) => [definition.name, definition]));
    expect(byName.get('Tags')?.nonObjectType).toMatchObject({
      kind: TypeReferenceKind.array,
      isNullable: true,
    });
    expect(byName.get('Record')?.properties.map(({ wireName, type }) => [wireName, type])).toEqual([
      [
        'tags',
        { kind: TypeReferenceKind.model, name: 'Tags', isNullable: false, isEmptyObject: false },
      ],
      [
        'history',
        expect.objectContaining({
          kind: TypeReferenceKind.array,
          items: {
            kind: TypeReferenceKind.model,
            name: 'Tags',
            isNullable: false,
            isEmptyObject: false,
          },
        }),
      ],
    ]);
  });
  it('fix round 3: a property or a component named properties does not make its items a property use', async () => {
    const specPath = join(temporaryDirectory, 'properties-named-properties.yml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: t, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Tags:',
        '      anyOf:',
        '        - type: array',
        '          items: { type: string }',
        '        - type: "null"',
        '    Labels:',
        '      anyOf:',
        '        - type: array',
        '          items: { type: string }',
        '        - type: "null"',
        '    Foo:',
        '      type: object',
        '      properties:',
        "        properties: { type: array, items: { $ref: '#/components/schemas/Tags' } }",
        '    properties:',
        '      type: array',
        "      items: { $ref: '#/components/schemas/Labels' }",
        '',
      ].join('\n'),
    );

    const { definitions } = await resolveModels(
      '      tags: Tags\n      labels: Labels\n      foo: Foo\n',
      specPath,
      '',
      true,
    );

    const byName = new Map(definitions.map((definition) => [definition.name, definition]));
    expect(byName.get('Tags')?.nonObjectType).toMatchObject({ isNullable: true });
    expect(byName.get('Labels')?.nonObjectType).toMatchObject({ isNullable: true });
    expect(byName.get('Foo')?.properties[0]?.type).toMatchObject({
      kind: TypeReferenceKind.array,
      items: { kind: TypeReferenceKind.model, name: 'Tags', isNullable: false },
    });
  });
  it('fix round 3: a nullable model that also covers deduplicate entries keeps its null on the declaration', async () => {
    const specPath = join(temporaryDirectory, 'deduplicated-nullable-component.yml');
    writeFileSync(
      specPath,
      [
        'openapi: 3.0.3',
        'info: { title: t, version: 1.0.0 }',
        'paths: {}',
        'components:',
        '  schemas:',
        '    Tags:',
        '      anyOf:',
        '        - type: array',
        '          items: { type: string }',
        '        - type: "null"',
        '    LegacyTags:',
        '      anyOf:',
        '        - type: array',
        '          items: { type: string }',
        '        - type: "null"',
        '    Foo:',
        '      type: object',
        '      properties:',
        "        tags: { $ref: '#/components/schemas/Tags' }",
        '',
      ].join('\n'),
    );

    const { definitions } = await resolveModels(
      '      tags: { openapi_uri: Tags, deduplicate: [LegacyTags] }\n      foo: Foo\n',
      specPath,
      '',
      true,
    );

    expect(definitions.find(({ name }) => name === 'Tags')?.nonObjectType).toMatchObject({
      isNullable: true,
    });
  });
});
