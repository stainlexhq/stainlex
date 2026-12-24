import type { ConstantFileService } from '../services/constant-file.service.js';
import type { SharedFileService } from '../services/shared-file.service.js';
import type { GoClientFileService } from '../services/go-client-file.service.js';
import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoRuntimeFilesService } from '../services/go-runtime-files.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { ParamStructService } from '../services/param-struct.service.js';
import type { ResponseDeclaredNameService } from '../services/response-declared-name.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { UnionService } from '../services/union.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';

/**
 * The services `NameCollisionService` asks for the names each declaration takes: each lists the
 * names of what it writes.
 */
export interface IGoNameCollisionParts {
  /** Names the services and their constructors. */
  goNamingService: GoNamingService;
  /** Says what each declared model is written as. */
  responseTypeService: ResponseTypeService;
  /** Lists a response struct's, an enum's and a non-object model's names. */
  responseDeclaredNameService: ResponseDeclaredNameService;
  /** Lists a union's names. */
  unionService: UnionService;
  /** Builds the params structs and lists their names. */
  paramStructService: ParamStructService;
  /** Lists the constant package's names. */
  constantFileService: ConstantFileService;
  /** Lists the root names the runtime's files declare. */
  goRuntimeFilesService: GoRuntimeFilesService;
  /** Lists the root names `aliases.go` and the client declare. */
  goClientFileService: GoClientFileService;
  /** Lists the `$shared` models and the root aliases of their types. */
  sharedFileService: SharedFileService;
  /** Lists the names the pagination package and paged methods declare. */
  paginationSchemeService: PaginationSchemeService;
  /** Says what v1 writes each declared model as, and names its params and union forms (task 464). */
  v1TypeService: V1TypeService;
}
