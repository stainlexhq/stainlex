import type { ConstantFileService } from '../services/constant-file.service.js';
import type { GoClientFileService } from '../services/go-client-file.service.js';
import type { GoRuntimeFilesService } from '../services/go-runtime-files.service.js';
import type { ResponseDeclaredNameService } from '../services/response-declared-name.service.js';
import type { ResponseStructService } from '../services/response-struct.service.js';
import type { UnionService } from '../services/union.service.js';
import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoSourceRenderer } from '../services/go-source-renderer.service.js';
import type { GoSourceService } from '../services/go-source.service.js';
import type { GoStreamingMethodService } from '../services/go-streaming-method.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { PaginationFileService } from '../services/pagination-file.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { ParamStructService } from '../services/param-struct.service.js';
import type { ParamTypeService } from '../services/param-type.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { V1PaginationSchemeService } from '../services/v1-pagination-scheme.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';

/**
 * The services, stateless between calls, that `createGoModule` builds once and hands to every writer that needs them.
 */
export interface IGoSharedServices {
  /** Names every Go declaration. */
  goNamingService: GoNamingService;
  /** Writes the v2 types and the primitives both surfaces share. */
  goTypeService: GoTypeService;
  /** Aligns, wraps and imports as gofmt does. */
  goSourceService: GoSourceService;
  /** Lays out structs and value blocks as gofmt does. */
  goSourceRenderer: GoSourceRenderer;
  /** Writes the v1 types. */
  v1TypeService: V1TypeService;
  /** Writes the v2 response types. */
  responseTypeService: ResponseTypeService;
  /** The v2 params field type rule (task 449). */
  paramTypeService: ParamTypeService;
  /** Writes the v2 params structs. */
  paramStructService: ParamStructService;
  /** Writes `shared/constant/constants.go` and finds its constants. */
  constantFileService: ConstantFileService;
  /** Writes the v2 flattened response unions. */
  unionService: UnionService;
  /** Decides which schemes and paged methods are written. */
  paginationSchemeService: PaginationSchemeService;
  /** Decides which schemes and paged methods v1 writes (task 464-P). */
  v1PaginationSchemeService: V1PaginationSchemeService;
  /** Writes and refuses the streaming methods. */
  goStreamingMethodService: GoStreamingMethodService;
  /** Writes `packages/pagination/pagination.go`. */
  paginationFileService: PaginationFileService;
  /** Writes the v2 response structs and enums. */
  responseStructService: ResponseStructService;
  /** Lists the names the v2 response structs, enums and unions declare. */
  responseDeclaredNameService: ResponseDeclaredNameService;
  /** Writes `go.mod`, the version, the aliases and the client slots. */
  goClientFileService: GoClientFileService;
  /** Ships the runtime. */
  goRuntimeFilesService: GoRuntimeFilesService;
}
