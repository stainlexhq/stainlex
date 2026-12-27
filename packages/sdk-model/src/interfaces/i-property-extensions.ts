import type { IPropertyModel } from './i-property-model.js';

/**
 * What a property carries from its schema's documentation keywords and extensions
 * (`PropertyExtensionService.readPropertyExtensions`).
 */
export type PropertyExtensions = Pick<
  IPropertyModel,
  'example' | 'defaultValue' | 'paginationPurpose' | 'deprecation' | 'excludedTargets' | 'terraform'
>;
