import type { IGoTestFieldArgument } from './i-go-test-field-argument.js';

/** A params form that a call's struct embeds, with the values of its fields. */
export interface IGoEmbeddedFieldArguments {
  /** The embedded field's name, for example `BaseParam`. */
  fieldName: string;
  /** Its fields that are set. */
  fieldArguments: readonly IGoTestFieldArgument[];
}
