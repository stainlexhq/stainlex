import type { IPropertyModel, TypeReference } from '@stainlex/sdk-model';

/** The fields of an object with those of the models it composes, for an endpoint tool's input schema (F31). */
export interface IMcpObjectFields {
  /** The fields a request may send, each name once. */
  fields: readonly IPropertyModel[];
  /** The composed parts that have no list of fields, such as a union. A value must fit each. */
  otherTypes: readonly TypeReference[];
}
