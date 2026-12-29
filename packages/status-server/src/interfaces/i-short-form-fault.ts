/** What is wrong with one of the two short forms beside the list of components. */
export interface IShortFormFault {
  /** Which form it is. */
  action: string;
  /** The name that was typed. */
  name: string;
  /** What is wrong with it; left out when it only has to be sent again. */
  error?: string;
}
