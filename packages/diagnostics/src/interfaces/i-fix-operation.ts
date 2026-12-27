import type { FixOperationKind } from '../enums/fix-operation-kind.enum.js';
import type { IEmptyMapping } from './i-empty-mapping.js';

/**
 * One edit of a machine-applicable fix patch, addressed by a config key path.
 */
export interface IFixOperation {
  /** Whether the key is written or deleted. */
  kind: FixOperationKind;
  /** The key, in the same syntax as a config location's `keyPath`, for example `diagnostics.ignored.X`. */
  keyPath: string;
  /**
   * The value a `set` writes (the empty mapping, or `false`, which turns a feature off); the destination key path of a `move`; the key an
   * `expand` holds the scalar under; the string an `append` adds; `null` for a `remove`.
   */
  value: IEmptyMapping | string | false | null;
}
