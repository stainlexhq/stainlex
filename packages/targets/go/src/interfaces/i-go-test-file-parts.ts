import type {
  TestValueDeriverService,
  TestValueFindingService,
  TestValueMatchService,
} from '@stainlex/writer-kit';

import type { GoNamingService } from '../services/go-naming.service.js';
import type { GoSourceRenderer } from '../services/go-source-renderer.service.js';
import type { GoTestCallService } from '../services/go-test-call.service.js';

/** What `GoTestFileService` writes the generated tests with (M5b task 466). */
export interface IGoTestFileParts {
  /** Names the tests, their files and the client's options. */
  goNamingService: GoNamingService;
  /** Writes each test's call. */
  goTestCallService: GoTestCallService;
  /** Derives each endpoint test's values from the types (writer-kit, F35). */
  testValueDeriverService: TestValueDeriverService;
  /** Finds the operations no mock answers with success, by the rule every target shares. */
  testValueFindingService: TestValueFindingService;
  /** Judges whether the mock takes the value of a params model where the spec names another model. */
  testValueMatchService: TestValueMatchService;
  /** Lays out each test file as gofmt does. */
  goSourceRenderer: GoSourceRenderer;
}
