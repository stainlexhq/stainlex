/**
 * One `api.specs[]` entry of `generators.yml`
 * (https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml, retrieved 2026-12-24).
 */
export interface IFernGeneratorsSpec {
  /** `openapi`: a local path, or `null` when the entry holds no OpenAPI spec or holds a `git` object. */
  openapi: string | null;
  /** Whether `openapi` was a `git` object (`repo`, `ref`, `path`), which is not a local file. */
  isOpenapiRemote: boolean;
  /** The first of `asyncapi`, `proto`, `openrpc` and `conjure` the entry names, else `null`. */
  unsupportedKey: string | null;
  /** `overlays`: one OpenAPI Overlay file. */
  overlays: readonly string[];
  /** `overrides`: one override file, or several applied in order. */
  overrides: readonly string[];
}
