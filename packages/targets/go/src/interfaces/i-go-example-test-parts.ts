import type { SnippetValueService } from '@stainlex/writer-kit';

import type { GoNamingService } from '../services/go-naming.service.js';
import type { ResponseTypeService } from '../services/response-type.service.js';
import type { V1TypeService } from '../services/v1-type.service.js';
import type { GoSourceRenderer } from '../services/go-source-renderer.service.js';
import type { GoTestCallService } from '../services/go-test-call.service.js';

/** What `GoExampleTestService` writes `client_test.go` and `usage_test.go` with (M5b task 466). */
export interface IGoExampleTestParts {
  /** Writes each test's call. */
  goTestCallService: GoTestCallService;
  /** Lays out each test file as gofmt does. */
  goSourceRenderer: GoSourceRenderer;
  /** Names the variable a usage test assigns its result to. */
  goNamingService: GoNamingService;
  /** Names the v1 response field a usage test and a README example log. */
  v1TypeService: V1TypeService;
  /** Names the v2 response field a usage test and a README example log. */
  responseTypeService: ResponseTypeService;
  /** Reads an example's JSON values as the values a call writes, as the samples read them. */
  snippetValueService: SnippetValueService;
}
