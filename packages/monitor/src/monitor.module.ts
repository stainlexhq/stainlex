import type { IMonitorCore } from './interfaces/i-monitor-core.js';
import type { IMonitorModuleParts } from './interfaces/i-monitor-module-parts.js';
import type { IMonitorRunnerParts } from './interfaces/i-monitor-runner-parts.js';
import type { IRunscopeImportOutcome } from './interfaces/i-runscope-import-outcome.js';
import { createCheckFileLoader } from './check-file-loader.wiring.js';
import { createMonitorBundleService } from './monitor-bundle.wiring.js';
import { createMonitorInitService } from './monitor-init.wiring.js';
import { createMonitorRunner } from './monitor-run.wiring.js';
import { runMonitorOnce } from './run-monitor-once.function.js';
import { monitorCheckFileSchema } from './schemas/monitor-check-file.schema.js';
import { monitorRunReportSchema } from './schemas/monitor-run-report.schema.js';
import { monitorSettingsFileSchema } from './schemas/monitor-settings.schema.js';
import { DenoSetupService } from './services/deno-setup.service.js';
import { GenerateChainService } from './services/generate-chain.service.js';
import { GenerateStepBuilderService } from './services/generate-step-builder.service.js';
import { MonitorExplainService } from './services/monitor-explain.service.js';
import { MonitorGenerateService } from './services/monitor-generate.service.js';
import { GlobalRandom } from './services/global.random.js';
import { MonitorDaemonService } from './services/monitor-daemon.service.js';
import { MonitorDashboardService } from './services/monitor-dashboard.service.js';
import { NoRunLease } from './services/no.run-lease.js';

/**
 * Builds the monitor from its parts (F48, design §3.3, appendix D.2): the one entry core's `monitor.wiring.ts` calls.
 *
 * @param parts - the bound ports and shared services the methods read.
 * @returns the monitor `IStainlexCore.monitor` exposes.
 * @remarks
 * The two schemas, `run` (with its state store, transitions and Slack notification, task 941), `daemon` (task 944),
 * `init`, `import runscope`, `generate`, `bundle` (M16), `setUpDeno` (R2), `explain` and `dashboard` (M17) are all
 * served (pre-flight C3). `import runscope` is wired when it is called: it alone needs the TypeScript compiler, 17 MB
 * of memory a daemon would hold for nothing.
 */
export function createMonitorModule(parts: IMonitorModuleParts): IMonitorCore {
  const initService = createMonitorInitService(parts);
  const monitorGenerateService = new MonitorGenerateService(
    parts.loadApiModel,
    new GenerateStepBuilderService(new GenerateChainService()),
    parts.startDirectory,
  );
  const checkFileLoader = createCheckFileLoader(
    parts.yamlSourceService,
    parts.fileSource,
    parts.validatorSource,
  );
  const monitorExplainService = new MonitorExplainService();
  const monitorBundleService = createMonitorBundleService(parts);
  const runnerParts: IMonitorRunnerParts = {
    ...parts,
    runLease: new NoRunLease(),
    random: new GlobalRandom(),
  };
  const monitorRunService = createMonitorRunner(runnerParts);
  const denoSetupService = new DenoSetupService(
    parts.httpRequester,
    parts.processRunner,
    parts.denoSetupEnvironment,
  );
  const monitorDaemonService = new MonitorDaemonService(monitorRunService, checkFileLoader, parts);
  const monitorDashboardService = new MonitorDashboardService(
    parts.createRunHistoryStore,
    parts.reportStore,
  );
  return {
    checkFileSchema: monitorCheckFileSchema,
    runReportSchema: monitorRunReportSchema,
    settingsFileSchema: monitorSettingsFileSchema,
    run: (request, signal) => monitorRunService.run(request, signal),
    runOnce: (request, signal) => runMonitorOnce(request, runnerParts, signal),
    daemon: (request, onRun, signal) => monitorDaemonService.run(request, onRun, signal),
    init: (request) => initService.init(request),
    importRunscope: async (request): Promise<IRunscopeImportOutcome> => {
      const { createRunscopeImportService } = await import('./runscope-import.wiring.js');
      return createRunscopeImportService(parts).importRunscope(request);
    },
    generate: (request) => monitorGenerateService.generate(request),
    bundle: (request) => monitorBundleService.bundle(request),
    setUpDeno: (request, listener, signal) => denoSetupService.setUp(request, listener, signal),
    explain: (report) => monitorExplainService.explain(report),
    dashboard: (request) => monitorDashboardService.write(request),
  };
}
