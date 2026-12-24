import type { IInitEmitInput } from '@stainlex/bootstrap';
import type { ISpecDocument } from '@stainlex/openapi';

/**
 * A spec loaded for an import and the F9 bootstrap's guess for it (M19 design §4.2 step 3).
 */
export interface IImportSpecGuess {
  /** The spec, after the source's transforms; the annotation engine reads its data and positions. */
  spec: ISpecDocument;
  /** The guess, which `ImportedConfigMergeService` fills the source's gaps from. */
  guess: IInitEmitInput;
}
