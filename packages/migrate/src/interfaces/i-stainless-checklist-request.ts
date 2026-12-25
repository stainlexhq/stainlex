/**
 * What a Stainless import's checklist is built from (M19 design appendix §5.2, C9–C12).
 */
export interface IStainlessChecklistRequest {
  /** The directory the import runs in, absolute. */
  startDirectory: string;
  /** The Stainless files the import moves or removes, absolute: lines in them are not listed. */
  retiredPaths: readonly string[];
  /**
   * The imported per-project configs, absolute, when there are several and nothing names one
   * (C2); empty otherwise.
   */
  unnamedConfigPaths: readonly string[];
}
