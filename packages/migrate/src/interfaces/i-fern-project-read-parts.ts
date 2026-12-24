import type { YamlSourceService } from '@stainlex/source-positions';

import type { FernConfigFileReaderService } from '../services/fern-config-file-reader.service.js';
import type { FernProjectMapperService } from '../services/fern-project-mapper.service.js';
import type { ImportFindingService } from '../services/import-finding.service.js';

/**
 * The collaborators of `FernProjectReaderService` (M19 task 1517).
 */
export interface IFernProjectReadParts {
  /** Parses the YAML config files with positions. */
  yamlSourceService: YamlSourceService;
  /** Reads Fern's three config files into typed shapes. */
  fernConfigFileReaderService: FernConfigFileReaderService;
  /** Maps the file's content to specs, targets and reviewers. */
  fernProjectMapperService: FernProjectMapperService;
  /** Raises the `Import/*` findings. */
  importFindingService: ImportFindingService;
}
