/**
 * A snippet with a name, as SDKJSON keys a custom one: `custom:<name>` (F36, U-5).
 */
export interface INamedSnippet {
  /** The `x-stainless-examples` entry's title, else `Example <n>`. */
  name: string;
  /** The snippet: a whole program, LF line ends, no trailing LF. */
  content: string;
}
