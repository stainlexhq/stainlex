/** What somebody asks for with the form for emails (F50, design part 2 §10.1): checked, but for whether the address is theirs. */
export interface ISignUpWish {
  /** The address, in the one spelling the database has. */
  address: string;
  /** Whether they want to hear of everything. */
  isWholePage: boolean;
  /** The components they chose, all of them on the page; none for the whole page. */
  componentIds: readonly string[];
}
