import type { IParameterModel } from '@stainlex/sdk-model';

/** A declared model a method's params struct embeds, because its JSON body composes it (M8 task 735). */
export interface IGoEmbeddedModel {
  /** The embedded type as the struct spells it, for example `BaseParam` or `shared.BaseParam`. */
  typeName: string;
  /** The name Go gives the embedded field: the type's own, for example `BaseParam`. */
  fieldName: string;
  /** The body fields it brings, less those the body declares itself, which Go reads first. */
  fields: readonly IParameterModel[];
}
