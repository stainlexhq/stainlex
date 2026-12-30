import { MemberRole } from '../enums/member-role.enum.js';
import type { IListedMember } from '../interfaces/i-listed-member.js';

/**
 * Says whether the page has no other owner than one person.
 *
 * @param members - the people of the team.
 * @param memberId - the person.
 * @returns whether they are the only owner who may come in.
 */
export function isOnlyOwner(members: readonly IListedMember[], memberId: string): boolean {
  const owners = members.filter(
    ({ role, disabledAt }) => role === MemberRole.owner && disabledAt === null,
  );
  return owners.length === 1 && owners[0]?.id === memberId;
}
