import { StainlexError } from '../../core/error';

/**
 * How a query string encodes arrays and nested objects: the SDK's `query_settings.array_format` and
 * `nested_format`.
 */
export type QueryFormat = {
  arrayFormat: 'comma' | 'repeat' | 'indices' | 'brackets';
  nestedFormat: 'brackets' | 'dots';
};

/**
 * The query format of this SDK's settings. No query parameter of this API holds an array or an object,
 * so `stringifyQuery` has no use for it.
 */
export const queryFormat: QueryFormat = {
  arrayFormat: /* @stainlex-slot queryArrayFormat */ 'comma',
  nestedFormat: /* @stainlex-slot queryNestedFormat */ 'brackets',
};

/**
 * Encodes a request's query as a query string, without the leading `?`.
 *
 * Each pair is `encodeURIComponent(key)=encodeURIComponent(value)`, joined by `&` in key order, so a
 * space is `%20`. `undefined` sends nothing and `null` is sent empty (`key=`). Every other value must be
 * a string, a number or a boolean, as every query parameter of this API is: an array, an object or a
 * date throws rather than being sent in a form the API does not document.
 *
 * @param query - the query.
 * @param _format - not used; taken so that every SDK's client calls its encoder in one way.
 */
export const stringifyQuery = (query: object, _format?: QueryFormat): string => {
  const entries: Array<[string, unknown]> = Object.entries(query);
  return entries
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(encodeScalar(name, value))}`)
    .join('&');
};

/** Encodes a string, number or boolean as its text, and `null` as empty; any other type is refused. */
const encodeScalar = (name: string, value: unknown): string => {
  if (value === null) {
    return '';
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  throw new StainlexError(
    // The first words are those of older SDKs, for code and tests that look for them.
    `Cannot stringify type ${typeof value}: the query parameter ${name} takes a string, number, boolean or null. Write the value as a string first.`,
  );
};
