import type { AdminIconName } from '../constants/admin-icons.constant.js';
import type { MemberRole } from '../enums/member-role.enum.js';

/** One line of the admin's menu. */
export interface IAdminMenuEntry {
  /** The screen's address. */
  path: string;
  /** What the line says. */
  label: string;
  /** Its icon. */
  icon: AdminIconName;
  /** The least role that may open the screen. Nobody else sees the line. */
  role: MemberRole;
}
