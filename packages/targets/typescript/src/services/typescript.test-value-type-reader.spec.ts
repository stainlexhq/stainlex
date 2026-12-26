import {
  type IModelDefinition,
  type IModelTypeReference,
  type IPropertyModel,
  ModelWireUse,
  noValueConstraints,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { TypePosition } from '../enums/type-position.enum.js';
import {
  readTypes,
  testComposedTypeService,
  testTypePositionService,
} from './test-value.spec-support.js';

/** A string property, optionally `readOnly`. */
const property = (wireName: string, isReadOnly: boolean): IPropertyModel => ({
  wireName,
  specPointer: '',
  type: {
    kind: TypeReferenceKind.primitive,
    primitive: PrimitiveKind.string,
    format: null,
    constraints: noValueConstraints,
    isNullable: false,
    isRecursionCut: false,
  },
  isRequired: true,
  isReadOnly,
  isWriteOnly: false,
  example: null,
  description: null,
  paginationPurpose: null,
  deprecation: null,
  excludedTargets: [],
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
});

/** A declared object model of the properties given, with a params model when one is named. */
const model = (name: string, paramsModelName: string | null): IModelDefinition => ({
  properties: [property('id', true), property('label', false)],
  additionalProperties: null,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
  isClosed: false,
  namingOverrides: [],
  name,
  nameBeforeClassRename: null,
  configKeyPath: null,
  isReachedByMethod: true,
  isReachedByForcedModel: false,
  specPointer: null,
  resourcePath: [],
  isStandaloneApi: false,
  nonObjectType: null,
  description: null,
  aliasOf: null,
  deprecation: null,
  paramsModelName,
  excludedTargets: [],
  isForced: false,
  isParamsForced: false,
  keepsGoParamsName: false,
  wireUse: ModelWireUse.response,
});

describe('TypeScriptTestValueTypeReader (task 473)', () => {
  const models = [model('Card', 'CardParam'), model('CardParam', null)];
  const requestScope = testTypePositionService.buildScope(TypePosition.request, models);
  const reader = readTypes(requestScope);

  it('names a model as the TypeScript type writers do, and finds its declaration', () => {
    expect(reader.resolveModelName('Card')).toBe(
      testTypePositionService.resolveModelName('Card', requestScope),
    );
    expect(reader.resolveModelName('Card')).toBe('CardParam');
    expect(reader.findDefinition('CardParam')?.name).toBe('CardParam');
    expect(reader.findDefinition('Missing')).toBeUndefined();
  });

  it('leaves a readOnly field out of a request, and keeps it in a response', () => {
    const [id] = models[0]?.properties ?? [];
    if (id === undefined) {
      throw new Error('no id property');
    }
    expect(reader.isPropertyWritten(id)).toBe(false);
    const responseReader = readTypes(
      testTypePositionService.buildScope(TypePosition.response, models),
    );
    expect(responseReader.isPropertyWritten(id)).toBe(true);
  });

  it('reads a model’s fields in the scope its declaration writes them in', () => {
    const fieldReader = reader.resolveFieldReader('Card');
    const fieldScope = testTypePositionService.resolveFieldScope('Card', requestScope);
    expect(fieldReader.resolveModelName('Card')).toBe(
      testTypePositionService.resolveModelName('Card', fieldScope),
    );
  });

  it('resolves composed models and scalar compositions as the composed-type writer does', () => {
    const reference: IModelTypeReference = {
      kind: TypeReferenceKind.model,
      name: 'Card',
      isNullable: false,
      isEmptyObject: false,
    };
    expect(reader.resolveComposedModels([reference])).toEqual(
      testTypePositionService.resolveComposedModels([reference], requestScope),
    );
    const [card] = models;
    if (card === undefined) {
      throw new Error('no card model');
    }
    expect(reader.resolveScalarComposition(card)).toEqual(
      testComposedTypeService.resolveScalarComposition(card, requestScope),
    );
  });
});
