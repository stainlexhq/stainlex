import { createHttpSnippetService } from '@stainlex/writer-kit';

import type { ISdkJsonModule } from './interfaces/i-sdk-json-module.js';
import { HttpDeclarationWriter } from './services/http-declaration.writer.js';
import { HttpObjectPartService } from './services/http-object-part.service.js';
import { HttpTypeDeclarationService } from './services/http-type-declaration.service.js';
import { SdkJsonMetadataService } from './services/sdk-json-metadata.service.js';
import { SdkJsonResourceService } from './services/sdk-json-resource.service.js';
import { SdkJsonSnippetService } from './services/sdk-json-snippet.service.js';
import { SdkJsonService } from './services/sdk-json.service.js';
import { StainlessPathService } from './services/stainless-path.service.js';

/**
 * Wires `@stainlex/sdk-json` (F45, D172): the SDKJSON builder, its part services, and the HTTP snippet
 * renderer it shares with no target.
 *
 * @returns the module. Its services are stateless, so one instance serves the whole run.
 * @remarks
 * Imported by core only, never by a target (R56): the builder needs every configured target's
 * snippet renderer, and only core holds them all.
 */
export function createSdkJsonModule(): ISdkJsonModule {
  const httpObjectPartService = new HttpObjectPartService();
  const sdkJsonService = new SdkJsonService({
    sdkJsonResourceService: new SdkJsonResourceService(new StainlessPathService()),
    sdkJsonSnippetService: new SdkJsonSnippetService(
      createHttpSnippetService(),
      new HttpDeclarationWriter(
        new HttpTypeDeclarationService(httpObjectPartService),
        httpObjectPartService,
      ),
    ),
    sdkJsonMetadataService: new SdkJsonMetadataService(),
  });
  return { sdkJsonService };
}
