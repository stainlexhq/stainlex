import type { CustomTexts } from './i-custom-texts.js';
import type { IFormField, ITextField } from './i-form-field.js';

/** One field for what a team writes for its page itself (F50, D263). */
export interface ICustomTextField extends Required<
  Pick<IFormField, 'label' | 'hint'> & Pick<ITextField, 'rowCount'>
> {
  /** The setting. */
  name: keyof CustomTexts;
}
