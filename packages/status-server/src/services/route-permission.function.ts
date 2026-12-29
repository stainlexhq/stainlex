import { recentSignInWords } from '../constants/refusal-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiKeyCaller } from '../interfaces/i-api-key-caller.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';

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

/**
 * Refuses a dangerous action to somebody who signed in more than an hour ago (F50, design part 2 §9.3): people, keys, the
 * export of subscribers, deletion and settings.
 *
 * @param member - who asks.
 * @throws {RequestRefusedException} 401, with words that say to sign in again.
 * @remarks
 * The handler calls it for each route whose `isRecentSignInNeeded` is set. A route calls it itself where only one of its
 * actions is dangerous, such as the deletion on the screen of a component.
 */
export function assertRecentSignIn(member: ISignedInMember): void {
  if (!member.hasRecentSignIn) {
    throw new RequestRefusedException(401, new Map(), recentSignInWords);
  }
}
