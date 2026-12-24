import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoServiceRenderer } from '../services/go-service-renderer.service.js';
import type { GoSourceService } from '../services/go-source.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { V1StructService } from '../services/v1-struct.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';
import type { V1UnionService } from '../services/v1-union.service.js';

/**
 * The services `V1ResourceFileService` writes a v1 resource file with.
 */
export interface IGoV1ResourceFileParts {
  /** Names each file and params type. */
  goNamingService: GoNamingService;
  /** Says what each declared model is written as. */
  v1TypeService: V1TypeService;
  /** Names a declared model's params form. */
  goTypeService: GoTypeService;
  /** Writes the service and its methods, shared with v2. */
  goServiceRenderer: GoServiceRenderer;
  /** Writes structs, params and enums. */
  v1StructService: V1StructService;
  /** Writes unions and `shared/union.go`. */
  v1UnionService: V1UnionService;
  /** Writes the import declaration. */
  goSourceService: GoSourceService;
}
