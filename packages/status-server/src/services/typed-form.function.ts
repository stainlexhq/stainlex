import type { IFormField } from '../interfaces/i-form-field.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';

/** A form that nobody has filled in yet. */
export const emptyForm: ITypedForm = { values: new Map(), errors: new Map() };

/**
 * Takes one field of a form that is shown again.
 *
 * @param typed - the form as it was sent.
 * @param name - the name of the field.
 * @returns the name, and what is wrong with the field when something is.
 */
export function toFieldState(
  { errors }: ITypedForm,
  name: string,
): Pick<IFormField, 'name' | 'error'> {
  const error = errors.get(name);
  return error === undefined ? { name } : { name, error };
}

/** @returns a form in which one field does not fit. */
export function toFaultyForm(
  values: ITypedForm['values'],
  name: string,
  error: string,
): ITypedForm {
  return { values, errors: new Map([[name, error]]) };
}
