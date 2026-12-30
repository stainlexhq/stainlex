import type { IDocumentValidator } from '@stainlex/monitor';

import type { IStatusConfig } from './i-status-config.js';

/**
 * The compiled schemas of `status.yml` (F50, design appendix §B). Core compiles them, since Workers forbid the
 * `new Function` that Ajv compiles with.
 */
export interface IStatusConfigValidators {
  /** Finds every fault of a file, from `statusConfigSchema`. */
  wholeFile: IDocumentValidator<IStatusConfig>;
  /** Narrows what is left when the wrong parts are taken out, from `statusConfigPartsSchema`, and fills in the defaults. */
  rightParts: IDocumentValidator<IStatusConfig>;
}
