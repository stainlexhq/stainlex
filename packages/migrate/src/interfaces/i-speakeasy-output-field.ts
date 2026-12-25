/**
 * A pagination output's JSONPath, read as the response field it names.
 */
export interface ISpeakeasyOutputField {
  /** The response property: `data` for `$.data`, and `items` for `$`. */
  name: string;
  /** Whether the path is `$`, so the response itself is the array. */
  isTopLevel: boolean;
}
