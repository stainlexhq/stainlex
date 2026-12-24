import type { SpecAnnotationConversionService } from '../services/spec-annotation-conversion.service.js';
import type { IAnnotationRule } from './i-annotation-rule.js';
import type { FernConfigFragmentService } from '../services/fern-config-fragment.service.js';
import type { FernProjectReaderService } from '../services/fern-project-reader.service.js';
import type { IgnoreFileService } from '../services/ignore-file.service.js';
import type { ImportedConfigMergeService } from '../services/imported-config-merge.service.js';
import type { ImportFindingService } from '../services/import-finding.service.js';
import type { ImportSpecGuessService } from '../services/import-spec-guess.service.js';
import type { OverlayTransformService } from '../services/overlay-transform.service.js';
import type { ITrackedFileLister } from '../ports/tracked-file-lister.port.js';
import type { YamlSourceService } from '@stainlex/source-positions';

/**
 * The collaborators of `FernConfigImporter` (M19 task 1517).
 */
export interface IFernConfigImporterParts {
  /** Parses the override and overlay files. */
  yamlSourceService: YamlSourceService;
  /** Reads the project's config files and reports what is not carried. */
  fernProjectReaderService: FernProjectReaderService;
  /** Maps the project to config keys. */
  fernConfigFragmentService: FernConfigFragmentService;
  /** The Fern annotation rule table, which the annotation engine runs over the spec (task 1518). */
  annotationRules: readonly IAnnotationRule[];
  /** Runs the rule table over the spec. */
  specAnnotationConversionService: SpecAnnotationConversionService;
  /** Translates `overlays` into transforms. */
  overlayTransformService: OverlayTransformService;
  /** Carries `.fernignore` into `keep_files`. */
  ignoreFileService: IgnoreFileService;
  /** Loads the spec and makes the bootstrap guess. */
  importSpecGuessService: ImportSpecGuessService;
  /** Lays the mapped keys over the guess and prints `stainlex.yml`. */
  importedConfigMergeService: ImportedConfigMergeService;
  /** Raises the `Import/*` findings. */
  importFindingService: ImportFindingService;
  /** Lists the files git tracks in an SDK repository. */
  trackedFileLister: ITrackedFileLister;
}
