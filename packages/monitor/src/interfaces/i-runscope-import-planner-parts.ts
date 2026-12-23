import type { CheckFileWriterService } from '../services/check-file-writer.service.js';
import type { RunscopeBucketMapperService } from '../services/runscope-bucket-mapper.service.js';
import type { RunscopeCheckAssemblerService } from '../services/runscope-check-assembler.service.js';
import type { RunscopeImportReportService } from '../services/runscope-import-report.service.js';
import type { RunscopeMarkerService } from '../services/runscope-marker.service.js';

/**
 * What `RunscopeImportPlannerService` is built from (F48 task 961, M17 task 1243), built by
 * `createRunscopeImportService`.
 */
export interface IRunscopeImportPlannerParts {
  /** Maps the environments, schedules and unknown keys. */
  bucketMapper: RunscopeBucketMapperService;
  /** Builds each check, its step markers in place, and moves its secrets. */
  checkAssembler: RunscopeCheckAssemblerService;
  /** Counts the fidelity and renders the report. */
  reportService: RunscopeImportReportService;
  /** Renders each check as YAML. */
  checkWriter: CheckFileWriterService;
  /** Places each check's `unconverted:` markers and finds every marker's line (M17 design 2 §8.6). */
  markers: RunscopeMarkerService;
}
