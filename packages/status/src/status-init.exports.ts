/**
 * The `status init` part of `@stainlex/status`'s public surface (F50, design part 1 §0.1), re-exported whole by
 * `index.ts`: the check of the options, the plan of the files, and the check of the store.
 */
export { statusStartCommand } from './constants/status-init-files.constant.js';
export type { IHostUser } from './interfaces/i-host-user.js';
export type { IInitPlanSources } from './interfaces/i-init-plan-sources.js';
export type { IStatusInitAddresses } from './interfaces/i-status-init-addresses.js';
export type { IStatusInitOptions } from './interfaces/i-status-init-options.js';
export { resolveInitAddresses } from './services/init-addresses.function.js';
export { InitPlanService } from './services/init-plan.service.js';
export type { InitStoreCheckService } from './services/init-store-check.service.js';
export { createInitStoreCheckService } from './status-init.wiring.js';
