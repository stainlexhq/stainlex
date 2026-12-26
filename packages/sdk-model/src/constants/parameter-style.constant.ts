import type { IJsonObject } from '@stainlex/config';

/** OpenAPI's default style of a query or cookie parameter, and the one style that is exploded by default. */
const formStyle = 'form';

/** The places whose parameters are written in the form style by default; the others are in `simple`. */
const formPlaces: readonly string[] = ['query', 'cookie'];

/**
 * Describes how a parameter's list or object is written into the request, when that is not OpenAPI's default way.
 *
 * @param parameter - the Parameter Object, as the spec has it.
 * @returns the keywords, such as `style: form, explode: false`; `null` for the default way of its place, and for a
 *   parameter written with `content`, which has no style.
 */
export function describeParameterStyle(parameter: IJsonObject): string | null {
  const { in: place, content, style: writtenStyle, explode: writtenExplode } = parameter;
  const defaultStyle =
    typeof place === 'string' && formPlaces.includes(place) ? formStyle : 'simple';
  const style = typeof writtenStyle === 'string' ? writtenStyle : defaultStyle;
  const isExploded = typeof writtenExplode === 'boolean' ? writtenExplode : style === formStyle;
  const isDefault = style === defaultStyle && isExploded === (defaultStyle === formStyle);
  return content !== undefined || isDefault
    ? null
    : `style: ${style}, explode: ${String(isExploded)}`;
}
