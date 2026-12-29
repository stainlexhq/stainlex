/**
 * The spec support other packages' specs import as `@stainlex/monitor-runners/test-support` (F48, M16 task 1041): the
 * Cloud Storage fake and the client built against it, and the in-memory D1 and R2 bindings, so no spec reaches real
 * GCP or Cloudflare; and the loopback SMTP relay with the certificate it shows.
 */
export { FakeGcsServer } from './fake-gcs-server.spec-support.js';
export { createGcsClient } from './gcs.spec-support.js';
export { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
export { buildMonitorRuntimes } from '../../tools/bundle-monitor-runtimes.mjs';
export {
  startLoopbackSmtpRelay,
  type ILoopbackSmtpRelay,
} from './loopback-smtp-relay.spec-support.js';
export { testOnlySmtpCertificate } from './test-only-smtp-tls.spec-support.js';
export { InMemoryD1Database } from './in-memory-d1.spec-support.js';
export { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
export type { IMonitorWorkerEnv } from '../interfaces/i-monitor-worker-env.js';
export type { IWorkersScheduledModule } from '../interfaces/i-workers-scheduled-module.js';
