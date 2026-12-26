import {
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  ModelNamingService,
  ModelWireUse,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { TypePosition } from '../enums/type-position.enum.js';
import { ComposedTypeService } from './composed-type.service.js';
import { ScalarCompositionService } from './scalar-composition.service.js';
import { IndexSignatureService } from './index-signature.service.js';
import { LiteralTypeService } from './literal-type.service.js';
import { MethodTypeDeclarationService } from './method-type-declaration.service.js';
import { NestedTypeDeclarationService } from './nested-type-declaration.service.js';
import { SourceFileRendererService } from './source-file-renderer.service.js';
import { TypeDeclarationService } from './type-declaration.service.js';
import { TypePositionService } from './type-position.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const typePositionService = new TypePositionService(
  new TypeScriptNamingService(new ModelNamingService()),
);
const typeDeclarationService = new TypeDeclarationService({
  sourceFileRendererService: new SourceFileRendererService(),
  typeScriptNamingService: new TypeScriptNamingService(new ModelNamingService()),
  nestedTypeDeclarationService: new NestedTypeDeclarationService(new SourceFileRendererService()),
  literalTypeService: new LiteralTypeService(),
  composedTypeService: new ComposedTypeService(
    typePositionService,
    new IndexSignatureService(),
    new ScalarCompositionService(),
  ),
  indexSignatureService: new IndexSignatureService(),
  typePositionService,
});
const methodTypeDeclarationService = new MethodTypeDeclarationService(
  typeDeclarationService,
  typePositionService,
  new TypeScriptNamingService(new ModelNamingService()),
);
const text: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A reference to a declared model. */
const model = (name: string, isNullable = false): IModelTypeReference => ({
  kind: TypeReferenceKind.model,
  name,
  isNullable,
  isEmptyObject: false,
});

/** A property of a model or an object, required or not. */
const property = (wireName: string, type: TypeReference, isRequired: boolean): IPropertyModel => ({
  wireName,
  type,
  isRequired,
  description: null,
  specPointer: '',
  paginationPurpose: null,
  excludedTargets: [],
  deprecation: null,
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
  isReadOnly: false,
  isWriteOnly: false,
  example: null,
});

/** A declared object model, with the given fields and an optional params model. */
function buildModel(
  name: string,
  properties: readonly IPropertyModel[],
  paramsModelName: string | null,
): IModelDefinition {
  return {
    name,
    nameBeforeClassRename: null,
    configKeyPath: null,
    isReachedByMethod: true,
    isReachedByForcedModel: false,
    specPointer: '',
    resourcePath: ['cards'],
    isStandaloneApi: false,
    properties,
    additionalProperties: null,
    isClosed: false,
    composedModels: [],
    unmergedTypes: [],
    objectConstraints: null,
    nonObjectType: null,
    description: null,
    aliasOf: null,
    deprecation: null,
    paramsModelName,
    excludedTargets: [],
    isForced: false,
    isParamsForced: false,
    keepsGoParamsName: false,
    namingOverrides: [],
    wireUse: ModelWireUse.response,
  };
}

const models = [
  buildModel('Card', [property('number', text, true)], 'CardParam'),
  buildModel('CardParam', [property('token', text, false)], null),
  buildModel('Person', [property('name', text, true)], null),
];
const requestScope = typePositionService.buildScope(TypePosition.request, models);
/** Declared models used on both sides of the wire (TS-2), and one used in requests only. */
const bothSidedModels = [
  {
    ...buildModel(
      'Rule',
      [
        { ...property('id', text, true), isReadOnly: true },
        property('group', text, true),
        { ...property('secret', text, true), isWriteOnly: true },
      ],
      null,
    ),
    wireUse: ModelWireUse.both,
  },
  {
    ...buildModel('Badge', [property('id', text, true)], 'BadgeParams'),
    wireUse: ModelWireUse.both,
  },
  buildModel('BadgeParams', [property('id', text, true)], null),
  { ...buildModel('Label', [property('text', text, true)], null), wireUse: ModelWireUse.request },
];
const bothSidedRequestScope = typePositionService.buildScope(TypePosition.request, bothSidedModels);
const bothSidedResponseScope = typePositionService.buildScope(
  TypePosition.response,
  bothSidedModels,
);
const responseScope = typePositionService.buildScope(TypePosition.response, models);
const inlineObject: IObjectTypeReference = {
  kind: TypeReferenceKind.object,
  description: null,
  isEmptyObject: false,
  properties: [property('card', model('Card'), true)],
  additionalProperties: null,
  isClosed: false,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
  isNullable: false,
  nestedName: null,
  namingOverrides: [],
  hasArraySuffix: false,
};

describe('TypePositionService and the types written in a position (F7, F21)', () => {
  it('names the params model in a request and the model itself in a response', () => {
    expect(typePositionService.resolveModelName('Card', requestScope)).toBe('CardParam');
    expect(typePositionService.resolveModelName('Card', responseScope)).toBe('Card');
    expect(typePositionService.resolveModelName('Person', requestScope)).toBe('Person');
  });

  it('writes Card as CardParam in a request, through arrays, unions, maps and inline objects', () => {
    const union = {
      kind: TypeReferenceKind.union as const,
      variants: [
        {
          name: 'card',
          type: model('Card'),
          discriminatorValue: null,
          deprecation: null,
          reference: null,
          excludedTargets: [],
          namingOverrides: [],
        },
        {
          name: 'text',
          type: text,
          discriminatorValue: null,
          deprecation: null,
          reference: null,
          excludedTargets: [],
          namingOverrides: [],
        },
      ],
      discriminatorProperty: null,
      isExclusive: false,
      isNullable: false,
      namingOverrides: [],
    };
    const array = {
      kind: TypeReferenceKind.array as const,
      items: model('Card', true),
      minItems: null,
      maxItems: null,
      isNullable: false,
      namingOverrides: [],
    };
    const map = { ...inlineObject, properties: [], additionalProperties: model('Card') };

    expect(typeDeclarationService.renderType(model('Card'), requestScope)).toBe('CardParam');
    expect(typeDeclarationService.renderType(array, requestScope)).toBe('Array<CardParam | null>');
    expect(typeDeclarationService.renderType(union, requestScope)).toBe('CardParam | string');
    expect(typeDeclarationService.renderType(map, requestScope)).toBe('Record<string, CardParam>');
    expect(typeDeclarationService.renderType(inlineObject, requestScope)).toBe(
      '{ card: CardParam; }',
    );
  });

  it('writes Card unchanged in a response', () => {
    expect(typeDeclarationService.renderType(model('Card'), responseScope)).toBe('Card');
    expect(typeDeclarationService.renderType(inlineObject, responseScope)).toBe('{ card: Card; }');
  });

  it('lists the model a request uses as its params model, and a response uses the model', () => {
    expect(typePositionService.listModelNames(inlineObject, requestScope)).toEqual(['CardParam']);
    expect(typePositionService.listModelNames(inlineObject, responseScope)).toEqual(['Card']);
  });

  it('writes a composed part as its params model, and extends it, in a request', () => {
    const source = {
      properties: [],
      additionalProperties: null,
      isClosed: false,
      composedModels: [model('Card')],
      unmergedTypes: [],
      objectConstraints: null,
    };

    expect(typeDeclarationService.renderComposedObject(source, requestScope)).toBe('CardParam');
    expect(typeDeclarationService.renderComposedObject(source, responseScope)).toBe('Card');
    expect(
      methodTypeDeclarationService.buildParamsDeclaration(
        'CardUpdateParams',
        [],
        source.composedModels,
        requestScope,
      ),
    ).toMatchObject({ name: 'CardUpdateParams', heritage: 'CardParam' });
    expect(
      methodTypeDeclarationService.buildParamsDeclaration(
        'CardUpdateParams',
        [],
        source.composedModels,
        responseScope,
      ),
    ).toMatchObject({ heritage: 'Card' });
  });

  it('requires the params argument by the params model, not by the model', () => {
    expect(typeDeclarationService.hasRequiredComposedProperty([model('Card')], requestScope)).toBe(
      false,
    );
    expect(typeDeclarationService.hasRequiredComposedProperty([model('Card')], responseScope)).toBe(
      true,
    );
  });

  it("names a both-sided model's Param form in a request, and the model itself in a response", () => {
    expect(typePositionService.resolveModelName('Rule', bothSidedRequestScope)).toBe('RuleParam');
    expect(typePositionService.resolveModelName('Rule', bothSidedResponseScope)).toBe('Rule');
    expect(typePositionService.resolveModelName('Label', bothSidedRequestScope)).toBe('Label');
  });

  it('names a both-sided model with a params model by its params model, not its Param form', () => {
    expect(typePositionService.resolveModelName('Badge', bothSidedRequestScope)).toBe(
      'BadgeParams',
    );
    expect(bothSidedRequestScope.definitions.has('BadgeParam')).toBe(false);
  });

  it('holds a both-sided model without its writeOnly fields, as it is declared', () => {
    expect(
      bothSidedResponseScope.definitions.get('Rule')?.properties.map(({ wireName }) => wireName),
    ).toEqual(['id', 'group']);
  });

  it('holds the Param form as a request-only definition without its readOnly fields', () => {
    const param = bothSidedRequestScope.definitions.get('RuleParam');

    expect(param?.properties.map(({ wireName }) => wireName)).toEqual(['group', 'secret']);
    expect(param?.wireUse).toBe(ModelWireUse.request);
    expect(typePositionService.resolveModelName('RuleParam', bothSidedRequestScope)).toBe(
      'RuleParam',
    );
    expect(typeDeclarationService.renderType(model('Rule'), bothSidedRequestScope)).toBe(
      'RuleParam',
    );
  });
});
