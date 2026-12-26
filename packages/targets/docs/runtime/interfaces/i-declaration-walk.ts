import type { IDocsDeclaration } from './i-docs-sdk-json.js';

/** Finds the link to a model's section, or `undefined` when no page shows the model. */
export type ModelHrefResolver = (modelPath: string) => string | undefined;

/** What the walk of a declaration tree carries down. */
export interface IDeclarationWalk {
  /** The declarations of the page's language. */
  readonly declarations: Readonly<Record<string, IDocsDeclaration>>;
  /** Finds a model's link. */
  readonly resolveModelHref: ModelHrefResolver;
  /** The paths of the schemas that are no models whose fields are shown already; the walk adds to it. */
  readonly shownSchemas: Set<string>;
}
