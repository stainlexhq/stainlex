import type { TestValueDeriverService } from '@stainlex/writer-kit';

import type { GoSourceService } from '../services/go-source.service.js';
import type { GoTypeService } from '../services/go-type.service.js';
import type { ParamTypeService } from '../services/param-type.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';

/** What `GoSampleValueService` writes the values of samples and tests with (R-M). */
export interface IGoSampleValueParts {
  /** Finds models and names enum constants. */
  goTypeService: GoTypeService;
  /** Types and names a v1 params field. */
  v1TypeService: V1TypeService;
  /** Types a v2 params field. */
  paramTypeService: ParamTypeService;
  /** Names a v2 params field. */
  responseTypeService: ResponseTypeService;
  /** Aligns a struct's fields as gofmt does. */
  goSourceService: GoSourceService;
  /** Derives the value of a field that a required object needs to be sent. */
  testValueDeriverService: TestValueDeriverService;
}
