import type { IStatusModule } from './interfaces/i-status-module.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';

/**
 * Builds the status page's rules, renderer and publisher from their parts (F50, design part 1 §3).
 *
 * @param parts - the bound ports the services read.
 * @returns the module; its services are empty until later tasks add them.
 */
export function createStatusModule(parts: IStatusModuleParts): IStatusModule {
  void parts;
  return { services: [] };
}
