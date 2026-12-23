import type { IPaginationPropertyModel, IPaginationSchemeModel } from '@stainlex/sdk-model';

/**
 * The fields a holder holds, one level under it, in config order.
 *
 * @param scheme - the scheme.
 * @param holder - a top-level response field.
 * @returns its fields; empty for a field that holds none.
 */
export const listHolderFields = (
  scheme: IPaginationSchemeModel,
  holder: IPaginationPropertyModel,
): IPaginationPropertyModel[] =>
  scheme.responseProperties.filter(
    ({ path, isItemField }) => !isItemField && path.length === 2 && path[0] === holder.path[0],
  );

/**
 * Whether a response field holds others: a top-level page field with no purpose whose own fields
 * are nested one level under it, as GG's `meta` (GG:packages/pagination/pagination.go:961-975@b5bb6af9)
 * and CG's `result_info` and `result` (CG:packages/pagination/pagination.go:17-36, 312-336@08b721e2).
 *
 * @param property - a response field.
 * @param scheme - its scheme.
 * @returns whether the page holds it as a struct.
 */
export const isPageHolder = (
  property: IPaginationPropertyModel,
  scheme: IPaginationSchemeModel,
): boolean =>
  property.path.length === 1 &&
  property.paginationPurpose === null &&
  !property.isItemField &&
  listHolderFields(scheme, property).length > 0;

/**
 * A scheme as each kind's checks read it: its holders set aside and each field nested in one read
 * at its leaf, so a check of the pinned top-level forms admits the same purposes one level down.
 * Which fields may be nested at all is `listNestedFieldProblems`'s.
 *
 * @param scheme - a scheme.
 * @returns the scheme with its response fields flattened.
 */
export const toLeafScheme = (scheme: IPaginationSchemeModel): IPaginationSchemeModel => ({
  ...scheme,
  responseProperties: scheme.responseProperties
    .filter((property) => !isPageHolder(property, scheme))
    .map((property) =>
      !property.isItemField && property.path.length === 2
        ? { ...property, path: property.path.slice(1) }
        : property,
    ),
});

/**
 * Lists the nested fields Go does not write, the same on both surfaces: a nested request field
 * (no pin sends one: v1 notes K's dotted key), a response field nested more than one level, a
 * nested `has_next_page` (no pin shows one), an item field other than a top-level `cursor_item_id`.
 *
 * @param scheme - a scheme.
 * @returns the problems, one per field.
 */
export const listNestedFieldProblems = (scheme: IPaginationSchemeModel): string[] =>
  [
    ...scheme.requestProperties.filter(({ path }) => path.length > 1),
    ...scheme.responseProperties.filter(({ path, isItemField, paginationPurpose }) =>
      isItemField
        ? paginationPurpose !== 'cursor_item_id' || path.length > 1
        : path.length > 2 || (path.length === 2 && paginationPurpose === 'has_next_page'),
    ),
  ].map(({ wireName }) => `field ${wireName} is nested or per item`);
