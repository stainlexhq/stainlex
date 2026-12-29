import type { IConfigModule } from '@stainlex/config';
import type { IOpenapiModule } from '@stainlex/openapi';
import type { ModelNamingService, SdkModelBuilderService } from '@stainlex/sdk-model';

import type { ICommonParts } from './i-common-parts.js';

/**
 * What the generator shares with the rest of the core: the common parts and the source modules. None of it needs a
 * target writer. The config and openapi modules compile their schemas as they are made, so only a command that reads a
 * config or a spec has them made.
 */
export interface ISharedParts extends ICommonParts {
  /** Loads, validates and reports on the config. */
  configModule: IConfigModule;
  /** Loads the spec and locates its nodes. */
  openapiModule: IOpenapiModule;
  /** Builds the SDK model. */
  sdkModelBuilderService: SdkModelBuilderService;
  /** The one naming service the SDK model and the Postman collection's auth share. */
  modelNamingService: ModelNamingService;
}
