import type { IGeneratedType } from '@stainlex/writer-kit';

/**
 * What a field's annotation says besides its type (F45, M20 task 1570).
 */
export interface IPythonFieldType {
  /** The type, without `Required`, `Annotated` or the `Omit` a left-out argument is given. */
  type: IGeneratedType;
  /** The wire name of `PropertyInfo(alias=…)`, or `null`. */
  alias: string | null;
  /** Whether the annotation is `Required[…]`. */
  isMarkedRequired: boolean;
}
