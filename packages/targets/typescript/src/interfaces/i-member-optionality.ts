/**
 * How a property or an argument of the TypeScript source may be left out (F45, M20 task 1570).
 */
export interface IMemberOptionality {
  /** Whether it is marked `?`. */
  isMarkedOptional: boolean;
  /** Whether it is an argument with a default. */
  hasDefault: boolean;
}
