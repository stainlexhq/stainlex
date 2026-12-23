import type { GoV1DeclaredNameService } from '../services/go-v1-declared-name.service.js';
import type { ParamStructService } from '../services/param-struct.service.js';
import type { ResponseStructService } from '../services/response-struct.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';

/** The naming services `GoSurfacePositionService` names each written form with. */
export interface IGoSurfacePositionParts {
  /** Names v1's forms. */
  goV1DeclaredNameService: GoV1DeclaredNameService;
  /** Lists a v2 response struct's, enum's and union's names. */
  responseStructService: ResponseStructService;
  /** Builds and lists a v2 params struct's names. */
  paramStructService: ParamStructService;
  /** Says what kind a v2 model is written as, and a method's own response. */
  responseTypeService: ResponseTypeService;
}
