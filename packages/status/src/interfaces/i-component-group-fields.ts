/** What a person can set on a group of components (F50, SP-11, SP-12). */
export interface IComponentGroupFields {
  /** Its name on the page. */
  name: string;
  /** What it is, in a sentence, if somebody wrote one. */
  description: string | null;
  /**
   * All its components on the page, in their order, as Statuspage's API takes them. One that is left out stands by itself
   * afterwards; so to change only the order, use `ComponentOrderService`, which puts nobody's new component out.
   */
  componentIds: readonly string[];
}
