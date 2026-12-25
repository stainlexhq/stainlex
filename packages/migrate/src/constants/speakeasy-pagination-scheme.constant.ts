import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

import type { ISpeakeasyOutputField } from '../interfaces/i-speakeasy-output-field.js';
import type { ISpeakeasyPaginationParts } from '../interfaces/i-speakeasy-pagination-parts.js';
import type { ISpeakeasyPaginationShape } from '../interfaces/i-speakeasy-pagination-shape.js';
import type { ISpeakeasyPaginationScheme } from '../interfaces/i-speakeasy-pagination-scheme.js';

/** The Stainless key that tags a request param or response field with its pagination role (F13). */
const propertyTag = 'x-stainless-pagination-property';

/**
 * Speakeasy's pagination inputs and the Stainless scheme each becomes (reference:
 * https://www.speakeasy.com/docs/sdks/customize/runtime/pagination, retrieved 2026-12-26; purposes
 * from the Stainless pagination docs). The request param types are UNCONFIRMED: the Speakeasy value
 * names the param, not its type.
 */
const inputShapes: readonly ISpeakeasyPaginationShape[] = [
  {
    schemeType: 'page_number',
    inputType: 'page',
    inputPurpose: 'page_number_param',
    paramSchemaType: 'integer',
  },
  {
    schemeType: 'offset',
    inputType: 'offset',
    inputPurpose: 'offset_count_param',
    paramSchemaType: 'integer',
  },
  {
    schemeType: 'cursor',
    inputType: 'cursor',
    inputPurpose: 'next_cursor_param',
    paramSchemaType: 'string',
  },
];

/** The outputs that become a response field with a role, by output name. */
const outputPurposes: ReadonlyMap<string, string> = new Map([
  ['numPages', 'total_page_count_field'],
  ['nextCursor', 'next_cursor_field'],
  ['nextUrl', 'cursor_url_field'],
]);

/** The schema type of each output's response field; UNCONFIRMED, since Speakeasy names the path, not the type. */
const outputTypes: ReadonlyMap<string, string> = new Map([['numPages', 'integer']]);

/**
 * Maps one `x-speakeasy-pagination` value to a pagination scheme.
 *
 * @param value - the extension's value.
 * @returns the scheme, or the reason it cannot map, ending without a full stop.
 * @remarks
 * - Only a `$` or one-property `$.name` JSONPath maps: how deep stainlex's `response` paths go is
 *   UNCONFIRMED, so a deeper output is reported, not guessed.
 * - A `limit` input is not carried: whether it is Stainless's `max_per_page` is not shown.
 * - `results` is required, because a scheme must name the items field; `numPages` alone does not.
 */
export function toPaginationScheme(value: JsonValue): ISpeakeasyPaginationScheme | string {
  if (!isJsonObject(value) || typeof value.type !== 'string') {
    return 'the value has no `type`';
  }
  const inputs = (isJsonArray(value.inputs) ? value.inputs : []).filter(
    (input): input is IJsonObject => isJsonObject(input),
  );
  const outputs = isJsonObject(value.outputs) ? value.outputs : {};
  const results = toFieldName(outputs.results);
  if (results === null) {
    return 'it has no `results` output that is a top-level property, so the items cannot be located';
  }
  const parts = value.type === 'url' ? toUrlParts(outputs) : toInputParts(inputs, outputs);
  if (typeof parts === 'string') {
    return parts;
  }
  return toScheme(
    parts,
    results,
    inputs.some((input) => input.type === 'limit'),
  );
}

/** The scheme made of its parts and the items field, named after its shape. */
function toScheme(
  parts: ISpeakeasyPaginationParts,
  results: ISpeakeasyOutputField,
  hasLimit: boolean,
): ISpeakeasyPaginationScheme {
  const response: IJsonObject = {
    [results.name]: {
      type: 'array',
      [propertyTag]: {
        purpose: 'items',
        ...(results.isTopLevel ? { is_top_level_array: true } : {}),
      },
    },
    ...parts.response,
  };
  const name =
    `speakeasy_${parts.schemeType}_${[...Object.keys(parts.request), ...Object.keys(response)].join('_')}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_');
  const scheme: IJsonObject = {
    name,
    type: parts.schemeType,
    request: parts.request,
    response,
    ...(parts.isBody ? { param_location: 'body' } : {}),
  };
  return { name, scheme, notCarried: hasLimit ? ['its `limit` input'] : [] };
}

/** An output JSONPath as a property name: `$.name` is `name`; `$` is the top-level array. */
function toFieldName(path: JsonValue | undefined): ISpeakeasyOutputField | null {
  if (path === '$') {
    return { name: 'items', isTopLevel: true };
  }
  const match = typeof path === 'string' ? /^\$\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(path) : null;
  return match?.[1] === undefined ? null : { name: match[1], isTopLevel: false };
}

/** The request and response of an `offsetLimit` or `cursor` scheme, or why it cannot map. */
function toInputParts(
  inputs: readonly IJsonObject[],
  outputs: IJsonObject,
): ISpeakeasyPaginationParts | string {
  const shape = inputShapes.find(({ inputType }) =>
    inputs.some((input) => input.type === inputType),
  );
  const input = inputs.find((candidate) => candidate.type === shape?.inputType);
  if (shape === undefined || input === undefined || typeof input.name !== 'string') {
    return 'it has no `page`, `offset` or `cursor` input';
  }
  const response = toOutputFields(
    outputs,
    shape.schemeType === 'cursor' ? ['nextCursor'] : [],
    shape.schemeType === 'cursor' ? [] : ['numPages'],
  );
  if (typeof response === 'string') {
    return response;
  }
  return {
    schemeType: shape.schemeType,
    request: {
      [input.name]: { type: shape.paramSchemaType, [propertyTag]: { purpose: shape.inputPurpose } },
    },
    response,
    isBody: input.in === 'requestBody',
  };
}

/** The request and response of a `url` scheme, or why it cannot map. */
function toUrlParts(outputs: IJsonObject): ISpeakeasyPaginationParts | string {
  const response = toOutputFields(outputs, ['nextUrl'], []);
  return typeof response === 'string'
    ? response
    : { schemeType: 'cursor_url', request: {}, response, isBody: false };
}

/** One response field per named output; a required one that is missing, or any deep path, is a reason. */
function toOutputFields(
  outputs: IJsonObject,
  required: readonly string[],
  optional: readonly string[],
): IJsonObject | string {
  const entries: Array<readonly [string, JsonValue]> = [];
  for (const name of [...required, ...optional]) {
    if (outputs[name] === undefined && !required.includes(name)) {
      continue;
    }
    const field = toFieldName(outputs[name]);
    if (field === null || field.isTopLevel) {
      return `its \`${name}\` output is missing or is not a top-level property`;
    }
    entries.push([
      field.name,
      {
        type: outputTypes.get(name) ?? 'string',
        [propertyTag]: { purpose: outputPurposes.get(name) ?? '' },
      },
    ]);
  }
  return Object.fromEntries(entries);
}
