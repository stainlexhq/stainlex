import type { IMethodModel } from '@stainlex/sdk-model';

import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { IHttpSnippetValue } from '../interfaces/i-http-snippet-value.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import { renderJsonText } from './json-text.constant.js';

/** The file an HTTP snippet uploads (UNCONFIRMED: no source shows Stainless's placeholder path). */
export const uploadPath = '/path/to/file';

/**
 * Gathers a JSON body: the body sent whole, or an object with one entry a body field.
 *
 * @param method - the method, which names the parameter that is its whole body.
 * @param bodyValues - the values sent in the body.
 * @returns the body.
 */
export function toJsonBody(
  method: IMethodModel,
  bodyValues: readonly IHttpSnippetValue[],
): TestValue {
  const wholeBody = bodyValues.find(
    ({ parameter }) => parameter.wireName === method.bodyParameterName,
  );
  return (
    wholeBody?.value ?? {
      kind: TestValueKind.object,
      entries: bodyValues.map(({ parameter, value }) => ({
        wireName: parameter.wireName,
        value,
        isOptional: false,
      })),
    }
  );
}

/**
 * Writes a multipart part's text: a scalar as itself, any other value as its JSON on one line.
 *
 * @param value - the part's value, which is no file.
 * @returns the text, or `null` for a value with no JSON form.
 */
export function renderPartText(value: TestValue): string | null {
  return value.kind === TestValueKind.scalar
    ? String(value.value)
    : (renderJsonText(value)?.replace(/\n\s*/gu, '') ?? null);
}
