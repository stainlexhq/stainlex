import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonFormattedValue } from '../interfaces/i-python-formatted-value.js';
import { pythonImports } from './python-imports.constant.js';

/** The OpenAPI string format written as a `datetime` (python-output-observed-v1.md, topic 5). */
export const dateTimeFormat = 'date-time';

/** The string format written as a `date`, in a param and an argument only (task 477). */
export const dateFormat = 'date';

/** The `PropertyInfo` format a date or date-time param is sent in (`A _utils/_transform.py:41-44@40155da`). */
const isoFormat = 'iso8601';

/**
 * A date-time param's value: a string or a `datetime`, sent as ISO 8601 (`O types/arrival_and_departure_list_params.py:21@b90fe1f`).
 */
function toDateTimeFormattedValue(): IPythonFormattedValue {
  const { union, datetime } = pythonImports;
  return { value: { text: 'Union[str, datetime]', imports: [union, datetime] }, format: isoFormat };
}

/**
 * A date param's value: a string or a `datetime.date`, sent as ISO 8601, the `datetime` module
 * imported whole (`O types/schedule_for_stop_retrieve_params.py:5,15@b90fe1f`).
 */
function toDateFormattedValue(): IPythonFormattedValue {
  const { union, datetimeModule } = pythonImports;
  return {
    value: { text: 'Union[str, datetime.date]', imports: [union, datetimeModule] },
    format: isoFormat,
  };
}

/**
 * Writes a formatted value as a param is annotated: `Annotated[<value>, PropertyInfo(format="<format>")]`,
 * with the field's wire name beside the format when it is renamed:
 * `PropertyInfo(alias="dateEnd", format="iso8601")` (`CP types/radar/annotation_list_params.py:59,77@528eb8e8`;
 * the two keywords together, task 1322).
 *
 * @param formatted - the value and its format.
 * @param alias - the wire name the field is renamed from, or `null` for a field that is not renamed.
 * @returns the annotation and its imports.
 */
export function toFormattedAnnotation(
  { value, format }: IPythonFormattedValue,
  alias: string | null,
): IPythonAnnotation {
  const aliasText = alias === null ? '' : `alias=${JSON.stringify(alias)}, `;
  return {
    text: `Annotated[${value.text}, PropertyInfo(${aliasText}format=${JSON.stringify(format)})]`,
    imports: [pythonImports.annotated, pythonImports.propertyInfo, ...value.imports],
  };
}

/**
 * Writes a renamed params field's annotation: `Annotated[<value>, PropertyInfo(alias="<alias>")]`,
 * or, for a value sent in a format, the one `PropertyInfo(alias="<alias>", format="<format>")`.
 *
 * @param annotation - the field's annotation.
 * @param alias - the wire name the field is renamed from.
 * @param formatted - the field's value and format apart (`findFormattedValue`), or `null`.
 * @returns the annotation and its imports.
 */
export function toAliasedAnnotation(
  annotation: IPythonAnnotation,
  alias: string,
  formatted: IPythonFormattedValue | null,
): IPythonAnnotation {
  if (formatted !== null) {
    return toFormattedAnnotation(formatted, alias);
  }
  return {
    text: `Annotated[${annotation.text}, PropertyInfo(alias=${JSON.stringify(alias)})]`,
    imports: [pythonImports.annotated, pythonImports.propertyInfo, ...annotation.imports],
  };
}

/**
 * Lets a formatted value be `None`, inside its union (`Union[str, datetime.date, None]`): the runtime
 * applies the format of the outermost `Annotated` only (`_transform_recursive`), so an `Optional[...]`
 * around it would send a `date` as it is, which JSON cannot hold. UNCONFIRMED: no pinned SDK shows a
 * nullable one.
 */
function allowNone({ value, format }: IPythonFormattedValue): IPythonFormattedValue {
  return { value: { ...value, text: value.text.replace(/\]$/, ', None]') }, format };
}

/** The value a string of a format is written as, or `null` for a format sent as it is. */
function toFormattedValue(format: string | null): IPythonFormattedValue | null {
  if (format === dateTimeFormat) {
    return toDateTimeFormattedValue();
  }
  return format === dateFormat ? toDateFormattedValue() : null;
}

/**
 * Finds the format a params value is sent in, apart from its value, so a renamed field writes one
 * `PropertyInfo`, a nullable value too (`allowNone`).
 *
 * @param type - the field's type.
 * @param side - the side the field is written for.
 * @returns the value and its format, or `null` for a type sent in none, or outside a param.
 */
export function findFormattedValue(
  type: TypeReference,
  side: PythonTypeSide,
): IPythonFormattedValue | null {
  if (
    type.kind !== TypeReferenceKind.primitive ||
    type.primitive !== PrimitiveKind.string ||
    side !== PythonTypeSide.params
  ) {
    return null;
  }
  const formatted = toFormattedValue(type.format);
  return formatted !== null && type.isNullable ? allowNone(formatted) : formatted;
}
