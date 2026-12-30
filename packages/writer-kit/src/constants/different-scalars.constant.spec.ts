import { fileURLToPath } from 'node:url';

import {
  type IArrayTypeReference,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import type { ITestValueContext } from '../interfaces/i-test-value-context.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { buildPlainContext } from '../services/test-value-deriver.spec-support.js';
import { createTestValueModule } from '../test-value.module.js';

const { testValueDeriverService } = createTestValueModule('stub');

/** A primitive with no format and no constraint. */
const toPrimitive = (primitive: PrimitiveKind): TypeReference => ({
  kind: TypeReferenceKind.primitive,
  primitive,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
});

describe('a list whose items must differ (uniqueItems)', () => {
  let context: ITestValueContext;

  beforeAll(async () => {
    const directory = new URL(
      '../../../../test/fixtures/writer-kit/test-value-deriver/',
      import.meta.url,
    );
    const model = await buildFixtureModel(fileURLToPath(directory), ['typescript']);
    context = buildPlainContext(model, true);
  });

  /** Derives a list of two or more different items. */
  const derive = (items: TypeReference, minItems: number): TestValue | null => {
    const type: IArrayTypeReference = {
      kind: TypeReferenceKind.array,
      items,
      minItems,
      maxItems: null,
      hasUniqueItems: true,
      isNullable: false,
      namingOverrides: [],
    };
    return testValueDeriverService.deriveValue(type, 'tags', context);
  };

  it('sends different texts and numbers', () => {
    expect(derive(toPrimitive(PrimitiveKind.string), 3)).toMatchObject({
      items: [{ value: 'tags' }, { value: 'tags_2' }, { value: 'tags_3' }],
    });
    expect(derive(toPrimitive(PrimitiveKind.integer), 2)).toMatchObject({
      items: [{ value: 0 }, { value: 1 }],
    });
  });

  it('has no value, with the reason, where it knows no different ones', () => {
    expect(derive(toPrimitive(PrimitiveKind.boolean), 2)).toMatchObject({
      reason: 'a list of 2 different items, which no test value is derived for',
    });
  });
});
