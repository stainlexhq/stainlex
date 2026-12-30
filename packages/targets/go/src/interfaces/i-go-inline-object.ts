import type { IObjectTypeReference } from '@stainlex/sdk-model';

/**
 * An inline object a v2 field holds, plainly, as a list's items or as a map's values, which v2
 * writes as a struct of its own: a JSON params field's (`ParamInlineObjectService.findInlineObject`,
 * task 639) or a response field's (`ResponseInlineObjectService.findInlineObject`, M18 task 1342; a map of
 * them since M18 task 1423).
 */
export interface IGoInlineObject {
  /**
   * The struct's Go type name: `InstanceNewParamsGPU`, or for a list item or a map value the singular,
   * `InstanceNewParamsCredential`.
   */
  name: string;
  /** What its own inline types are named under: its name without a params form's `Param`. */
  ownerName: string;
  /** The inline object. */
  type: IObjectTypeReference;
  /** What the field's Go type puts before the struct's name: `''`, `[]` or `map[string]`. */
  typePrefix: string;
}
