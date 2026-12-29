import { MemberRole } from '../enums/member-role.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiKeyCaller } from '../interfaces/i-api-key-caller.js';

/** The roles, the least first. Each holds the ones before it. */
const roleOrder: readonly MemberRole[] = [MemberRole.reader, MemberRole.editor, MemberRole.owner];

/** The scopes of an API key, the least first. Each holds the ones before it. */
const keyScopeOrder: ReadonlyArray<IApiKeyCaller['scope']> = [
  RouteScope.read,
  RouteScope.write,
  RouteScope.admin,
];

/** @returns whether a person's role holds the role that is needed. */
export function isRoleEnough(role: MemberRole, neededRole: MemberRole): boolean {
  return roleOrder.indexOf(role) >= roleOrder.indexOf(neededRole);
}

/** @returns whether an API key's scope holds the scope that is needed. */
export function isKeyScopeEnough(
  scope: IApiKeyCaller['scope'],
  neededScope: IApiKeyCaller['scope'],
): boolean {
  return keyScopeOrder.indexOf(scope) >= keyScopeOrder.indexOf(neededScope);
}
