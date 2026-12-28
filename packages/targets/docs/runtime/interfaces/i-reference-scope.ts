import type { IDocsSdkJson } from './i-docs-sdk-json.js';
import type { IModelLocation } from './i-model-location.js';

/** What the parts of a reference page need to look things up and to link: one per rendered page. */
export interface IReferenceScope {
  /** The SDK document. */
  readonly sdk: IDocsSdkJson;
  /** The page's language. */
  readonly language: string;
  /** Where the reference lives. */
  readonly basePath: string;
  /** Where each model is shown, by its `stainlessPath`. */
  readonly modelLocations: ReadonlyMap<string, IModelLocation>;
  /** Turns a page's path from the site root into its link. */
  readonly toHref: (path: string) => string;
}
