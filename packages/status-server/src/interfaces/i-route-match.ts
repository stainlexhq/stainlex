import type { Route } from './i-route.js';

/** The routes on one path of a request, whatever their method. */
export interface IRouteMatch {
  /** The routes with this path, one for each method. */
  routes: readonly Route[];
  /** The values of the `<name>` parts of the path, decoded. */
  parameters: ReadonlyMap<string, string>;
}
