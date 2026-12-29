/** What a page tells somebody whose form was not taken yet, and is kept on the page. */
export interface IHeldFormWords {
  /** The heading. */
  title: string;
  /** What happened, and that nothing is lost. */
  text: string;
  /** Whether the person must sign in before the form can be sent. */
  isSignInNeeded: boolean;
}
