import type { TestValueDeriverService } from '@stainlex/writer-kit';

import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoServiceRenderer } from '../services/go-service-renderer.service.js';
import type { GoSourceService } from '../services/go-source.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { ParamTypeService } from '../services/param-type.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';

/** What `GoTestCallService` writes a generated test's call with (M5b task 466). */
export interface IGoTestCallParts {
  /** Names the services, methods and params types the call reaches. */
  goNamingService: GoNamingService;
  /** Writes a field's primitive on the surface, which decides whether a value can be written. */
  goTypeService: GoTypeService;
  /** Names a v1 params field. */
  v1TypeService: V1TypeService;
  /** Names a v2 params field. */
  responseTypeService: ResponseTypeService;
  /** Types a v2 params field. */
  paramTypeService: ParamTypeService;
  /** Aligns the params struct's fields as gofmt does. */
  goSourceService: GoSourceService;
  /** Decides whether the method returns a result beside its error, as its declaration does. */
  goServiceRenderer: GoServiceRenderer;
  /** Derives the value of a field that a required object needs to be sent. */
  testValueDeriverService: TestValueDeriverService;
}
