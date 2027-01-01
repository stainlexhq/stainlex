import type { ISdkModel, ModelWireUseService } from '@stainlex/sdk-model';

import { listWholeBodyModelNames } from './go-written-scope.constant.js';

/**
 * Counts each model v2 holds a body whole as (`listWholeBodyModelNames`), and those it holds, as used by
 * requests, which the SDK model does not, since it flattens the body.
 *
 * @param model - the SDK model of a v2 SDK.
 * @param modelWireUseService - records the uses.
 * @returns the model, the same object when no body is held whole.
 */
export const recordWholeBodyUse = (
  model: ISdkModel,
  modelWireUseService: ModelWireUseService,
): ISdkModel => {
  const { client, models, resources } = model;
  const names = listWholeBodyModelNames(client, resources);
  const tree = { resources, clientMethods: client.methods };
  return names.length === 0
    ? model
    : { ...model, models: modelWireUseService.recordWireUse(tree, models, names) };
};
