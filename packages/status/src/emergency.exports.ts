/**
 * The part of `@stainlex/status`'s public surface that writes to the page without the admin (F50, design part 1 §5.4),
 * re-exported whole by `index.ts`.
 */
export { ConflictDecision } from './enums/conflict-decision.enum.js';
export { EmergencyAction } from './enums/emergency-action.enum.js';
export { DatabaseBehindException } from './exceptions/database-behind.exception.js';
export { EmergencyFieldRefusedException } from './exceptions/emergency-field-refused.exception.js';
export type * from './interfaces/i-emergency-conflict.js';
export type * from './interfaces/i-emergency-file.js';
export type * from './interfaces/i-emergency-outcome.js';
export type * from './interfaces/i-emergency-parts.js';
export type { IEmergencyRequest } from './interfaces/i-emergency-request.js';
export type { IEmergencySettings } from './interfaces/i-emergency-settings.js';
export { emergencyFileSchema } from './schemas/emergency-file.schema.js';
export { describeFileDeed } from './services/emergency-log.function.js';
export type { EmergencyConflictService } from './services/emergency-conflict.service.js';
export type { EmergencyPublishService } from './services/emergency-publish.service.js';
