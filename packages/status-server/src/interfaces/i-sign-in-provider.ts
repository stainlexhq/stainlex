import type { NewMemberRole } from '@stainlex/status';

import type { IProviderSignInMethod } from '../ports/provider-sign-in-method.port.js';
import type { SafeHtml } from '../services/safe-html.function.js';

/** One provider of `signIn` in `status.yml` that is on (F50, design part 2 §9.2). */
export interface ISignInProvider {
  /** How its people sign in. */
  method: IProviderSignInMethod;
  /** Its name on the button, such as `Google`. */
  label: string;
  /** Its logo in one colour; `null` when there is none for it. */
  logo: SafeHtml | null;
  /** What a person gets whom nobody added. */
  newMembers: NewMemberRole;
}
