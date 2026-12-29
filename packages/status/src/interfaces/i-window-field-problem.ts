import type { WindowField } from '../enums/window-field.enum.js';

/** What is wrong with one field, in words (F50, look guide §8.1). */
export interface IWindowFieldProblem {
  /** The field the words belong under. */
  readonly field: WindowField;
  /** The words to show. They can quote what the person typed, so a screen must escape them. */
  readonly text: string;
}
