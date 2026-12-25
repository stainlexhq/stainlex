import type { IFernFileLocation } from './i-fern-file-location.js';
import type { IFernGenerator } from './i-fern-generator.js';

/**
 * One generator being mapped, with the stainlex target its name gives.
 */
export interface IFernGeneratorContext {
  /** The generator as read. */
  generator: IFernGenerator;
  /** The stainlex target its name maps to. */
  target: string;
  /** Its name without the `fernapi/` prefix. */
  baseName: string;
  /** Where the file it is in sits. */
  location: IFernFileLocation;
}
