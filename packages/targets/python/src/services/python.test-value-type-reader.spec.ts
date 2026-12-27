import {
  type IModelDefinition,
  type IPropertyModel,
  ModelWireUse,
  noValueConstraints,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { ITestValueTypeReader } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { toModelReference } from './python-fixture.spec-support.js';
import { PythonTestValueTypeReader } from './python.test-value-type-reader.js';

/** A required string property, optionally `readOnly` or excluded from targets. */
const property = (
  wireName: string,
  isReadOnly: boolean,
  excludedTargets: readonly string[] = [],
): IPropertyModel => ({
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
  excludedTargets,
  terraform: null,
  defaultValue: null,
  cliDataAliases: [],
});

/** A declared object model with a `param_model` counterpart named. */
const card: IModelDefinition = {
  properties: [property('id', true), property('label', false)],
  additionalProperties: null,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
  isClosed: false,
  namingOverrides: [],
  name: 'Card',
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
  paramsModelName: 'CardInput',
  excludedTargets: [],
  isForced: false,
  isParamsForced: false,
  keepsGoParamsName: false,
  wireUse: ModelWireUse.both,
};

describe('PythonTestValueTypeReader (task 474)', () => {
  const reader: ITestValueTypeReader = new PythonTestValueTypeReader(new Map([['Card', card]]));

  it('names a model as its params twin is written, from its own definition, readOnly fields left out', () => {
    expect(reader.resolveModelName('Card')).toBe('Card');
    expect(reader.findDefinition('Card')?.properties.map(({ wireName }) => wireName)).toEqual([
      'label',
    ]);
    expect(reader.findDefinition('Card')).toBe(reader.findDefinition('Card'));
    expect(reader.findDefinition('CardInput')).toBeUndefined();
    expect(reader.resolveFieldReader('Card')).toBe(reader);
  });

  it('writes the fields a params TypedDict declares: no readOnly one, none excluded from Python', () => {
    expect(reader.isPropertyWritten(property('label', false))).toBe(true);
    expect(reader.isPropertyWritten(property('id', true))).toBe(false);
    expect(reader.isPropertyWritten(property('label', false, ['python']))).toBe(false);
    expect(reader.isPropertyWritten(property('label', false, ['go']))).toBe(true);
  });

  it('reads composed models under their own names, and decides no composition of scalars', () => {
    const composed = [toModelReference('Card')];

    expect(reader.resolveComposedModels(composed)).toEqual(composed);
    expect(
      reader.resolveScalarComposition({
        properties: [],
        additionalProperties: null,
        composedModels: composed,
        unmergedTypes: [],
        objectConstraints: null,
        isClosed: false,
      }),
    ).toBeNull();
  });
});
