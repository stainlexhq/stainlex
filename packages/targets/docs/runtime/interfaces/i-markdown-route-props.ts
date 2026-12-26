import type { IReferenceRoute } from './i-reference-route.js';

/** What `getStaticPaths` gives the route of a Markdown twin; `<base>.md` has none. */
export interface IMarkdownRouteProps extends Record<string, unknown> {
  /** The page. */
  readonly route?: IReferenceRoute;
}
