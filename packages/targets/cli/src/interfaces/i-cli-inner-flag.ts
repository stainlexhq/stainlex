/**
 * What a request flag and one of its inner flags both have: a name, a Go type and the field they set (M10
 * design §3.3). An inner flag, `--address.city`, sets one field of its outer flag's object.
 */
export interface ICliInnerFlag {
  /** The flag's name, without its dashes: `account-id`, or `address.city` for an inner flag. */
  name: string;
  /** The type argument of its Go flag: `string`, `*int64`, `requestflag.DateValue`, `[]string`. */
  goType: string;
  /** Whether `null` is a value of its list itself; a nullable single value has a pointer type instead. */
  isNullableList: boolean;
  /** Whether the request requires it, from the flag or from piped data; for an inner flag, whether its object does. */
  isRequired: boolean;
  /** The values the spec lists for it, or for each element of a list; empty when it takes any. */
  allowedValues: readonly string[];
  /** Its help text. */
  usage: string;
  /** The name its value is sent as: a parameter's, or the field's of the outer object. */
  wireName: string;
  /** The other keys piped YAML or JSON may use for it (`x-stainless-cli-data-alias`). */
  dataAliases: readonly string[];
}
