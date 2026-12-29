import type { ChangeTextFormat } from '../enums/change-text-format.enum.js';

/** A field of the change log that people may read (F50, design appendix §D, screen 9). */
export interface IChangeField {
  /** What it is in a sentence, such as `the title`. */
  what: string;
  /** What stands before its old value. */
  label: string;
  /** How its old value is written. */
  format: ChangeTextFormat;
}
