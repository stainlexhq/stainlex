import type { RouteScope } from '../enums/route-scope.enum.js';

/** The API key that came with a request (F50, design appendix §D). */
export interface IApiKeyCaller {
  /** The key's name, for the change log; never the key. */
  name: string;
  /** What the key may do; each scope holds the one before it. */
  scope: RouteScope.read | RouteScope.write | RouteScope.admin;
}
