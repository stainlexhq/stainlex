import type { ApiKeyScope } from '../enums/api-key-scope.enum.js';
import type { MemberRole } from '../enums/member-role.enum.js';

/** An API key as an owner sees it (F50, appendix §A, table `apiToken`). The key itself is kept nowhere. */
export interface IApiKey {
  /** `apiToken.id`, which gives no access. */
  id: string;
  /** What it is for. */
  name: string;
  /** What it may do. */
  scope: ApiKeyScope;
  /** Who made it, `member.id`. */
  makerId: string;
  /** Who made it, by name; `null` when nobody knows any more. */
  makerName: string | null;
  /** What they may do now, which a key never goes beyond; `null` when nobody knows any more. */
  makerRole: MemberRole | null;
  /** When it was made, in milliseconds since 1970. */
  createdAt: number;
  /** When it stops working by itself. */
  expiresAt: number;
  /** When it was last used; `null` for never. */
  lastUsedAt: number | null;
  /** When an owner ended it; `null` when nobody did. */
  revokedAt: number | null;
}
