import { ParameterLocation } from '@stainlex/sdk-model';

import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { IHttpSnippetValue } from '../interfaces/i-http-snippet-value.js';

/**
 * Builds the URL an HTTP snippet requests, before a credential read in its query (F36).
 *
 * @param baseUrl - the default environment's base URL.
 * @param path - the method's path template.
 * @param values - the values, whose path and query ones the URL carries.
 * @returns the base URL, the path with its values filled and the query, unquoted; `null` when a
 *   path value cannot be written.
 */
export function buildSnippetUrl(
  baseUrl: string,
  path: string,
  values: readonly IHttpSnippetValue[],
): string | null {
  const filledPath = fillPath(path, values);
  if (filledPath === null) {
    return null;
  }
  const queryPairs = listQueryPairs(values);
  const query = queryPairs.length === 0 ? '' : `?${queryPairs.join('&')}`;
  let baseLength = baseUrl.length;
  while (baseUrl[baseLength - 1] === '/') {
    baseLength -= 1;
  }
  return `${baseUrl.slice(0, baseLength)}${filledPath}${query}`;
}

/**
 * Joins a credential read in the query to a URL: the text before its value.
 *
 * @param url - the URL so far, from `buildSnippetUrl`.
 * @param name - the query parameter's name.
 * @returns `?name=`, or `&name=` after a query.
 */
export function toQueryPrefix(url: string, name: string): string {
  return `${url.includes('?') ? '&' : '?'}${name}=`;
}

/**
 * Fills a path's `{name}` templates with their values, URL-encoded.
 *
 * @returns the path, or `null` when a path value is not a scalar, or is `null`.
 */
function fillPath(path: string, values: readonly IHttpSnippetValue[]): string | null {
  let filled = path;
  for (const { parameter, value } of values) {
    if (parameter.location !== ParameterLocation.path) {
      continue;
    }
    if (value.kind !== TestValueKind.scalar || value.value === null) {
      return null;
    }
    const text = encodeURIComponent(String(value.value));
    filled = filled.replaceAll(`{${parameter.wireName}}`, text);
  }
  return filled;
}

/** The query's `name=value` pairs, URL-encoded, a list's items repeating the name; `null` is not sent. */
function listQueryPairs(values: readonly IHttpSnippetValue[]): string[] {
  return values
    .filter(({ parameter }) => parameter.location === ParameterLocation.query)
    .flatMap(({ parameter, value }) => {
      const items = value.kind === TestValueKind.list ? value.items : [value];
      return items.flatMap((item) =>
        item.kind === TestValueKind.scalar && item.value !== null
          ? [`${encodeURIComponent(parameter.wireName)}=${encodeURIComponent(String(item.value))}`]
          : [],
      );
    });
}
