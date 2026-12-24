import type { IObjectTypeReference } from '@stainlex/sdk-model';

/**
 * An inline object a v1 response property holds, plainly, as a list's items or as a map's values, which v1 writes as a
 * struct of its own (`V1InlineObjectService.toInlineObject`, task 636 B3-v1).
 */
export interface IGoV1InlineObject {
  /** The struct's Go type name: `ReferencesSituationsDescription`, or a list item's `ReferencesSituation`. */
  name: string;
  /**
   * The name the struct's own inline types are named under, `<Owner><Property>`: the struct's own
   * name, or for a list item the plural, `ReferencesSituations` (O:shared/shared.go:116-130@f279718).
   */
  ownerName: string;
  /** The inline object. */
  type: IObjectTypeReference;
  /** What the property's Go type puts before the struct's name: `''`, `[]` or `map[string]` (M18 task 1423). */
  typePrefix: string;
}
