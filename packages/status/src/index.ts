/**
 * Entry point of `@stainlex/status`, the rules, the store statements, the renderer and the publisher of the status page
 * (F50, design part 1 §3).
 *
 * Exports `createStatusModule`, which core's `status.wiring.ts` calls, and the types of its parts. The package runs on
 * Node and on Workers, so it imports no Node built-in, and never `@stainlex/status-server`: writing without the admin
 * must work without a server.
 */
export { createStatusModule } from './status.module.js';
export type { IStatusModule } from './interfaces/i-status-module.js';
export type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
export { LocalTimeService } from './services/local-time.service.js';
export { LocalTimeProblem } from './enums/local-time-problem.enum.js';
export type { ILocalTimeReading } from './interfaces/i-local-time-reading.js';
export type { ILocalWindowReading } from './interfaces/i-local-window-reading.js';
