import type { ImportSource } from '../enums/import-source.enum.js';

/**
 * A step the importer could not convert, written where the source step was (F48, M17 design 2 §8.6, appendix §A.5).
 * The run never sends it: the step is `skipped` and the check raises one `Monitor/StepUnconverted` Warning per run.
 * It holds what was found and where, never the source's values or JSON. Deleting the step marks it handled.
 */
export interface IUnconvertedStep {
  /** The tool the check was imported from. */
  from: ImportSource;
  /** The source step's type, such as `ghost-inspector`. */
  stepType: string;
  /** The RFC 6901 JSON Pointer to the source value, as the import report names it, such as `/steps/4/step_type`. */
  sourcePath: string;
  /** What was found, as the import report says it. */
  reason: string;
  /** What to do by hand. */
  action: string;
}
