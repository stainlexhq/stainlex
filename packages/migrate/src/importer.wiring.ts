import { SpecPointerService, TransformTargetService } from '@stainlex/openapi';
import { YamlEditService, type YamlSourceService } from '@stainlex/source-positions';

import type { IConfigImporter } from './ports/config-importer.port.js';
import { MintlifyConfigImporter } from './services/mintlify.config-importer.js';
import { MintlifyConfigReaderService } from './services/mintlify-config-reader.service.js';
import { MintlifyOpenapiSectionService } from './services/mintlify-openapi-section.service.js';
import { OverlayTransformService } from './services/overlay-transform.service.js';

/**
 * Wires the config importers, one per import source (M19 design §4.1): a new source is one line here.
 *
 * @param yamlSourceService - parses the files the importers read.
 * @returns the importers, in the order `init` detects them.
 */
export function createConfigImporters(
  yamlSourceService: YamlSourceService,
): readonly IConfigImporter[] {
  const specPointerService = new SpecPointerService();
  return [
    new MintlifyConfigImporter({
      mintlifyConfigReaderService: new MintlifyConfigReaderService(yamlSourceService),
      mintlifyOpenapiSectionService: new MintlifyOpenapiSectionService(
        yamlSourceService,
        new OverlayTransformService(
          new TransformTargetService(specPointerService),
          specPointerService,
        ),
      ),
      yamlEditService: new YamlEditService(),
    }),
  ];
}
