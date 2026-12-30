import type { ModelWireUseService } from '@stainlex/sdk-model';

import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoReadmeExampleService } from '../services/go-readme-example.service.js';
import type { ModulePathService } from '../services/module-path.service.js';
import type { SurfaceSelectionService } from '../services/surface-selection.service.js';

/** What `GoReadmeService` writes the README and the samples with. */
export interface IGoReadmeParts {
  /** Resolves the module path, package name and `go` directive. */
  modulePathService: ModulePathService;
  /** Selects the surface the README is written for. */
  surfaceSelectionService: SurfaceSelectionService;
  /** Writes the code blocks that call an SDK method. */
  goReadmeExampleService: GoReadmeExampleService;
  /** Names a request's types and fields as Go writes them. */
  goNamingService: GoNamingService;
  /** Counts the bodies a v2 SDK holds whole as uses of their models. */
  modelWireUseService: ModelWireUseService;
}
