import type { IAnnotationRule } from './i-annotation-rule.js';
import type { ImportedConfigMergeService } from '../services/imported-config-merge.service.js';
import type { IgnoreFileService } from '../services/ignore-file.service.js';
import type { ImportSpecGuessService } from '../services/import-spec-guess.service.js';
import type { SpeakeasyImportFilesService } from '../services/speakeasy-import-files.service.js';
import type { SpeakeasyFindingService } from '../services/speakeasy-finding.service.js';
import type { SpeakeasyGenMappingService } from '../services/speakeasy-gen-mapping.service.js';
import type { SpeakeasyImportChecklistService } from '../services/speakeasy-import-checklist.service.js';
import type { SpeakeasyOverlayService } from '../services/speakeasy-overlay.service.js';
import type { SpeakeasyProjectReaderService } from '../services/speakeasy-project-reader.service.js';
import type { SpeakeasySpecPrepareService } from '../services/speakeasy-spec-prepare.service.js';
import type { SpeakeasyTargetSelectionService } from '../services/speakeasy-target-selection.service.js';
import type { SpeakeasyWorkflowMappingService } from '../services/speakeasy-workflow-mapping.service.js';
import type { SpecAnnotationConversionService } from '../services/spec-annotation-conversion.service.js';

/**
 * The collaborators of `SpeakeasyConfigImporter`.
 */
export interface ISpeakeasyImporterParts {
  /** Reads the Speakeasy files. */
  speakeasyProjectReaderService: SpeakeasyProjectReaderService;
  /** Lists and picks the target. */
  speakeasyTargetSelectionService: SpeakeasyTargetSelectionService;
  /** Maps `workflow.yaml`. */
  speakeasyWorkflowMappingService: SpeakeasyWorkflowMappingService;
  /** Maps `gen.yaml`. */
  speakeasyGenMappingService: SpeakeasyGenMappingService;
  /** Translates the overlays. */
  speakeasyOverlayService: SpeakeasyOverlayService;
  /** Lists the steps outside the repository. */
  speakeasyImportChecklistService: SpeakeasyImportChecklistService;
  /** Raises the findings of the importer's own checks. */
  speakeasyFindingService: SpeakeasyFindingService;
  /** Carries `.genignore` into `keep_files`. */
  ignoreFileService: IgnoreFileService;
  /** Loads the spec and guesses a config for it. */
  importSpecGuessService: ImportSpecGuessService;
  /** Reads the spec's `x-speakeasy-*` annotations. */
  specAnnotationConversionService: SpecAnnotationConversionService;
  /** Readies the spec data for the rules: extension rewrites, global refs and server ids. */
  speakeasySpecPrepareService: SpeakeasySpecPrepareService;
  /** Lays the mapped keys over the guess and prints `stainlex.yml`. */
  importedConfigMergeService: ImportedConfigMergeService;
  /** Plans the workspace file and the seeded release manifest. */
  speakeasyImportFilesService: SpeakeasyImportFilesService;
  /** The rows that convert `x-speakeasy-*` annotations (`speakeasyAnnotationRules`). */
  annotationRules: readonly IAnnotationRule[];
  /**
   * The files git tracks in the repository, relative to its root and POSIX, which a `.genignore` glob
   * expands against.
   *
   * @param repositoryDirectory - the repository root, absolute.
   * @returns the tracked files.
   */
  listTrackedFiles(repositoryDirectory: string): Promise<readonly string[]>;
}
