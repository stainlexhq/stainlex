/**
 * The method a call invokes, named by where it sits in the SDK model: a README example resolved to
 * its method, or a method a snippet is written for (F34, F36).
 */
export interface IMethodCallTarget {
  /** The snake_case resource names from the client down to the method's resource; empty for a `$client` method. */
  resourcePath: readonly string[];
  /** The method's snake_case name. */
  methodName: string;
}
