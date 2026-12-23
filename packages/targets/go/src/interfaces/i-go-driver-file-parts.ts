import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoStreamingMethodService } from '../services/go-streaming-method.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { SurfaceSelectionService } from '../services/surface-selection.service.js';
import type { V1PaginationSchemeService } from '../services/v1-pagination-scheme.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';
import type { GoWriter } from '../services/go.writer.js';

/**
 * The writer's services the driver's `calls.go` is written with, so it names, types and selects
 * the surface as the SDK's own files do.
 */
export interface IGoDriverFileParts {
  /** Names the client's resources, methods, params, options and environments. */
  goNamingService: GoNamingService;
  /** Types a positional path argument. */
  goTypeService: GoTypeService;
  /** Says what a method returns on v2. */
  responseTypeService: ResponseTypeService;
  /** Says what a method returns on v1. */
  v1TypeService: V1TypeService;
  /** Names a paginated method's auto-paging twin and resolves its page. */
  paginationSchemeService: PaginationSchemeService;
  /** Decides which schemes and paged methods v1 writes (task 464-P). */
  v1PaginationSchemeService: V1PaginationSchemeService;
  /** Names a streaming method and its event type. */
  goStreamingMethodService: GoStreamingMethodService;
  /** Selects the surface the SDK is written on. */
  surfaceSelectionService: SurfaceSelectionService;
  /** Turns the SDK model into the one the SDK is written from (`GoWriter.toWrittenModel`). */
  goWriter: GoWriter;
}
