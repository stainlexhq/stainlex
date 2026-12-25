import { StainlessFileScanService } from '@stainlex/config';
import { SpecPointerService, TransformTargetService } from '@stainlex/openapi';
import type { GitRepositoryService } from '@stainlex/repo';
import { YamlEditService, type YamlSourceService } from '@stainlex/source-positions';

import type { IConfigImporter } from './ports/config-importer.port.js';
import { MigrationRewriteService } from './services/migration-rewrite.service.js';
import { MintlifyConfigImporter } from './services/mintlify.config-importer.js';
import { MintlifyConfigReaderService } from './services/mintlify-config-reader.service.js';
import { MintlifyOpenapiSectionService } from './services/mintlify-openapi-section.service.js';
import { OverlayTransformService } from './services/overlay-transform.service.js';
import { StainlessConfigDerivationService } from './services/stainless-config-derivation.service.js';
import { StainlessImportChecklistService } from './services/stainless-import-checklist.service.js';
import { StainlessImportSourceService } from './services/stainless-import-source.service.js';
import { StainlessWorkspaceRewriteService } from './services/stainless-workspace-rewrite.service.js';
import { StainlessConfigImporter } from './services/stainless.config-importer.js';

/**
 * Wires the config importers, one per import source (M19 design §4.1): a new source is one line here.
 *
 * @param gitRepositoryService - the git service the Stainless checklist's `git grep` runs through.
 * @param yamlSourceService - parses the files the importers read.
 * @returns the importers, in the order `init` detects them.
 */
export function createConfigImporters(
  gitRepositoryService: GitRepositoryService,
  yamlSourceService: YamlSourceService,
): readonly IConfigImporter[] {
  const specPointerService = new SpecPointerService();
  const yamlEditService = new YamlEditService();
  return [
    new StainlessConfigImporter({
      stainlessImportSourceService: new StainlessImportSourceService(new StainlessFileScanService()),
      stainlessConfigDerivationService: new StainlessConfigDerivationService(
        new MigrationRewriteService(yamlEditService),
      ),
      stainlessWorkspaceRewriteService: new StainlessWorkspaceRewriteService(),
      stainlessImportChecklistService: new StainlessImportChecklistService(gitRepositoryService),
    }),
    new MintlifyConfigImporter({
      mintlifyConfigReaderService: new MintlifyConfigReaderService(yamlSourceService),
      mintlifyOpenapiSectionService: new MintlifyOpenapiSectionService(
        yamlSourceService,
        new OverlayTransformService(
          new TransformTargetService(specPointerService),
          specPointerService,
        ),
      ),
      yamlEditService,
    }),
  ];
}
