/**
 * What an `Import/NotImported` Note says: why a Speakeasy item is not imported, and where it belongs.
 */
export interface ISpeakeasyNote {
  /** Why it is not imported, ending without a full stop. */
  why: string;
  /** Where it belongs, or that nothing is to be done, as a sentence. */
  fix: string;
}
