import type { IScopeChoice } from './i-scope-choice.js';

/** What somebody asks for with the form for emails (F50, design part 2 §10.1): checked, but for whether the address is theirs. */
export interface ISignUpWish extends IScopeChoice {
  /** The address, in the one spelling the database has. */
  address: string;
}
