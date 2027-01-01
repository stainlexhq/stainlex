import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminMenuEntry } from '../interfaces/i-admin-menu-entry.js';
import { importPath } from './import-rules.constant.js';
import { importScreenWords } from './import-screen-words.constant.js';
import { subscribersPath } from './subscribers-path.constant.js';

/**
 * The admin's menu, in its two groups (F50, design appendix §D): what happens on the page and who did it, for everybody, by
 * how often it is looked at; and how it is set up, for the owners.
 *
 * @remarks
 * A screen joins the menu with its route.
 */
export const adminMenu: ReadonlyArray<readonly IAdminMenuEntry[]> = [
  [
    { path: '/', label: 'Home', icon: 'home', role: MemberRole.viewer },
    { path: '/incidents', label: 'Incidents', icon: 'incidents', role: MemberRole.viewer },
    { path: '/downtime', label: 'Downtime', icon: 'scheduled', role: MemberRole.viewer },
    { path: '/components', label: 'Components', icon: 'components', role: MemberRole.viewer },
    { path: '/status-hub', label: 'Status hub', icon: 'linked', role: MemberRole.viewer },
    { path: '/log', label: 'Change log', icon: 'log', role: MemberRole.viewer },
    { path: '/api', label: 'API', icon: 'api', role: MemberRole.viewer },
  ],
  [
    { path: '/templates', label: 'Templates', icon: 'templates', role: MemberRole.viewer },
    { path: subscribersPath, label: 'Subscribers', icon: 'subscribers', role: MemberRole.viewer },
    { path: '/people', label: 'People and keys', icon: 'people', role: MemberRole.owner },
    { path: '/settings', label: 'Look and settings', icon: 'settings', role: MemberRole.owner },
    { path: importPath, label: importScreenWords.menu, icon: 'import', role: MemberRole.owner },
  ],
];
