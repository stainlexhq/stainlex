import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminMenuEntry } from '../interfaces/i-admin-menu-entry.js';

/**
 * The admin's menu, in its two groups (F50, design appendix §D): what happens on the page and who did it, for everybody, by
 * how often it is looked at; and how it is set up, for the owners.
 *
 * @remarks
 * A screen joins the menu with its route. The screens of Core (templates, subscribers, import) are not here yet.
 */
export const adminMenu: ReadonlyArray<readonly IAdminMenuEntry[]> = [
  [
    { path: '/', label: 'Home', icon: 'home', role: MemberRole.reader },
    { path: '/incidents', label: 'Incidents', icon: 'incidents', role: MemberRole.reader },
    { path: '/downtime', label: 'Downtime', icon: 'scheduled', role: MemberRole.reader },
    { path: '/components', label: 'Components', icon: 'components', role: MemberRole.reader },
    { path: '/log', label: 'Change log', icon: 'log', role: MemberRole.reader },
    { path: '/api', label: 'API', icon: 'api', role: MemberRole.reader },
  ],
  [
    { path: '/people', label: 'People and keys', icon: 'people', role: MemberRole.owner },
    { path: '/settings', label: 'Look and settings', icon: 'settings', role: MemberRole.owner },
  ],
];
