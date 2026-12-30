import { createTestValueModule, SnippetValueService } from '@stainlex/writer-kit';

import { goTarget } from './constants/go-target.constant.js';
import type { IGoSharedServices } from './interfaces/i-go-shared-services.js';
import type { IGoWriterParts } from './interfaces/i-go-writer-parts.js';
import { GoExampleTestService } from './services/go-example-test.service.js';
import { GoReadmeExampleService } from './services/go-readme-example.service.js';
import { GoReadmeOptionBlockService } from './services/go-readme-option-block.service.js';
import { GoPackageFilesService } from './services/go-package-files.service.js';
import { GoScriptsService } from './services/go-scripts.service.js';
import { GoServiceRenderer } from './services/go-service-renderer.service.js';
import { GoTestCallService } from './services/go-test-call.service.js';
import { GoTestFileService } from './services/go-test-file.service.js';

/**
 * Builds the services that write the Go repository's generated tests, scripts and CI file (M5b task
 * 466): the endpoint tests, the README example tests, the README's own code blocks and the package files around `go.mod`.
 *
 * @param shared - the services `createGoModule` built once.
 * @returns the four writers, as the writer's parts name them. The service renderer the calls read
 *   each method's result from is their own instance of the writer's, which is stateless, as the
 *   language profile's is (`createGoLanguageProfile`).
 */
export function createGoTestServices(
  shared: IGoSharedServices,
): Pick<
  IGoWriterParts,
  'goPackageFilesService' | 'goTestFileService' | 'goExampleTestService' | 'goReadmeExampleService'
> {
  const { goNamingService, goSourceRenderer } = shared;
  const { parts, testValueDeriverService } = createTestValueModule(goTarget);
  const goTestCallService = new GoTestCallService({
    ...shared,
    testValueDeriverService,
    goServiceRenderer: new GoServiceRenderer(shared),
  });
  const goExampleTestService = new GoExampleTestService({
    ...shared,
    goTestCallService,
    snippetValueService: new SnippetValueService(
      testValueDeriverService,
      parts.testValueFindingService,
    ),
  });
  return {
    goPackageFilesService: new GoPackageFilesService(new GoScriptsService()),
    goTestFileService: new GoTestFileService({
      goNamingService,
      goTestCallService,
      testValueDeriverService,
      testValueFindingService: parts.testValueFindingService,
      testValueMatchService: parts.testValueMatchService,
      goSourceRenderer,
    }),
    goExampleTestService,
    goReadmeExampleService: new GoReadmeExampleService({
      ...shared,
      goTestCallService,
      goExampleTestService,
      goReadmeOptionBlockService: new GoReadmeOptionBlockService(
        goTestCallService,
        shared.goSourceService,
      ),
    }),
  };
}
