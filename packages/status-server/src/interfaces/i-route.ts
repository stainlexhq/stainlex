import type { MemberRole } from '../enums/member-role.enum.js';
import type { RouteLimit } from '../enums/route-limit.enum.js';
import type { RouteScope } from '../enums/route-scope.enum.js';
import type { IUploadLimits } from './i-request-limits.js';
import type { IApiRouteContext, IMemberRouteContext, IRouteContext } from './i-route-context.js';

/**
 * A route anyone may use, such as signing in (F50, design appendix §D).
 *
 * @remarks
 * The four kinds of route are types of their own, so that a route with no role, limit or scope, or with two that do not
 * belong together, does not compile.
 */
export interface IOpenRoute {
  /** The HTTP method; a GET also answers HEAD, and never changes anything. */
  method: 'GET' | 'POST';
  /** The path, with `<name>` for each part that varies, such as `/sign-in/<method>`. */
  path: string;
  /** Written out, so that nobody leaves it out by mistake. */
  role: 'none';
  /** Which limit counts the request. */
  limit: RouteLimit.open | RouteLimit.signIn | RouteLimit.signUp;
  /**
   * Whether nobody's requests are counted: the answer comes from memory and counting it would cost more, or, for leaving, no
   * limit may stand in the way.
   */
  isUncounted?: boolean;
  /**
   * The one other origin whose pages may read the answer, a no included: the public page, whose script sends the sign-up for
   * emails to another host. No cookie counts there, so it learns nothing that a stranger would not.
   */
  readableFrom?: string;
  /**
   * Whether a request may come from anywhere, even without an `Origin`: for leaving alone, where mail programs send the POST by
   * themselves (RFC 8058). The token in the address is the proof, and no other site knows it.
   */
  isFromAnywhere?: true;
  /** Nothing has to come with the request. */
  scope: RouteScope.none;
  /** Answers the request. It throws `RequestRefusedException` for a page that says no. */
  handle: (request: Request, context: IRouteContext) => Response | Promise<Response>;
}

/** A screen of the admin (F50, design appendix §D). */
export interface IScreenRoute {
  /** The HTTP method; a GET also answers HEAD, and never changes anything. */
  method: 'GET';
  /** The path, with `<name>` for each part that varies. */
  path: string;
  /** The least role that may open it. */
  role: MemberRole;
  /** Which limit counts the request. */
  limit: RouteLimit.read;
  /** Only a session opens a screen. */
  scope: RouteScope.session;
  /**
   * Security headers in place of the usual ones of the same name, for a page that is shown in a frame of ours. A page that
   * says no has the usual ones.
   */
  frameHeaders?: ReadonlyMap<string, string>;
  /**
   * Whether the page's script may call our own host, which the policy of every other page forbids (F50, D264). A page that
   * says no has the usual policy.
   */
  isCallingOwnHost?: true;
  /** Answers the request. It throws `RequestRefusedException` for a page that says no. */
  handle: (request: Request, context: IMemberRouteContext) => Response | Promise<Response>;
}

/** What a form of the admin posts to: its screen's own address, or `/sign-out` (F50, design appendix §D). */
export interface IScreenPostRoute {
  /** The HTTP method. */
  method: 'POST';
  /** The path, with `<name>` for each part that varies. */
  path: string;
  /** The least role that may post. */
  role: MemberRole;
  /** Which limit counts the request. */
  limit: RouteLimit.write;
  /** Only a session may post. */
  scope: RouteScope.session;
  /**
   * Whether the person must have signed in within the last hour (F50, design part 2 §9.3), as for people, keys, the export
   * of subscribers, deletion and settings. Written out on every route, so that nobody leaves it out by mistake.
   */
  isRecentSignInNeeded: boolean;
  /** How much its form may send, when that has files in it; without this the limits of every request hold. */
  uploadLimits?: IUploadLimits;
  /** Answers the request. It throws `RequestRefusedException` for a page that says no. */
  handle: (request: Request, context: IMemberRouteContext) => Response | Promise<Response>;
}

/** A call of the API (F50, design appendix §D). */
export interface IApiRoute {
  /** The HTTP method; a GET also answers HEAD, and never changes anything. */
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** The path, with `<name>` for each part that varies. */
  path: string;
  /** The role is the scope of the key. */
  role: 'apiKey';
  /** Which limit counts the request. */
  limit: RouteLimit.api;
  /** The least scope a key needs. */
  scope: RouteScope.read | RouteScope.write | RouteScope.admin;
  /** Answers the request. It throws `RequestRefusedException` for an answer that says no. */
  handle: (request: Request, context: IApiRouteContext) => Response | Promise<Response>;
}

/** One line of the route table: nothing answers that is not one of these. */
export type Route = IOpenRoute | IScreenRoute | IScreenPostRoute | IApiRoute;
