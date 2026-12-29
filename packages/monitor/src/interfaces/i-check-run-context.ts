import type { ICheckPreflight } from './i-check-preflight.js';
import type { IMonitorApiModel } from './i-monitor-api-model.js';
import type { IMonitorEnvironmentConfig } from './i-monitor-environment-config.js';
import type { IResponseValidatorLookup } from './i-response-validator-lookup.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import type { RunDeadlineService } from '../services/run-deadline.service.js';

/**
 * What one check run shares across its attempts (F48, appendix 2 §J.2); `CheckRunService` builds each attempt's
 * `IStepContext` from it.
 */
export interface ICheckRunContext {
  /** The check's base URL, missing environment names, redaction set and pre-flight diagnostics. */
  preflight: ICheckPreflight;
  /** The process environment core passes in (appendix §H row 4). */
  environment: Readonly<Record<string, string>>;
  /** The selected environment's variables and headers (appendix A.5); `null` when there is none. */
  environmentConfig: IMonitorEnvironmentConfig | null;
  /** The SDK model, loaded at most once per run and only when a check needs it. */
  apiModel: IMonitorApiModel | null;
  /** Gives each response schema's validator. */
  validatorSource: ISchemaValidatorSource;
  /** Response validator lookups by spec pointer: the same Map for every check of the run. */
  schemaCache: Map<string, IResponseValidatorLookup>;
  /** When the run must stop its checks (F50, appendix 2 §G); absent when its host sets no time limit. */
  deadline?: RunDeadlineService | undefined;
}
