import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { MemberService } from '../services/member.service.js';
import type { SignInScreenService } from '../services/sign-in-screen.service.js';
import type { ISignInProvider } from './i-sign-in-provider.js';

/** What the screen of one's own account works with. */
export interface IOwnAccountScreenParts {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads the person and their ways to sign in. */
  members: MemberService;
  /** Draws the token of the forms. */
  forms: AdminFormService;
  /** The providers that are on, in the order of their buttons. */
  providers: readonly ISignInProvider[];
  /** Starts the way to a provider. */
  signInScreen: SignInScreenService;
}
