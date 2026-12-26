import type { IGoParamsScope } from './i-go-params-scope.js';

/** The params struct that holds a field a Go sample writes, which names the field's inline types (R-M). */
export interface IGoSampleOwner {
  /** What v1 names an inline enum after (`IGoV1ParamsStruct.enumOwnerName`). */
  enumOwnerName: string;
  /** What v2 types a field by. */
  scope: IGoParamsScope;
}
