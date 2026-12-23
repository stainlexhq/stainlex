import type { IPaginationPropertyModel, IPaginationSchemeModel } from '@stainlex/sdk-model';

import type { IPythonField } from '../interfaces/i-python-field.js';
import { findHeaderCoercion, isLinkHeader } from './python-page-build.constant.js';

/**
 * Lists the response fields of a scheme directly under a path: the page's own for `[]`, a holder's
 * own for its path. An item's field is none of them.
 *
 * @param scheme - the scheme, whose response fields come in config order.
 * @param parentPath - the wire names from the body down to the parent.
 * @returns the fields, in config order.
 */
export function listChildFields(
  { responseProperties }: IPaginationSchemeModel,
  parentPath: readonly string[],
): IPaginationPropertyModel[] {
  return responseProperties.filter(
    ({ isItemField, path }) =>
      !isItemField &&
      path.length === parentPath.length + 1 &&
      parentPath.every((wireName, index) => path[index] === wireName),
  );
}

/**
 * One response property as a field of the page or of a holder, written as a model field is, with no
 * docstring: a page's fields have none (`A pagination.py:13-17@40155da`).
 *
 * @param property - the property.
 * @returns the field.
 */
export function toPageClassField(property: IPaginationPropertyModel): IPythonField {
  return {
    name: property.wireName,
    wireName: property.wireName,
    type: property.type,
    isRequired: property.isRequired,
    location: null,
    description: null,
  };
}

/**
 * Why no page sets a field from its header: a type no page coerces, or a field in a holder, which
 * `build` sets on the page alone (`TP src/modern_treasury/pagination.py:43-52@2ea32535`).
 *
 * @returns the problem, or `null` for a field read from the body or one a page sets.
 */
function findHeaderProblem(property: IPaginationPropertyModel, isNested: boolean): string | null {
  if (property.fromHeader === null) {
    return null;
  }
  if (findHeaderCoercion(property.type) === undefined) {
    return 'is read from a header as a type no page coerces';
  }
  if (isLinkHeader(property.fromHeader) && property.paginationPurpose !== 'cursor_url_field') {
    return 'is read from the Link header, whose next URL only a cursor_url_field follows';
  }
  return isNested ? 'is read from a header into another field' : null;
}

/**
 * Why no observed page has a pagination property. A response field nested in a holder is read
 * through it (`CP src/cloudflare/pagination.py:135-163@528eb8e8`, task 1387); a nested request field
 * has no page that sends it, and a nested header field none that sets it.
 *
 * @param property - the property.
 * @param allowedPurposes - the purposes the scheme's kind gives its fields on this side.
 * @param isRequest - whether it is a request field.
 * @returns the problem, completing "<side> field <name> …", or `null` when a page has it.
 */
export function findPagePropertyProblem(
  property: IPaginationPropertyModel,
  allowedPurposes: readonly string[],
  isRequest: boolean,
): string | null {
  const isNested = !property.isItemField && property.path.length > 1;
  const headerProblem = findHeaderProblem(property, isNested);
  if (headerProblem !== null) {
    return headerProblem;
  }
  if (isNested && isRequest) {
    return 'is nested in another field';
  }
  if (property.paginationPurpose === null) {
    return null;
  }
  return allowedPurposes.includes(property.paginationPurpose)
    ? null
    : `has the purpose ${property.paginationPurpose}`;
}
