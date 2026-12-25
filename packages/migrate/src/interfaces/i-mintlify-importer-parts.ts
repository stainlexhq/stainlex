import type { YamlEditService } from '@stainlex/source-positions';

import type { MintlifyConfigReaderService } from '../services/mintlify-config-reader.service.js';
import type { MintlifyOpenapiSectionService } from '../services/mintlify-openapi-section.service.js';

/**
 * The collaborators of `MintlifyConfigImporter`.
 */
export interface IMintlifyImporterParts {
  /** Reads `docs.json` and `mint.json`. */
  mintlifyConfigReaderService: MintlifyConfigReaderService;
  /** Builds the `openapi` section: overlay transforms, the sample switch and its languages. */
  mintlifyOpenapiSectionService: MintlifyOpenapiSectionService;
  /** Prints the planned `stainlex.yml`. */
  yamlEditService: YamlEditService;
}
