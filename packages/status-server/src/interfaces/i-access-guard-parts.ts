import type { ApiKeyService } from '../services/api-key.service.js';
import type { MemberService } from '../services/member.service.js';
import type { RateLimitService } from '../services/rate-limit.service.js';
import type { RequestForgeryGuardService } from '../services/request-forgery-guard.service.js';
import type { SessionService } from '../services/session.service.js';

/** What the guard of the admin works with. */
export interface IAccessGuardParts {
  /** Reads the session. */
  sessions: SessionService;
  /** Finds the API key. */
  keys: ApiKeyService;
  /** Refuses what does not come from our own pages. */
  forgeryGuard: RequestForgeryGuardService;
  /** Counts the requests. */
  rateLimits: RateLimitService;
  /** Knows whether there is an owner. */
  members: MemberService;
}
