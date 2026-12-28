import type { IMonitorModuleParts } from './interfaces/i-monitor-module-parts.js';
import { CheckFileWriterService } from './services/check-file-writer.service.js';
import { ImportItemBuilderService } from './services/import-item-builder.service.js';
import { ImportSecretService } from './services/import-secret.service.js';
import { JsonPathService } from './services/json-path.service.js';
import { LiteralRewriterService } from './services/literal-rewriter.service.js';
import { MonitorFileRewriterService } from './services/monitor-file-rewriter.service.js';
import { RunscopeAssertionMapperService } from './services/runscope-assertion-mapper.service.js';
import { RunscopeAuthMapperService } from './services/runscope-auth-mapper.service.js';
import { RunscopeBucketMapperService } from './services/runscope-bucket-mapper.service.js';
import { RunscopeBucketPullService } from './services/runscope-bucket-pull.service.js';
import { RunscopeCheckAssemblerService } from './services/runscope-check-assembler.service.js';
import { RunscopeEnvironmentMapperService } from './services/runscope-environment-mapper.service.js';
import { RunscopeExportReaderService } from './services/runscope-export-reader.service.js';
import { RunscopeExtractionMapperService } from './services/runscope-extraction-mapper.service.js';
import { RunscopeImportPlannerService } from './services/runscope-import-planner.service.js';
import { RunscopeImportReportService } from './services/runscope-import-report.service.js';
import { RunscopeImportService } from './services/runscope-import.service.js';
import { RunscopeMarkerService } from './services/runscope-marker.service.js';
import { RunscopeNotificationMapperService } from './services/runscope-notification-mapper.service.js';
import { RunscopePathMapperService } from './services/runscope-path-mapper.service.js';
import { RunscopePayloadMapperService } from './services/runscope-payload-mapper.service.js';
import { RunscopeScheduleMapperService } from './services/runscope-schedule-mapper.service.js';
import { RunscopeScriptMapperService } from './services/runscope-script-mapper.service.js';
import { RunscopeStepMapperService } from './services/runscope-step-mapper.service.js';
import { ScheduleService } from './services/schedule.service.js';
import { SecretShapeService } from './services/secret-shape.service.js';
import { TemplateParserService } from './services/template-parser.service.js';

/**
 * Builds `monitor import runscope` (F48 task 961): the reader, the pull over the bound HTTP requester, every mapper,
 * the secret mover, the report and the writer.
 *
 * @param parts - the bound ports and shared services; the clock, the HTTP requester and the generator version are
 *   used.
 * @returns the import service.
 */
export function createRunscopeImportService(
  parts: Pick<
    IMonitorModuleParts,
    'clock' | 'httpRequester' | 'generatorVersion' | 'startDirectory'
  >,
): RunscopeImportService {
  const itemBuilder = new ImportItemBuilderService();
  const importSecret = new ImportSecretService(
    new SecretShapeService(),
    new TemplateParserService(),
    itemBuilder,
    new MonitorFileRewriterService(new LiteralRewriterService()),
  );
  const pathMapper = new RunscopePathMapperService(itemBuilder, new JsonPathService());
  const authMapper = new RunscopeAuthMapperService(itemBuilder, importSecret);
  const payloadMapper = new RunscopePayloadMapperService(itemBuilder, authMapper);
  const stepMapper = new RunscopeStepMapperService(
    itemBuilder,
    payloadMapper,
    new RunscopeAssertionMapperService(itemBuilder, pathMapper),
    new RunscopeExtractionMapperService(itemBuilder, pathMapper),
  );
  const environmentMapper = new RunscopeEnvironmentMapperService(
    itemBuilder,
    payloadMapper,
    authMapper,
    new RunscopeNotificationMapperService(itemBuilder, importSecret),
  );
  const scriptMapper = new RunscopeScriptMapperService(itemBuilder);
  const reader = new RunscopeExportReaderService(parts.startDirectory);
  const planner = new RunscopeImportPlannerService({
    bucketMapper: new RunscopeBucketMapperService(
      itemBuilder,
      environmentMapper,
      new RunscopeScheduleMapperService(itemBuilder, new ScheduleService(), environmentMapper),
      scriptMapper,
    ),
    checkAssembler: new RunscopeCheckAssemblerService(
      stepMapper,
      scriptMapper,
      importSecret,
      itemBuilder,
    ),
    reportService: new RunscopeImportReportService(parts.clock),
    checkWriter: new CheckFileWriterService(parts.startDirectory ?? '.'),
    markers: new RunscopeMarkerService(),
  });
  return new RunscopeImportService(
    reader,
    new RunscopeBucketPullService(parts.httpRequester, reader),
    planner,
    parts,
  );
}
