/** The kind of a reference page. */
export type ReferencePageKind = 'overview' | 'resource' | 'method';

/**
 * One page of the API reference: what `getStaticPaths` returns for it and what the page and its Markdown twin
 * look the content up by. It carries names, never the SDK data, so the route list stays small for a large API.
 */
export interface IReferenceRoute {
  /** Which page this is. */
  readonly kind: ReferencePageKind;
  /** The language the page documents; `http` for the language-neutral page. */
  readonly language: string;
  /** The `[...slug]` parameter under the base path: `undefined` for the HTTP overview. */
  readonly slug: string | undefined;
  /** The URL path from the site root without `BASE_URL`, for example `/api/python/resources/pets`. */
  readonly path: string;
  /** The resource names from the top, for example `['accounts', 'cards']`; empty for the overview. */
  readonly resourceNames: readonly string[];
  /** The method name for a method page, else `undefined`. */
  readonly methodName: string | undefined;
}
