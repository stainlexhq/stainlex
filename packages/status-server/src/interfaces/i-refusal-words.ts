/** What a page that says no tells the person. */
export interface IRefusalWords {
  /** The heading. */
  title: string;
  /** One sentence on what to do. */
  text: string;
  /** What to type in a terminal, when that is the way on. */
  command?: string;
  /** Whether signing in is the way on, so that the page has a button for it. */
  isSignInNext?: boolean;
}
