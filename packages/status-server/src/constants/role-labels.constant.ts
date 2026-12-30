import { MemberRole } from '../enums/member-role.enum.js';

/** What the admin calls each role. */
export const roleLabels: Readonly<Record<MemberRole, string>> = {
  [MemberRole.viewer]: 'Viewer',
  [MemberRole.editor]: 'Editor',
  [MemberRole.owner]: 'Owner',
};
