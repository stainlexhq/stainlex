import { CliTargetModelService } from './services/cli-target-model.service.js';
import { JsrPublishingModelService } from './services/jsr-publishing-model.service.js';
import { RegistryPublishingModelService } from './services/registry-publishing-model.service.js';
import { TargetOptionModelService } from './services/target-option-model.service.js';
import { TypeScriptTargetModelService } from './services/typescript-target-model.service.js';

/**
 * Wires the service that reads each target's package, options and registries (F22, F23, F30, F31, F39).
 *
 * @returns the service.
 */
export const createTargetOptionModelService = (): TargetOptionModelService =>
  new TargetOptionModelService(
    new TypeScriptTargetModelService(),
    new CliTargetModelService(),
    new RegistryPublishingModelService(new JsrPublishingModelService()),
  );
