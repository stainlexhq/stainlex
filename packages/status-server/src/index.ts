/**
 * Entry point of `@stainlex/status-server`, the admin of the status page: its screens, API, sign-in, email queue,
 * monitor reader and time steps (F50, design part 1 §3).
 *
 * Exports `createStatusServerModule`, which core's `status.wiring.ts` calls, and the types of its parts. A handler
 * takes a web `Request` and gives a `Response`, so the package imports no Node built-in.
 */
export { createStatusServerModule } from './status-server.module.js';
export type { IStatusServerModule } from './interfaces/i-status-server-module.js';
export type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
