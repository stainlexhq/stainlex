import type { SdkJsonMetadataService } from '../services/sdk-json-metadata.service.js';
import type { SdkJsonResourceService } from '../services/sdk-json-resource.service.js';
import type { SdkJsonSnippetService } from '../services/sdk-json-snippet.service.js';

/**
 * What `SdkJsonService` is built from: one service per part of the document (F45, D172).
 */
export interface ISdkJsonParts {
  /** Builds the resource tree and lists its methods and models. */
  sdkJsonResourceService: SdkJsonResourceService;
  /** Builds the snippets, the snippet responses and the declarations. */
  sdkJsonSnippetService: SdkJsonSnippetService;
  /** Builds the name, the security schemes and each language's package metadata. */
  sdkJsonMetadataService: SdkJsonMetadataService;
}
