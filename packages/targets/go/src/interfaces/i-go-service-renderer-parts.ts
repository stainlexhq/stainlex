import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoSourceService } from '../services/go-source.service.js';
import type { GoStreamingMethodService } from '../services/go-streaming-method.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';

/**
 * The services `GoServiceRenderer` writes a resource's service and methods with.
 */
export interface IGoServiceRendererParts {
  /** Names the service, its constructor, methods, params and arguments. */
  goNamingService: GoNamingService;
  /** Writes a positional path argument's type on both surfaces. */
  goTypeService: GoTypeService;
  /** Writes a method's result type on v2. */
  responseTypeService: ResponseTypeService;
  /** Writes a method's result type on v1. */
  v1TypeService: V1TypeService;
  /** Wraps the doc comments as gofmt leaves them. */
  goSourceService: GoSourceService;
  /** Names a paged method's page and auto-pager. */
  paginationSchemeService: PaginationSchemeService;
  /** Names and writes a streaming method's result. */
  goStreamingMethodService: GoStreamingMethodService;
}
