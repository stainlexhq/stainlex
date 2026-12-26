/**
 * One logical line of Python source: a statement with its line breaks and comments taken out (F45,
 * M20 task 1570).
 */
export interface IPythonStatement {
  /** How many spaces it is indented by. */
  indent: number;
  /** Its text, each run of whitespace outside a string one space. */
  text: string;
}
