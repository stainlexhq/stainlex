import type { IDocumentValidator } from '../interfaces/i-document-validator.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IResolvedResponseSchema } from '../interfaces/i-resolved-response-schema.js';
import type { IResponseValidatorLookup } from '../interfaces/i-response-validator-lookup.js';

/**
 * Gives the monitor's schema validators (F48, M16 design §5.2, appendix §A.1): the check file's, the environments
 * file's, the settings file's (M17), the state's, and a response schema's by its spec pointer.
 *
 * @remarks
 * The CLI, the daemon and CI bind `AjvCompilingValidatorSource`, which compiles with Ajv at run time; a serverless
 * runner binds `PrecompiledValidatorSource`, which serves the validators its bundle pre-compiled, because Workers
 * forbid `new Function`.
 */
export interface ISchemaValidatorSource {
  /**
   * The check file's validator.
   *
   * @returns the validator; the same one on every call.
   */
  checkFile(): IDocumentValidator<IMonitorCheckFile>;

  /**
   * The `environments.yml` validator.
   *
   * @returns the validator; the same one on every call.
   */
  environmentsFile(): IDocumentValidator<IMonitorEnvironmentsFile>;

  /**
   * The `config.yml` validator (M17 appendix §B).
   *
   * @returns the validator; the same one on every call.
   */
  settingsFile(): IDocumentValidator<IMonitorSettingsFile>;

  /**
   * The state's validator.
   *
   * @returns the validator; the same one on every call.
   */
  state(): IDocumentValidator<IMonitorState>;

  /**
   * A response schema's validator.
   *
   * @param resolved - the schema, its spec pointer and its spec's OpenAPI version.
   * @returns the validator, or `null` with the reason when there is none; never throws.
   */
  responseSchema(resolved: IResolvedResponseSchema): IResponseValidatorLookup;
}
