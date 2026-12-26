import type { ModelWireUseService } from '@stainlex/sdk-model';
import type { ILanguageProfile, SnippetCheckUnitService } from '@stainlex/writer-kit';

import type { ConstantFileService } from '../services/constant-file.service.js';
import type { GoClientFileService } from '../services/go-client-file.service.js';
import type { GoExampleTestService } from '../services/go-example-test.service.js';
import type { GoReadmeExampleService } from '../services/go-readme-example.service.js';
import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoPackageFilesService } from '../services/go-package-files.service.js';
import type { GoResourceFileService } from '../services/go-resource-file.service.js';
import type { GoRuntimeFilesService } from '../services/go-runtime-files.service.js';
import type { GoStreamHandlerRenderer } from '../services/go-stream-handler-renderer.service.js';
import type { GoStreamingMethodService } from '../services/go-streaming-method.service.js';
import type { GoTestFileService } from '../services/go-test-file.service.js';
import type { GoUnwritableShapeFinder } from '../services/go-unwritable-shape-finder.service.js';
import type { PaginationFileService } from '../services/pagination-file.service.js';
import type { ModulePathService } from '../services/module-path.service.js';
import type { SharedFileService } from '../services/shared-file.service.js';
import type { SurfaceSelectionService } from '../services/surface-selection.service.js';
import type { V1PaginationFileService } from '../services/v1-pagination-file.service.js';
import type { V1ResourceFileService } from '../services/v1-resource-file.service.js';
import type { GoSurfacePositionService } from '../services/go-surface-position.service.js';

/**
 * The services the Go writer composes.
 */
export interface IGoWriterParts {
  /** Refuses the shapes the writer does not write, and raises its findings. */
  goUnwritableShapeFinder: GoUnwritableShapeFinder;
  /** Resolves the module path and the `go` directive. */
  modulePathService: ModulePathService;
  /** Names a params field as Go writes it. */
  goNamingService: GoNamingService;
  /** Selects the Go surface. */
  surfaceSelectionService: SurfaceSelectionService;
  /** Writes the version, the aliases and the client slots. */
  goClientFileService: GoClientFileService;
  /** Writes each resource's file on v2. */
  goResourceFileService: GoResourceFileService;
  /** Writes `shared/shared.go` and the root aliases of its types on v2. */
  sharedFileService: SharedFileService;
  /** Writes `shared/constant/constants.go` on v2. */
  constantFileService: ConstantFileService;
  /** Writes the type files on v1. */
  v1ResourceFileService: V1ResourceFileService;
  /** Writes `packages/pagination/pagination.go` on v2. */
  paginationFileService: PaginationFileService;
  /** Writes `packages/pagination/pagination.go` on v1 (task 464-P). */
  v1PaginationFileService: V1PaginationFileService;
  /** Ships the runtime. */
  goRuntimeFilesService: GoRuntimeFilesService;
  /** Writes the `on_event` handlers into the stream runtime's loops. */
  goStreamHandlerRenderer: GoStreamHandlerRenderer;
  /** Lists the stream runtime files the SDK needs. */
  goStreamingMethodService: GoStreamingMethodService;
  /** Records the request use of the models v2 holds a body whole as (task 639). */
  modelWireUseService: ModelWireUseService;
  /** Writes `go.mod`, the scripts and the CI file (task 466). */
  goPackageFilesService: GoPackageFilesService;
  /** Writes the endpoint tests and lists what they leave out (task 466). */
  goTestFileService: GoTestFileService;
  /** Writes `client_test.go` and `usage_test.go` from the README examples (task 466). */
  goExampleTestService: GoExampleTestService;
  /** Lists the README code blocks left out, which the profile's README writes the rest of. */
  goReadmeExampleService: GoReadmeExampleService;
  /** The target's language profile. */
  goLanguageProfile: ILanguageProfile;
  /** Writes the surface-positions sidecar (F41, design 3 §10.2). */
  goSurfacePositionService: GoSurfacePositionService;
  /** Turns every generated snippet into a compile unit for the snippet check (F36, task 717). */
  snippetCheckUnitService: SnippetCheckUnitService;
}
