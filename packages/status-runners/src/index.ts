/**
 * Entry point of `@stainlex/status-runners`, the adapters of the status page's ports: the databases, the stores a page
 * is published to, mail, DNS and the HTTP server (F50, design part 1 §3).
 *
 * Exports `createStatusRunnersModule`, which core's `status.wiring.ts` calls, and its type. The vendor SDKs and the Node
 * built-ins stay in this package.
 */
export { FolderPublishTarget } from './services/folder.publish-target.js';
export { NodeHttpServerService } from './services/node-http-server.service.js';
export type { IRunningHttpServer } from './interfaces/i-running-http-server.js';
export { createStatusRunnersModule } from './status-runners.module.js';
export type { IStatusRunnersModule } from './interfaces/i-status-runners-module.js';
