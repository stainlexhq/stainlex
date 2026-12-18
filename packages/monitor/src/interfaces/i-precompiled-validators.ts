import type { JsonValue } from '@stainlex/config';

import type { IDocumentValidator } from './i-document-validator.js';
import type { IMonitorCheckFile } from './i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from './i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from './i-monitor-settings-file.js';
import type { IMonitorState } from './i-monitor-state.js';

/**
 * The exports of a bundle's pre-compiled validator module (F48, M16 appendix §B.3): Ajv standalone code emitted at
 * bundle time, so the run compiles nothing.
 */
export interface IPrecompiledValidators {
  /** Validates a check file. */
  readonly checkFile: IDocumentValidator<IMonitorCheckFile>;
  /** Validates `environments.yml`. */
  readonly environmentsFile: IDocumentValidator<IMonitorEnvironmentsFile>;
  /**
   * Validates `config.yml`; present only in a bundle that holds the file (task 1224), so a bundle without it is
   * unchanged.
   */
  readonly settingsFile?: IDocumentValidator<IMonitorSettingsFile>;
  /** Validates the state. */
  readonly state: IDocumentValidator<IMonitorState>;
  /** One validator per response schema a `matchesSchema` step can reach, by the schema's spec pointer. */
  readonly responses: Readonly<Record<string, IDocumentValidator<JsonValue>>>;
}
