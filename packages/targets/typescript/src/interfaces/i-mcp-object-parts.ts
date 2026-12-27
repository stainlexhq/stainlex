import type { IObjectTypeReference } from '@stainlex/sdk-model';

/** What the fields of an object come from, whether it is an inline object, a model, or the body of a method (F31). */
export type IMcpObjectParts = Pick<
  IObjectTypeReference,
  'additionalProperties' | 'composedModels' | 'isClosed' | 'properties' | 'unmergedTypes'
>;
