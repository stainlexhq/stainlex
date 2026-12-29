import type { CustomTextFault } from '../enums/custom-text-fault.enum.js';

/** A place in a text, as an editor counts it: the first line and the first character are 1. */
export interface ITextPlace {
  /** The line. */
  line: number;
  /** The character in the line. */
  column: number;
}

/** What is wrong with a text of the team's own, and where (F50, D263). Nothing of the text is ever changed. */
export interface ICustomTextProblem extends ITextPlace {
  /** What is wrong. */
  fault: CustomTextFault;
  /** What it is about, such as the address or the tag, or how many KB there may be; empty when the fault says it all. */
  subject: string;
}
