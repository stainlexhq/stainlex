import type { IRandom } from '@stainlex/writer-kit';

import type { IRunLease } from '../ports/run-lease.port.js';
import type { IMonitorModuleParts } from './i-monitor-module-parts.js';

/**
 * Everything `createMonitorRunner` and `runMonitorOnce` are built from (F48, M16 appendix §A.2): the run path's
 * ports, none of which is a Node built-in.
 *
 * @remarks
 * The shared parts come from {@link IMonitorModuleParts}, so none is declared twice. The runners bind `clock`,
 * `monotonicClock` and `random` to the `Global*` adapters; the CLI and core pass their own.
 */
export interface IMonitorRunnerParts extends Pick<
  IMonitorModuleParts,
  | 'clock'
  | 'monotonicClock'
  | 'httpRequester'
  | 'slackNotifier'
  | 'alertChannels'
  | 'stateStore'
  | 'reportStore'
  | 'createRunHistoryStore'
  | 'scriptSandbox'
  | 'fileSource'
  | 'timer'
  | 'yamlSourceService'
  | 'specPointerService'
  | 'generatorVersion'
  | 'loadApiModel'
  | 'validatorSource'
> {
  /** Keeps two runs of one monitor from overlapping. */
  runLease: IRunLease;
  /** Draws the lease holder's name. */
  random: IRandom;
}
