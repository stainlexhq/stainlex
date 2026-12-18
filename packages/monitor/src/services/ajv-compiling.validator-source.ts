import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { JsonValue } from '@stainlex/config';

import {
  documentValidatorOptions,
  responseValidatorOptions,
} from '../constants/validator-options.constant.js';
import type { IDocumentValidator } from '../interfaces/i-document-validator.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IResolvedResponseSchema } from '../interfaces/i-resolved-response-schema.js';
import type { IResponseValidatorLookup } from '../interfaces/i-response-validator-lookup.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import { monitorCheckFileSchema } from '../schemas/monitor-check-file.schema.js';
import { monitorEnvironmentsFileSchema } from '../schemas/monitor-environments-file.schema.js';
import { monitorSettingsFileSchema } from '../schemas/monitor-settings.schema.js';
import { monitorStateSchema } from '../schemas/monitor-state.schema.js';
import { OpenApiSchemaTranslatorService } from './openapi-schema-translator.service.js';

/**
 * Compiles the monitor's validators with Ajv at run time (F48, M16 design §5.2): the CLI's, the daemon's and CI's
 * source, and the only file on the run path that imports Ajv at run time.
 *
 * @remarks
 * The check-file, environments-file, settings-file and state validators are compiled once, on construction. A response schema is
 * translated for Ajv and compiled on each call, on its own Ajv instance for the spec's OpenAPI version (Ajv's
 * 2020-12 build for 3.1, the draft-07 build for 3.0; both read `nullable` natively, spike 901), so a long-lived
 * daemon keeps nothing between runs; the run's lookup cache keeps each pointer's result for the run.
 */
export class AjvCompilingValidatorSource implements ISchemaValidatorSource {
  private readonly translator = new OpenApiSchemaTranslatorService();

  private readonly documents = new Ajv(documentValidatorOptions);

  private readonly checkFileValidator =
    this.documents.compile<IMonitorCheckFile>(monitorCheckFileSchema);

  private readonly environmentsFileValidator = this.documents.compile<IMonitorEnvironmentsFile>(
    monitorEnvironmentsFileSchema,
  );

  private readonly settingsFileValidator =
    this.documents.compile<IMonitorSettingsFile>(monitorSettingsFileSchema);

  private readonly stateValidator = this.documents.compile<IMonitorState>(monitorStateSchema);

  /** @inheritdoc */
  checkFile(): IDocumentValidator<IMonitorCheckFile> {
    return this.checkFileValidator;
  }

  /** @inheritdoc */
  environmentsFile(): IDocumentValidator<IMonitorEnvironmentsFile> {
    return this.environmentsFileValidator;
  }

  /** @inheritdoc */
  settingsFile(): IDocumentValidator<IMonitorSettingsFile> {
    return this.settingsFileValidator;
  }

  /** @inheritdoc */
  state(): IDocumentValidator<IMonitorState> {
    return this.stateValidator;
  }

  /**
   * Translates and compiles a response schema.
   *
   * @param resolved - the schema, its pointer and its spec's OpenAPI version.
   * @returns the validator, or `null` with `the schema at <pointer> cannot be compiled: <Ajv's message>`.
   */
  responseSchema(resolved: IResolvedResponseSchema): IResponseValidatorLookup {
    const ajv =
      resolved.openapiVersion === '3.1'
        ? new Ajv2020(responseValidatorOptions)
        : new Ajv(responseValidatorOptions);
    try {
      const validator = ajv.compile<JsonValue>(this.translator.translate(resolved.schema));
      return { validator, reason: null };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      return {
        validator: null,
        reason: `the schema at ${resolved.pointer} cannot be compiled: ${reason}`,
      };
    }
  }
}
