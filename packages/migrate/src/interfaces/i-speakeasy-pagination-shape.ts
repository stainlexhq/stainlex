/**
 * The Stainless scheme a Speakeasy pagination input becomes, with the role of its request param (F13).
 */
export interface ISpeakeasyPaginationShape {
  /** The Stainless `pagination[].type`. */
  schemeType: string;
  /** The Speakeasy input `type` that selects this shape. */
  inputType: string;
  /** The `x-stainless-pagination-property` purpose of the input's request param. */
  inputPurpose: string;
  /** The request param's schema type; UNCONFIRMED, since Speakeasy names the param and not its type. */
  paramSchemaType: string;
}
