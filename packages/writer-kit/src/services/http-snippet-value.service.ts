import {
  type IParameterModel,
  type IReadmeExampleModel,
  type ISdkModel,
  isSpreadBody,
  listComposedBodyFieldNames,
  listSpreadBodyFieldNames,
  ParameterLocation,
} from '@stainlex/sdk-model';

import { TestValueKind } from '../enums/test-value-kind.enum.js';
import { toRequiredValueCause } from '../constants/omitted-snippet-cause.constant.js';
import type { IHttpSnippetValue } from '../interfaces/i-http-snippet-value.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { ITestValueContext } from '../interfaces/i-test-value-context.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { SnippetValueService } from './snippet-value.service.js';
import { WireNameTestValueTypeReader } from './wire-name.test-value-type-reader.js';

/** The value that asks a dual-mode method for its stream. */
const streamValue: TestValue = { kind: TestValueKind.scalar, value: true };

/** A file value, the one every upload sends. */
const fileValue: TestValue = { kind: TestValueKind.file };

/** Why a method has no snippet when a required value is simply not there. */
const noValueCause = 'a required value has no example and none can be derived';

/**
 * Finds the values an HTTP snippet sends, curl's and PowerShell's alike, by wire name (F36, tasks
 * 716 and 1571).
 *
 * @remarks
 * The method's README example, its `file_param` sent as the upload file; else each required
 * parameter's value derived as the generated tests derive it (`WireNameTestValueTypeReader`).
 */
export class HttpSnippetValueService {
  /**
   * @param snippetValueService - finds the README example, or derives a value.
   */
  constructor(private readonly snippetValueService: SnippetValueService) {}

  /**
   * Resolves the values: the README example's, else each required parameter's derived value.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @returns the values in parameter order, or, when a required value cannot be sent, why
   *   (`toRequiredValueCause`).
   */
  resolveValues(model: ISdkModel, located: ILocatedResourceMethod): IHttpSnippetValue[] | string {
    const { snippetValueService } = this;
    const example = snippetValueService.findReadmeExample(model, located);
    if (example !== undefined) {
      return this.readExampleValues(model, located, example);
    }
    const context = snippetValueService.buildValueContext(
      model,
      located,
      new WireNameTestValueTypeReader(model),
    );
    const values: IHttpSnippetValue[] = [];
    for (const parameter of snippetValueService.listRequiredParameters(located.method, null)) {
      const value = this.deriveValue(parameter, context);
      if (typeof value === 'string') {
        return value;
      }
      values.push({ parameter, value });
    }
    const composed = snippetValueService.deriveComposedEntries(located.method, context);
    return [
      ...values,
      ...composed.map(({ wireName, value }) => ({
        parameter: { wireName, location: ParameterLocation.body },
        value,
      })),
    ];
  }

  /** Derives a required parameter's value, or says why there is none. */
  private deriveValue(parameter: IParameterModel, context: ITestValueContext): TestValue | string {
    const entries = this.snippetValueService.deriveEntries(parameter, context, false);
    return Array.isArray(entries)
      ? (entries[0]?.value ?? noValueCause)
      : toRequiredValueCause(entries.reason);
  }

  /**
   * Reads a README example's values by wire name, a spread body's variant fields as its body, the fields
   * of the models the body composes, and the two values the README sections supply themselves: its `file_param` as the upload file, and a
   * required stream discriminator as `true`.
   *
   * @returns the values in parameter order, or why there are none when the example leaves out any other
   *   required value, which the SDK model never lets through (`ReadmeExample/MissingParam`).
   */
  private readExampleValues(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel,
  ): IHttpSnippetValue[] | string {
    const { method } = located;
    const gaps = this.snippetValueService.listExampleGaps(located, example, null);
    const discriminator = method.streaming?.paramDiscriminator;
    const isSupplied = ({ wireName }: IParameterModel): boolean =>
      wireName === example.fileParam || wireName === discriminator;
    if (!gaps.every(isSupplied)) {
      return noValueCause;
    }
    const values = method.parameters.flatMap((parameter): IHttpSnippetValue[] => {
      if (gaps.includes(parameter)) {
        const isFile = parameter.wireName === example.fileParam;
        return [{ parameter, value: isFile ? fileValue : streamValue }];
      }
      const wireNames = isSpreadBody(method, parameter) ? listSpreadBodyFieldNames(method) : null;
      const value = wireNames === null ? example.params[parameter.wireName] : example.params;
      if (value === undefined) {
        return [];
      }
      const testValue = this.snippetValueService.toTestValue(value);
      return [{ parameter, value: this.keepEntries(testValue, wireNames) }];
    });
    const composedValues = listComposedBodyFieldNames(method, model.models).flatMap(
      (wireName): IHttpSnippetValue[] => {
        const parameter = { wireName, location: ParameterLocation.body };
        if (wireName === example.fileParam) {
          return [{ parameter, value: fileValue }];
        }
        const value = example.params[wireName];
        return value === undefined
          ? []
          : [{ parameter, value: this.snippetValueService.toTestValue(value) }];
      },
    );
    return [...values, ...composedValues];
  }

  /**
   * Keeps only the named entries of an object value: a spread body's variant fields out of a README
   * example's params.
   *
   * @param value - the value.
   * @param wireNames - the entries kept, or `null` to keep the value whole.
   */
  private keepEntries(value: TestValue, wireNames: readonly string[] | null): TestValue {
    return wireNames === null || value.kind !== TestValueKind.object
      ? value
      : { ...value, entries: value.entries.filter(({ wireName }) => wireNames.includes(wireName)) };
  }
}
