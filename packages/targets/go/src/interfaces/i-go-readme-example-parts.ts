import type { GoExampleTestService } from '../services/go-example-test.service.js';
import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoReadmeOptionBlockService } from '../services/go-readme-option-block.service.js';
import type { GoSourceService } from '../services/go-source.service.js';
import type { GoTestCallService } from '../services/go-test-call.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { V1PaginationSchemeService } from '../services/v1-pagination-scheme.service.js';

/** What `GoReadmeExampleService` writes the README's code blocks with. */
export interface IGoReadmeExampleParts {
  /** Finds each slot's method and values, and says what an example logs, as the usage test does. */
  goExampleTestService: GoExampleTestService;
  /** Writes each example's call. */
  goTestCallService: GoTestCallService;
  /** Names the result and the options. */
  goNamingService: GoNamingService;
  /** Aligns the client's option rows as gofmt does. */
  goSourceService: GoSourceService;
  /** Names a v2 page's items field. */
  paginationSchemeService: PaginationSchemeService;
  /** Names a v1 page's items field. */
  v1PaginationSchemeService: V1PaginationSchemeService;
  /** Writes the blocks whose calls end in request options. */
  goReadmeOptionBlockService: GoReadmeOptionBlockService;
}
