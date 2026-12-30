import type { RouteScope } from '../enums/route-scope.enum.js';

/** The API key that came with a request (F50, design appendix §D). */
export interface IApiKeyCaller {
  /** `apiToken.id`, which the change log names; never the key. */
  id: string;
  /** What the key is for, in its maker's words. */
  name: string;
  /** What the key may do; each scope holds the one before it. */
  scope: RouteScope.read | RouteScope.write | RouteScope.admin;
}
