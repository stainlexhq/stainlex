import type { IObjectTypeReference } from '@stainlex/sdk-model';

/**
 * The part an inline object and an object model share: what their fields are read from (F45, M20 task 1572).
 */
export type ObjectFields = Pick<
  IObjectTypeReference,
  'properties' | 'additionalProperties' | 'composedModels' | 'unmergedTypes' | 'objectConstraints'
>;
