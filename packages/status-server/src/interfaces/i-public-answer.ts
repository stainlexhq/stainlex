/** What the public page at a service answered. */
export interface IPublicAnswer {
  /** The HTTP status; 0 for no answer. */
  status: number;
  /** What it says; `null` when it is not what was asked for. */
  text: string | null;
}
