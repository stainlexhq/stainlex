/** Where the site shows a model: a section on the page of the resource that declares it. */
export interface IModelLocation {
  /** The resource names from the top. */
  readonly resourceNames: readonly string[];
  /** The id of its section on that page. */
  readonly anchor: string;
}
