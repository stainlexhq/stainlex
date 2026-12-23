import type { IPaginationPropertyModel } from '@stainlex/sdk-model';

/**
 * Finds a scheme's field of one pagination purpose.
 *
 * @param properties - the scheme's request or response properties.
 * @param purpose - the purpose, for example `next_cursor_field`.
 * @returns the field, or `undefined` when the scheme has none.
 */
export const findPagePurpose = (
  properties: readonly IPaginationPropertyModel[],
  purpose: string,
): IPaginationPropertyModel | undefined =>
  properties.find(({ paginationPurpose }) => paginationPurpose === purpose);

/**
 * A field's selector from the page `r`: each segment of its path named as Go names a field,
 * joined by dots, for example `PageInfo.After` (K:pagination.go:61@4b86a0d).
 *
 * @param property - a response field.
 * @param toName - names one wire segment as an exported Go field.
 * @returns the selector.
 */
export const toPageSelector = (
  property: IPaginationPropertyModel,
  toName: (wireName: string) => string,
): string => property.path.map(toName).join('.');

/**
 * A scheme's fields as `<purpose>:<path>`, sorted and joined by commas, a field with no purpose
 * as `holder`, for matching against a pinned form's placements.
 *
 * @param properties - the scheme's request or response properties.
 * @returns the placement.
 */
export const toPagePlacement = (properties: readonly IPaginationPropertyModel[]): string =>
  properties
    .map(({ path, paginationPurpose }) => `${paginationPurpose ?? 'holder'}:${path.join('.')}`)
    .sort()
    .join(',');
