import { createCheckFileLoader } from './check-file-loader.wiring.js';
import type { IMonitorModuleParts } from './interfaces/i-monitor-module-parts.js';
import { CheckFileWriterService } from './services/check-file-writer.service.js';
import { MonitorInitService } from './services/monitor-init.service.js';
import { ScheduleService } from './services/schedule.service.js';

/**
 * Builds `monitor init` with the shared loader and a writer rooted at the start directory.
 *
 * @param parts - the bound ports and shared services; the YAML source service, the validator source, the
 *   start directory and the generator version are used.
 * @returns the init service.
 */
export function createMonitorInitService(parts: IMonitorModuleParts): MonitorInitService {
  return new MonitorInitService(
    createCheckFileLoader(parts.yamlSourceService, parts.fileSource, parts.validatorSource),
    new ScheduleService(),
    new CheckFileWriterService(parts.startDirectory ?? '.'),
    parts.generatorVersion,
  );
}
