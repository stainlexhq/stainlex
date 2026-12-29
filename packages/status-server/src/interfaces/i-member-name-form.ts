import type { IListedMember } from './i-listed-member.js';
import type { ITypedForm } from './i-typed-form.js';

/** The form that changes what a person is called. */
export interface IMemberNameForm {
  /** Whose name it is. */
  person: IListedMember;
  /** What was typed before, and what does not fit. */
  typed: ITypedForm;
  /** The screen it is sent to. */
  path: string;
}
