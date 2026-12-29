/** A form as somebody filled it in, to show it again with what does not fit. */
export interface ITypedForm {
  /** What was typed or chosen, by the name of the field. */
  values: ReadonlyMap<string, string>;
  /** What is wrong, by the name of the field. */
  errors: ReadonlyMap<string, string>;
}
