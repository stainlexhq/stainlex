import { ArrayFormat } from '../enums/array-format.enum.js';
import { NestedFormat } from '../enums/nested-format.enum.js';
import type { IQueryStyleSent } from '../interfaces/i-query-style-sent.js';

/**
 * Appended to the fix of an array declaration under a format other than `repeat`: Stainless's
 * per-parameter array format is UNCONFIRMED (U-17), so `explode: true` cannot be honoured on one
 * parameter, and only the SDK-wide format sends every array as one pair per item.
 */
const repeatArrayFix =
  'If you meant explode: true, set query_settings.array_format: repeat to send every array as one pair per item (it applies to all array parameters, not one alone).';

/** What the SDK sends for an array, by `query_settings.array_format` (F19 contract 1). */
export const arrayStyleSentByFormat: ReadonlyMap<ArrayFormat, IQueryStyleSent> = new Map([
  [
    ArrayFormat.comma,
    {
      style: 'form',
      explode: false,
      description: 'the array is sent comma separated ({name}=a,b)',
      fix: `Use style: form with explode: false, or leave style and explode out. ${repeatArrayFix}`,
    },
  ],
  [
    ArrayFormat.repeat,
    {
      style: 'form',
      explode: true,
      description: 'the array is sent as one pair per item ({name}=a&{name}=b)',
      fix: 'Use style: form with explode: true, or leave style and explode out.',
    },
  ],
  [
    ArrayFormat.indices,
    {
      style: null,
      explode: null,
      description: 'the array is sent with an index in each key ({name}[0]=a&{name}[1]=b)',
      fix: `Leave style and explode out: no OpenAPI style describes array_format: indices. ${repeatArrayFix}`,
    },
  ],
  [
    ArrayFormat.brackets,
    {
      style: null,
      explode: null,
      description: 'the array is sent with [] after each key ({name}[]=a&{name}[]=b)',
      fix: `Leave style and explode out: no OpenAPI style describes array_format: brackets. ${repeatArrayFix}`,
    },
  ],
]);

/** What the SDK sends for an object, by `query_settings.nested_format` (F19 contract 2). */
export const objectStyleSentByFormat: ReadonlyMap<NestedFormat, IQueryStyleSent> = new Map([
  [
    NestedFormat.brackets,
    {
      style: 'deepObject',
      explode: true,
      description: 'the object is sent as one bracketed key per member ({name}[key]=value)',
      fix: 'Use style: deepObject with explode: true, or leave style and explode out.',
    },
  ],
  [
    NestedFormat.dots,
    {
      style: null,
      explode: null,
      description: 'the object is sent as one dotted key per member ({name}.key=value)',
      fix: 'Leave style and explode out: no OpenAPI style describes nested_format: dots.',
    },
  ],
]);

/** What the SDK sends for a value that is neither an array nor an object, whatever the format. */
export const scalarStyleSent: IQueryStyleSent = {
  style: 'form',
  explode: null,
  description: 'the value is sent as a plain {name}=value pair',
  fix: 'Leave style and explode out.',
};

/**
 * The styles read as exploded when a parameter writes no `explode`: `form`, whose OpenAPI default is
 * `explode: true`, and `deepObject`.
 *
 * @remarks
 * Per OpenAPI, `explode` defaults to `false` for every style but `form`, and `deepObject` is
 * defined only with `explode: true`, so a `deepObject` with no `explode` is undefined there. Reading
 * it as exploded is stainlex's leniency, because the only form OpenAPI defines is the exploded one;
 * whether Stainless reads `style` at all is UNCONFIRMED (Q22, D38).
 */
export const explodedByDefaultStyles: ReadonlySet<string> = new Set(['form', 'deepObject']);

/** The `style` OpenAPI gives a parameter that declares none, by the location it travels in. */
export const defaultStyleByLocation: ReadonlyMap<string, string> = new Map([
  ['query', 'form'],
  ['cookie', 'form'],
  ['path', 'simple'],
  ['header', 'simple'],
]);
