import type { JsonValue } from '@stainlex/config';

/**
 * What an operation's annotations say about the method it becomes, gathered from the operation
 * slots before the engine joins them into one method key (M19 design §4.2).
 */
export interface IOperationMethod {
  /** The resource names from the top resource down, or `null` when no rule named one. */
  resourceNames: readonly string[] | null;
  /** The method name, or `null` when no rule named one. */
  methodName: string | null;
  /** The method's own settings, such as `paginated`, in the order the rules set them. */
  settings: Map<string, JsonValue>;
}
