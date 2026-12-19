import type { IDiagnostic } from '@stainlex/diagnostics';

import type { ILoadedCheck } from './i-loaded-check.js';
import type { IMonitorEnvironmentsFile } from './i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from './i-monitor-settings-file.js';

/** Everything one read of the monitors directory produced (appendix 2 §J.1). */
export interface ICheckFileLoad {
  /** Files without an Error, sorted by path. */
  checks: ILoadedCheck[];
  /** `monitors/environments.yml`; `null` when it is absent or invalid. */
  environments: IMonitorEnvironmentsFile | null;
  /** Every `{{env.NAME}}` `environments.yml` reads, sorted and without repeats; empty when `environments` is `null`. */
  environmentNames: string[];
  /**
   * `monitors/config.yml` (M17 appendix §B); `{}`, today's behaviour, when it is absent or has an Error. With an
   * Error the file's diagnostics stand and `alerts:` names are not checked, so every check still loads.
   */
  settings: IMonitorSettingsFile;
  /** Whether `config.yml` is present but has an Error, so `settings` is the stand-in `{}`, not what the file says. */
  isSettingsInvalid: boolean;
  /** Every `Monitor/*` finding raised while loading, invalid files included. */
  diagnostics: IDiagnostic[];
}
