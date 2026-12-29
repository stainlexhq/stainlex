import type { IStatusRunnersModule } from './interfaces/i-status-runners-module.js';

/**
 * Builds the adapters of the status page's ports (F50, design part 1 §3).
 *
 * @returns the module; its adapters are empty until later tasks add them.
 */
export function createStatusRunnersModule(): IStatusRunnersModule {
  return { adapters: [] };
}
