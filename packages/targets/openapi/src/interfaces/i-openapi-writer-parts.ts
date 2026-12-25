import type { CodeSampleFindingService } from '../services/code-sample-finding.service.js';
import type { CodeSampleSettingsService } from '../services/code-sample-settings.service.js';
import type { PublishedFileService } from '../services/published-file.service.js';

/** The services the OpenAPI writer publishes a spec with. */
export interface IOpenApiWriterParts {
  /** Finds the code sample settings that write nothing. */
  codeSampleFindingService: CodeSampleFindingService;
  /** Reads the code sample settings, with their defaults. */
  codeSampleSettingsService: CodeSampleSettingsService;
  /** Writes the spec files. */
  publishedFileService: PublishedFileService;
}
