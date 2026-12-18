import { createCheckFileLoader } from './check-file-loader.wiring.js';
import type { IMonitorRunnerParts } from './interfaces/i-monitor-runner-parts.js';
import { CheckRunService } from './services/check-run.service.js';
import { MonitorRunService } from './services/monitor-run.service.js';
import { NotificationService } from './services/notification.service.js';
import { StepExecutorService } from './services/step-executor.service.js';

/**
 * Builds the run path (F48, M16 appendix §A.2): the one construction of `MonitorRunService`, which
 * `createMonitorModule` and `runMonitorOnce` both call.
 *
 * @param parts - the bound ports; none is a Node built-in, and this file imports nothing from `node:*`.
 * @returns the service that runs the selected checks, delivers the alerts and writes the state and the report.
 */
export function createMonitorRunner(parts: IMonitorRunnerParts): MonitorRunService {
  return new MonitorRunService(
    createCheckFileLoader(parts.yamlSourceService, parts.fileSource, parts.validatorSource),
    new CheckRunService(
      new StepExecutorService(
        parts.httpRequester,
        parts.timer,
        parts.scriptSandbox,
        parts.specPointerService,
      ),
      parts.timer,
      parts.monotonicClock,
      parts.generatorVersion,
    ),
    new NotificationService(parts.alertChannels, parts.timer),
    parts,
  );
}
