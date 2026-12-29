import type { INewPage } from '@stainlex/status';

import type { ITypedForm } from './i-typed-form.js';

/** What the sent set-up form says. */
export interface ISetUpReading {
  /** The form as it was filled in, and what is wrong with it. */
  typed: ITypedForm;
  /** The page it asks for; only good when nothing is wrong. */
  page: Omit<INewPage, 'suppressionKey'>;
}
