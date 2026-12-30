import { TypeReferenceKind } from '@stainlex/sdk-model';
import { type TestValue, type TestValueDeriverService, TestValueKind } from '@stainlex/writer-kit';

import { isZeroStructLiteral } from '../constants/go-sample-literal.constant.js';
import { listStructFields } from '../constants/go-sample-owner.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSamplePosition } from '../interfaces/i-go-sample-position.js';
import type { GoNamedValueService } from './go-named-value.service.js';
import { toRequiredValueContext } from './go-sample.test-value-type-reader.js';

/** Why a call cannot send a required object, worded to follow `is`. */
export const unsentObjectReason = 'an object of zero values alone, which the SDK does not send';

/**
 * Sees to it that a call sends each required object: a v2 params struct is `omitzero`
 * (`runtime/v2/internal/encoding/json/encode.go`), so one whose every field holds Go's zero value, as an object with
 * optional fields alone or with a number `0`, is not in the request, which the API then refuses.
 */
export class GoSentObjectService {
  /**
   * @param goNamedValueService - finds the model of a field.
   * @param testValueDeriverService - derives the value of the field added.
   */
  constructor(
    private readonly goNamedValueService: GoNamedValueService,
    private readonly testValueDeriverService: TestValueDeriverService,
  ) {}

  /**
   * Whether the SDK sends a field, or need not: v1 marks each field it sets, and a body held whole is no field.
   *
   * @param position - the field and the SDK.
   * @param text - the literal of its value.
   * @returns whether the literal can stay as it is.
   */
  isSent({ context, field }: IGoSamplePosition, text: string): boolean {
    const isOmittable =
      context.namingContext.surface === GoSurface.v2 &&
      field.isRequired &&
      field.isWholeBody !== true;
    return !isOmittable || !isZeroStructLiteral(text);
  }

  /**
   * Lists an object's value with one more of its fields set, for each field that has a value and is not set.
   *
   * @param position - the field that holds the object, and the SDK.
   * @param value - the object's value.
   * @returns the values, in the struct's order.
   */
  listFilledValues(position: IGoSamplePosition, value: TestValue): TestValue[] {
    const { context, field } = position;
    const entries = value.kind === TestValueKind.object ? value.entries : [];
    const inlineProperties =
      field.type.kind === TypeReferenceKind.object ? field.type.properties : [];
    const properties = this.goNamedValueService.findModel(position)?.properties ?? inlineProperties;
    return listStructFields(properties, context)
      .filter(({ wireName }) => !entries.some((entry) => entry.wireName === wireName))
      .flatMap(({ wireName, type, example }) => {
        const { result } = this.testValueDeriverService.derivePrunedValue(
          type,
          wireName,
          toRequiredValueContext(context.model),
          example,
        );
        return result === null
          ? []
          : [
              {
                kind: TestValueKind.object,
                entries: [...entries, { wireName, value: result, isOptional: true }],
              },
            ];
      });
  }
}
