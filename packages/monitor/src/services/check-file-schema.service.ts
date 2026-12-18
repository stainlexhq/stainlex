import type { ErrorObject } from 'ajv';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IParsedYaml } from '@stainlex/source-positions';

import type { IDocumentValidator } from '../interfaces/i-document-validator.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IValidatedDocument } from '../interfaces/i-validated-document.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';

const checkFileInvalid = 'Monitor/CheckFileInvalid';
const scheduleInvalid = 'Monitor/ScheduleInvalid';
const slackWebhookMissing = 'Monitor/SlackWebhookMissing';

/**
 * Validates parsed check files, environments files and the settings file, and turns each schema error into a located
 * diagnostic.
 */
export class CheckFileSchemaService {
  /**
   * @param diagnosticService - locates and builds the diagnostics.
   * @param validators - gives the check-file and environments-file validators.
   */
  constructor(
    private readonly diagnosticService: CheckFileDiagnosticService,
    private readonly validators: ISchemaValidatorSource,
  ) {}

  /**
   * Validates one check file.
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @returns the document, or `null` with the errors: `Monitor/ScheduleInvalid` for a fault under `schedule`,
   *   `Monitor/SlackWebhookMissing` for one under `slack`, `Monitor/CheckFileInvalid` for the rest.
   */
  validateCheck(path: string, positions: IParsedYaml): IValidatedDocument<IMonitorCheckFile> {
    return this.run(this.validators.checkFile(), path, positions);
  }

  /**
   * Validates `environments.yml`.
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @returns the document, or `null` with `Monitor/CheckFileInvalid` errors.
   */
  validateEnvironments(
    path: string,
    positions: IParsedYaml,
  ): IValidatedDocument<IMonitorEnvironmentsFile> {
    return this.run(this.validators.environmentsFile(), path, positions);
  }

  /**
   * Validates `config.yml` (M17 appendix §B).
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @returns the document, or `null` with `Monitor/CheckFileInvalid` errors.
   */
  validateSettings(path: string, positions: IParsedYaml): IValidatedDocument<IMonitorSettingsFile> {
    return this.run(this.validators.settingsFile(), path, positions);
  }

  private run<TDocument>(
    validate: IDocumentValidator<TDocument>,
    path: string,
    positions: IParsedYaml,
  ): IValidatedDocument<TDocument> {
    if (validate(positions.data)) {
      return { document: positions.data, diagnostics: [] };
    }
    return {
      document: null,
      diagnostics: (validate.errors ?? []).map((error) =>
        this.toDiagnostic(error, path, positions),
      ),
    };
  }

  private toDiagnostic(error: ErrorObject, path: string, positions: IParsedYaml): IDiagnostic {
    const segments = error.instancePath
      .split('/')
      .slice(1)
      .map((token) => this.unescapePointerToken(token));
    const extra: unknown = error.params.additionalProperty;
    const location = this.diagnosticService.locate(
      path,
      positions,
      typeof extra === 'string' ? [...segments, extra] : segments,
    );
    const where = location.keyPath === '' ? 'The file' : location.keyPath;
    return this.diagnosticService.build(
      this.codeFor(segments[0]),
      DiagnosticSeverity.error,
      `${where}: ${error.message ?? 'is invalid'}.`,
      location,
    );
  }

  private codeFor(topLevelKey: string | undefined): string {
    if (topLevelKey === 'schedule') {
      return scheduleInvalid;
    }
    return topLevelKey === 'slack' ? slackWebhookMissing : checkFileInvalid;
  }

  private unescapePointerToken(token: string): string {
    return token.replaceAll('~1', '/').replaceAll('~0', '~');
  }
}
