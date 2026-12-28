import { KeyPathService } from '@stainlex/config';

import { createCheckFileLoader } from './check-file-loader.wiring.js';
import type { IMonitorModuleParts } from './interfaces/i-monitor-module-parts.js';
import { BundleSizeService } from './services/bundle-size.service.js';
import { CheckFileDiagnosticService } from './services/check-file-diagnostic.service.js';
import { MonitorBundlePlanService } from './services/monitor-bundle-plan.service.js';
import { MonitorBundleRefusalService } from './services/monitor-bundle-refusal.service.js';
import { MonitorBundleService } from './services/monitor-bundle.service.js';
import { ResponseSchemaService } from './services/response-schema.service.js';

/**
 * Builds `monitor bundle` (F48, M16 design §6) over the parts it reads.
 *
 * @param parts - the YAML source service, file source and validator source the loader reads with, the SDK-model
 *   loader, the shared pointer service, the CLI version and the start directory.
 * @param bundleSizeService - measures the bundle before it is written; a spec passes one that reports a fixed size.
 * @returns the bundle service.
 */
export function createMonitorBundleService(
  parts: Pick<
    IMonitorModuleParts,
    | 'yamlSourceService'
    | 'fileSource'
    | 'validatorSource'
    | 'loadApiModel'
    | 'specPointerService'
    | 'generatorVersion'
    | 'startDirectory'
  >,
  bundleSizeService: BundleSizeService = new BundleSizeService(),
): MonitorBundleService {
  return new MonitorBundleService(
    createCheckFileLoader(parts.yamlSourceService, parts.fileSource, parts.validatorSource),
    new MonitorBundlePlanService(
      parts.fileSource,
      new ResponseSchemaService(parts.specPointerService),
      bundleSizeService,
      parts.generatorVersion,
    ),
    parts,
    new MonitorBundleRefusalService(
      new CheckFileDiagnosticService(new KeyPathService()),
      parts.startDirectory,
    ),
  );
}
