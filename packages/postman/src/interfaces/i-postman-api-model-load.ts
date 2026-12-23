import type { IDiagnostic } from '@stainlex/diagnostics';
import type { IMonitorApiModel } from '@stainlex/monitor';

/** What loading the SDK model for `postman generate` found (F49, design §3.1 step 1). */
export interface IPostmanApiModelLoad {
  /** The SDK model and the loaded spec, or `null` when the run stopped before either. */
  apiModel: IMonitorApiModel | null;
  /** The build's findings, as `lint` reports them; they say why a stopped run stopped. */
  diagnostics: readonly IDiagnostic[];
  /** The config's targets without `skip: true`, in source order; a method skipped for all of them is left out. */
  enabledTargets: readonly string[];
}
