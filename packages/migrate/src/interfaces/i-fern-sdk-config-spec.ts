/**
 * One `source.specs[]` entry of `sdk-config.yml`
 * (https://buildwithfern.com/learn/sdks/reference/sdk-config, retrieved 2026-12-24).
 */
export interface IFernSdkConfigSpec {
  /** `type`: `openapi`, `swagger`, `postman`, `asyncapi` or `graphql`. */
  type: string | null;
  /** `path`, relative to the file; exactly one of `path` and `url` is set. */
  path: string | null;
  /** `url`: a hosted spec. */
  url: string | null;
  /** `overlays`: OpenAPI Overlay files. */
  overlays: readonly string[];
  /** `overrides`: override files, applied in order. */
  overrides: readonly string[];
}
