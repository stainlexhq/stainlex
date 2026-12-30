import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IScreenPostRoute, IScreenRoute, Route } from '../interfaces/i-route.js';

/**
 * Makes the two routes of a screen such as those of the components (F50, design appendix §D): a viewer may open it, and an editor post
 * to it.
 *
 * @param path - the address of the screen.
 * @param show - draws it.
 * @param change - does what its forms ask for. What needs a recent sign-in checks that itself, because the rest does not.
 * @param uploads - how much its forms may send, when they have files.
 * @returns the lines for the route table.
 */
export function createScreenRoutes(
  path: string,
  show: IScreenRoute['handle'],
  change: IScreenPostRoute['handle'],
  uploads: Pick<IScreenPostRoute, 'uploadLimits'> = {},
): readonly Route[] {
  const scope = RouteScope.session;
  return [
    { method: 'GET', path, role: MemberRole.viewer, limit: RouteLimit.read, scope, handle: show },
    {
      method: 'POST',
      path,
      role: MemberRole.editor,
      limit: RouteLimit.write,
      scope,
      isRecentSignInNeeded: false,
      ...uploads,
      handle: change,
    },
  ];
}
