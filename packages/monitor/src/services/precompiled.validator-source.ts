import type { IDocumentValidator } from '../interfaces/i-document-validator.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IPrecompiledValidators } from '../interfaces/i-precompiled-validators.js';
import type { IResolvedResponseSchema } from '../interfaces/i-resolved-response-schema.js';
import type { IResponseValidatorLookup } from '../interfaces/i-response-validator-lookup.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';

/** Why a response schema the bundle does not hold has no validator (M16 appendix §B.3). */
const notPrecompiledReason = 'the response schema was not pre-compiled at bundle time';

/**
 * Serves the validators a bundle pre-compiled with Ajv's standalone code (F48, M16 design §6, appendix §B.3): a
 * serverless runner's source, which compiles nothing at run time.
 */
export class PrecompiledValidatorSource implements ISchemaValidatorSource {
  /** @param validators - the bundle's pre-compiled validator module. */
  constructor(private readonly validators: IPrecompiledValidators) {}

  /** @inheritdoc */
  checkFile(): IDocumentValidator<IMonitorCheckFile> {
    return this.validators.checkFile;
  }

  /** @inheritdoc */
  environmentsFile(): IDocumentValidator<IMonitorEnvironmentsFile> {
    return this.validators.environmentsFile;
  }

  /**
   * The bundle's `config.yml` validator.
   *
   * @returns the validator. The loader asks only when the bundle holds `config.yml`, and a bundle that holds it
   *   pre-compiles the validator (task 1224).
   * @throws Error when the bundle holds no settings validator: a fault in stainlex's bundling.
   */
  settingsFile(): IDocumentValidator<IMonitorSettingsFile> {
    if (this.validators.settingsFile === undefined) {
      throw new Error('The bundle holds config.yml but no pre-compiled settings validator.');
    }
    return this.validators.settingsFile;
  }

  /** @inheritdoc */
  state(): IDocumentValidator<IMonitorState> {
    return this.validators.state;
  }

  /**
   * The bundle's validator for a response schema, by its pointer.
   *
   * @param resolved - the schema; only its pointer is read.
   * @returns the validator, or `null` with `the response schema was not pre-compiled at bundle time`.
   */
  responseSchema(resolved: IResolvedResponseSchema): IResponseValidatorLookup {
    const validator = Object.hasOwn(this.validators.responses, resolved.pointer)
      ? this.validators.responses[resolved.pointer]
      : undefined;
    return validator === undefined
      ? { validator: null, reason: notPrecompiledReason }
      : { validator, reason: null };
  }
}
