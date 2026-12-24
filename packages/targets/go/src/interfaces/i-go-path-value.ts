/** What fills one placeholder of a method's path, and how `fmt.Sprintf` formats it. */
export interface IGoPathValue {
  /** The Go expression, for example `cardToken` or `params.AccountID`. */
  expression: string;
  /** The path parameter's wire name, which its empty-value error names. */
  wireName: string;
  /** Whether it is a `string`: formatted `%s` and refused when empty; any other type is `%v`. */
  isString: boolean;
}
