/**
 * The `status.yml` part of `@stainlex/status`'s public surface (F50, design appendix §B), re-exported whole by
 * `index.ts`: the reader's factory, its schemas and their Ajv options, and the shape of the settings.
 */
export {
  statusConfigPartRules,
  statusConfigValidatorOptions,
} from './constants/status-config-parts.constant.js';
export { thisMachineHosts } from './constants/this-machine-hosts.constant.js';
export { NewMemberRole } from './enums/new-member-role.enum.js';
export { StatusConfigPart } from './enums/status-config-part.enum.js';
export type { IGithubSignInConfig } from './interfaces/i-github-sign-in-config.js';
export type { IGoogleSignInConfig } from './interfaces/i-google-sign-in-config.js';
export type { IMicrosoftSignInConfig } from './interfaces/i-microsoft-sign-in-config.js';
export type { IOpenIdConnectSignInConfig } from './interfaces/i-open-id-connect-sign-in-config.js';
export type { IPublishAddressRead } from './interfaces/i-publish-address-read.js';
export type { ISignInProviderConfig } from './interfaces/i-sign-in-provider-config.js';
export type { IStatusConfig } from './interfaces/i-status-config.js';
export type { IStatusConfigFile } from './interfaces/i-status-config-file.js';
export type { IStatusConfigLoad } from './interfaces/i-status-config-load.js';
export type { IStatusConfigSource } from './interfaces/i-status-config-source.js';
export type { IStatusConfigValidators } from './interfaces/i-status-config-validators.js';
export type { IStatusEmailConfig } from './interfaces/i-status-email-config.js';
export type { IStatusSignInConfig } from './interfaces/i-status-sign-in-config.js';
export type { IStatusTeamAlertsConfig } from './interfaces/i-status-team-alerts-config.js';
export type { IStoreEndpointVariables } from './interfaces/i-store-endpoint-variables.js';
export { statusConfigPartsSchema, statusConfigSchema } from './schemas/status-config.schema.js';
export type { StatusConfigService } from './services/status-config.service.js';
export { createStatusConfigService } from './status-config.wiring.js';
