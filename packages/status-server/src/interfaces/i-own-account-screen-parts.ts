import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { MemberChangeService } from '../services/member-change.service.js';
import type { MemberService } from '../services/member.service.js';
import type { SignInScreenService } from '../services/sign-in-screen.service.js';

/** What the screen of one's own account works with. */
export interface IOwnAccountScreenParts {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads the person and their ways to sign in. */
  members: MemberService;
  /** Draws the token of the forms. */
  forms: AdminFormService;
  /** Makes and reads what a change of the name carries. */
  changeForms: ChangeFormService;
  /** Changes the name. */
  memberChanges: MemberChangeService;
  /** Knows the ways to sign in that are on, and starts the way to a provider. */
  signInScreen: SignInScreenService;
}
