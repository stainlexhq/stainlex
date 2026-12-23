import type { IDeprecationModel, ParameterLocation, TypeReference } from '@stainlex/sdk-model';

/**
 * One field of a v2 params struct, read from a method's parameter or a declared model's request
 * property alike.
 */
export interface IGoParamsField {
  /** Its wire name, for example `size_gb`. */
  wireName: string;
  /** The snake_case name its Go field name is made from: a parameter's name, a property's wire name. */
  name: string;
  /** Its type. */
  type: TypeReference;
  /** Whether the wire requires it. */
  isRequired: boolean;
  /** What the spec says it is, or `null`. */
  description: string | null;
  /** Why it is deprecated, or `null`: a parameter's or a property's own. */
  deprecation: IDeprecationModel | null;
  /** Where it travels: a params form's property is a body field; a header field has its own tag. */
  location: ParameterLocation;
}
