import {
  createTestValueModule,
  HttpSnippetService,
  SnippetValueService,
} from '@stainlex/writer-kit';

import type { ISdkJsonModule } from './interfaces/i-sdk-json-module.js';
import { SdkJsonMetadataService } from './services/sdk-json-metadata.service.js';
import { SdkJsonResourceService } from './services/sdk-json-resource.service.js';
import { SdkJsonSnippetService } from './services/sdk-json-snippet.service.js';
import { SdkJsonService } from './services/sdk-json.service.js';
import { StainlessPathService } from './services/stainless-path.service.js';

/** The target the curl snippet's values are derived for: none, as curl is target-neutral. */
const httpTarget = 'http';

/**
 * Wires `@stainlex/sdk-json` (F45, D172): the SDKJSON builder, its part services, and the curl
 * renderer it shares with no target.
 *
 * @returns the module. Its services are stateless, so one instance serves the whole run.
 * @remarks
 * Imported by core only, never by a target (R56): the builder needs every configured target's
 * snippet renderer, and only core holds them all.
 */
export function createSdkJsonModule(): ISdkJsonModule {
  const { parts, testValueDeriverService } = createTestValueModule(httpTarget);
  const httpSnippetService = new HttpSnippetService(
    new SnippetValueService(testValueDeriverService, parts.testValueFindingService),
  );
  const sdkJsonService = new SdkJsonService({
    sdkJsonResourceService: new SdkJsonResourceService(new StainlessPathService()),
    sdkJsonSnippetService: new SdkJsonSnippetService(httpSnippetService),
    sdkJsonMetadataService: new SdkJsonMetadataService(),
  });
  return { sdkJsonService };
}
