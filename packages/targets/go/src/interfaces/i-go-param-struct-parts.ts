import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoSourceService } from '../services/go-source.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { ParamTypeService } from '../services/param-type.service.js';
import type { ResponseDeclaredNameService } from '../services/response-declared-name.service.js';
import type { ResponseStructService } from '../services/response-struct.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';

/**
 * The services `ParamStructService` writes the v2 params structs with.
 */
export interface IGoParamStructParts {
  /** Writes the params field types. */
  paramTypeService: ParamTypeService;
  /** Names fields. */
  responseTypeService: ResponseTypeService;
  /** Writes an inline enum and reads an enum field's values. */
  responseStructService: ResponseStructService;
  /** Lists an inline enum's names. */
  responseDeclaredNameService: ResponseDeclaredNameService;
  /** Names a method's params type. */
  goNamingService: GoNamingService;
  /** Names a params form. */
  goTypeService: GoTypeService;
  /** Aligns and wraps as gofmt does. */
  goSourceService: GoSourceService;
}
