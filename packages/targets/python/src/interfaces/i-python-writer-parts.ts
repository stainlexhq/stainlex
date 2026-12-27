import type { SnippetCheckUnitService } from '@stainlex/writer-kit';

import type { ClientFileService } from '../services/client-file.service.js';
import type { ClientSecurityService } from '../services/client-security.service.js';
import type { ModelFileService } from '../services/model-file.service.js';
import type { PackageFileService } from '../services/package-file.service.js';
import type { PaginationFileService } from '../services/pagination-file.service.js';
import type { ParamsFileService } from '../services/params-file.service.js';
import type { PyprojectFileService } from '../services/pyproject-file.service.js';
import type { PythonTestFileService } from '../services/python-test-file.service.js';
import type { PythonScriptsService } from '../services/python-scripts.service.js';
import type { PythonNamingOverrideService } from '../services/python-naming-override.service.js';
import type { PythonLayoutService } from '../services/python-layout.service.js';
import type { PythonSurfacePositionService } from '../services/python-surface-position.service.js';
import type { PythonUnwritableShapeFinder } from '../services/python-unwritable-shape-finder.service.js';
import type { RepositoryToolingFileService } from '../services/repository-tooling-file.service.js';
import type { ResourceFileService } from '../services/resource-file.service.js';
import type { RuntimeFilesService } from '../services/runtime-files.service.js';
import type { RuntimeTemplateService } from '../services/runtime-template.service.js';
import type { WebhookFileService } from '../services/webhook-file.service.js';
import type { TypesIndexService } from '../services/types-index.service.js';

/**
 * The services the Python writer is built from, besides its profile and formatter.
 */
export interface IPythonWriterParts {
  /** Names the package and lists what is written. */
  pythonLayoutService: PythonLayoutService;
  /** Renames the models a `python` `type_name` renames, before anything is listed or written. */
  pythonNamingOverrideService: PythonNamingOverrideService;
  /** Lists the shapes the writer refuses, and its catalogued findings. */
  pythonUnwritableShapeFinder: PythonUnwritableShapeFinder;
  /** Writes `_client.py`. */
  clientFileService: ClientFileService;
  /** Writes the package's `__init__`, version and constants modules. */
  packageFileService: PackageFileService;
  /** Writes `pyproject.toml`. */
  pyprojectFileService: PyprojectFileService;
  /** Writes `.python-version`, `Brewfile` and `noxfile.py`. */
  repositoryToolingFileService: RepositoryToolingFileService;
  /** Writes `scripts/` and the CI file. */
  pythonScriptsService: PythonScriptsService;
  /** Writes the resource modules. */
  resourceFileService: ResourceFileService;
  /** Writes the declared models and their params twins under `types/`. */
  modelFileService: ModelFileService;
  /** Writes the methods' params types under `types/`. */
  paramsFileService: ParamsFileService;
  /** Writes `pagination.py`. */
  paginationFileService: PaginationFileService;
  /** Writes the webhooks resource and its event union module. */
  webhookFileService: WebhookFileService;
  /** Writes `types/__init__.py` and `types/shared/__init__.py`. */
  typesIndexService: TypesIndexService;
  /** Says whether the SDK ships `_oauth.py`. */
  clientSecurityService: ClientSecurityService;
  /** Reads the runtime core and the templates. */
  runtimeFilesService: RuntimeFilesService;
  /** Fills the slots of `_response.py` and `_streaming.py`. */
  runtimeTemplateService: RuntimeTemplateService;
  /** Writes the SDK's test suite (task 421). */
  pythonTestFileService: PythonTestFileService;
  /** Writes the surface-positions sidecar (F41, design 3 §10.2). */
  pythonSurfacePositionService: PythonSurfacePositionService;
  /** Turns every generated snippet into a compile unit for the snippet check (F36, task 717). */
  snippetCheckUnitService: SnippetCheckUnitService;
}
