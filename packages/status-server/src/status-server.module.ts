import type { IStatusServerModule } from './interfaces/i-status-server-module.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';

/**
 * Builds the admin of the status page from its parts (F50, design part 1 §3).
 *
 * @param parts - the page's rules and the bound ports the services read.
 * @returns the module; its services are empty until later tasks add them.
 */
export function createStatusServerModule(parts: IStatusServerModuleParts): IStatusServerModule {
  void parts;
  return { services: [] };
}
