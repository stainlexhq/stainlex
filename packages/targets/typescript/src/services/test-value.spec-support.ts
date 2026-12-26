import {
  type IMethodModel,
  type IPrimitiveTypeReference,
  type ISdkModel,
  type IUnionTypeReference,
  type IUnionVariantModel,
  ModelNamingService,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  createTestValueModule,
  type ITestValueContext,
  type ITestValueTypeReader,
} from '@stainlex/writer-kit';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { TypePosition } from '../enums/type-position.enum.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import { ComposedTypeService } from './composed-type.service.js';
import { IndexSignatureService } from './index-signature.service.js';
import { LiteralTypeService } from './literal-type.service.js';
import { ScalarCompositionService } from './scalar-composition.service.js';
import { TestValueService } from './test-value.service.js';
import { TypePositionService } from './type-position.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';
import { TypeScriptTestValueTypeReader } from './typescript.test-value-type-reader.js';

/** The type-position service the test-value services and the contexts share. */
export const testTypePositionService = new TypePositionService(
  new TypeScriptNamingService(new ModelNamingService()),
);

/** The composed-type service the reader of each context decides scalar compositions with. */
export const testComposedTypeService = new ComposedTypeService(
  testTypePositionService,
  new IndexSignatureService(),
  new ScalarCompositionService(),
);

/** The services a test value is derived with, and the deriver, as `typescript-type.module.ts` builds them. */
export const { parts: testValueParts, testValueDeriverService } =
  createTestValueModule(typescriptTarget);

/** The test-value writer under test. */
export const testValueService = new TestValueService(
  testValueParts,
  testValueDeriverService,
  new TypeScriptNamingService(new ModelNamingService()),
  new LiteralTypeService(),
);

/**
 * Builds the reader of a scope's types, as the endpoint test writer builds it.
 *
 * @param typeScope - the scope.
 * @returns the reader.
 */
export function readTypes(typeScope: ITypeScope): ITestValueTypeReader {
  return new TypeScriptTestValueTypeReader(
    testTypePositionService,
    testComposedTypeService,
    typeScope,
  );
}

/**
 * Builds the context a request's test value is written in, collecting no findings.
 *
 * @param model - the SDK model.
 * @param includesOptional - whether optional fields are filled.
 * @returns the context.
 */
export function buildRequestContext(
  model: ISdkModel,
  includesOptional: boolean,
): ITestValueContext {
  return {
    includesOptional,
    model,
    typeReader: readTypes(testTypePositionService.buildScope(TypePosition.request, model.models)),
    isCoerced: false,
    modelsInProgress: [],
    findings: null,
  };
}

/**
 * Finds a method of the first resource by name.
 *
 * @param model - the SDK model.
 * @param name - the method's name.
 * @returns the method.
 */
export function findMethod(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources[0]?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`${name} was not built`);
  }
  return method;
}

export const text: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};
/** A property's pointer and carried extensions, when neither matters to the test. */
export const carriedNone = {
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
};

/** A union variant of a type, when nothing else about the variant matters to the test. */
export const unionVariant = (type: TypeReference): IUnionVariantModel => ({
  name: 'Variant',
  type,
  discriminatorValue: null,
  deprecation: null,
  reference: null,
  excludedTargets: [],
  namingOverrides: [],
});

/** A union of the given types, none discriminated, when nothing else about it matters to the test. */
export const unionOf = (...types: TypeReference[]): IUnionTypeReference => ({
  kind: TypeReferenceKind.union,
  variants: types.map(unionVariant),
  discriminatorProperty: null,
  isExclusive: false,
  isNullable: false,
  namingOverrides: [],
});
