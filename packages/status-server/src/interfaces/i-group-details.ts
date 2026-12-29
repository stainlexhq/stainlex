/** A group as its form has it (F50, design appendix §D, screen 6). */
export interface IGroupDetails {
  /** Its name. */
  name: string;
  /** What it is; empty for nothing. */
  description: string;
  /** The components in it, in their order. */
  componentIds: readonly string[];
}
