import {
  type IModelDefinition,
  type IParameterModel,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonHeaderArgument } from '../interfaces/i-python-header-argument.js';
import { isWritablePythonName, toPythonName } from './python-identifier.constant.js';
import { pythonImports } from './python-imports.constant.js';

/**
 * Says whether a type is a string of no format or a string enum.
 *
 * @param type - the type.
 * @returns `true` for such a scalar.
 */
function isStringScalar(type: TypeReference): boolean {
  if (type.kind === TypeReferenceKind.enum) {
    return type.primitive === PrimitiveKind.string;
  }
  return (
    type.kind === TypeReferenceKind.primitive &&
    type.primitive === PrimitiveKind.string &&
    type.format === null
  );
}

/**
 * Says whether an item reads as itself through `str(e)`: a string of no format, a string enum, a
 * union of such items, or a declared model aliasing one (A's `AnthropicBetaParam`, a string or a
 * literal, `A types/anthropic_beta_param.py:10-34@40155da`).
 *
 * @param type - the item.
 * @param modelsByName - the written models, which a model item is looked up in.
 * @returns `true` for such an item.
 */
function isStringItem(
  type: TypeReference,
  modelsByName: ReadonlyMap<string, IModelDefinition>,
): boolean {
  if (type.isNullable) {
    return false;
  }
  if (type.kind === TypeReferenceKind.union) {
    return type.variants.every((variant) => isStringItem(variant.type, modelsByName));
  }
  if (type.kind === TypeReferenceKind.model) {
    const aliased = modelsByName.get(type.name)?.nonObjectType ?? null;
    return aliased !== null && isStringItem(aliased, modelsByName);
  }
  return isStringScalar(type);
}

/**
 * Says whether the writer sends a header parameter itself (M5a task 478): the one shape a pinned
 * Python SDK shows, A's `betas` (`A resources/models.py:48,77-80@40155da`). That is an optional list
 * of string items, renamed by `x-stainless-param` (its name differs from the header's),
 * joined with commas. Any other list (a required one, one not renamed, a list of other items) stays
 * refused as `a header parameter`, re-owned on F22 (task 436); a plain string is `isScalarHeader`'s.
 *
 * @param parameter - the parameter, named as written.
 * @param modelsByName - the written models.
 * @returns `true` for a header parameter written as A writes `betas`.
 */
function isJoinedHeaderList(
  parameter: IParameterModel,
  modelsByName: ReadonlyMap<string, IModelDefinition>,
): boolean {
  const { location, isRequired, name, wireName, type } = parameter;
  return (
    location === ParameterLocation.header &&
    !isRequired &&
    name !== wireName &&
    type.kind === TypeReferenceKind.array &&
    !type.isNullable &&
    isStringItem(type.items, modelsByName)
  );
}

/**
 * Says whether the writer sends a plain header parameter itself (M18 task 1432): an optional string
 * of no format, or a string enum, that is not nullable, its argument named as the header is cased
 * (`toPythonName`: Petstore's `api_key`, and `idempotency_key` for `Idempotency-Key`, sent under its
 * wire name). No pinned Python SDK sends a scalar header (`python-output-observed-v1-5.md` §2), so it
 * is written by analogy with A's list merge, the value itself in place of the join, and named as O
 * names a query parameter whose wire name is no identifier (UNCONFIRMED, U-51). A required, nullable
 * or non-string scalar, and one `x-stainless-param` renames, stays refused as `a header parameter`.
 *
 * @param parameter - the parameter, named as written.
 * @returns `true` for such a header parameter.
 */
function isScalarHeader({ location, isRequired, name, wireName, type }: IParameterModel): boolean {
  return (
    location === ParameterLocation.header &&
    !isRequired &&
    name === toPythonName(wireName) &&
    isWritablePythonName(name) &&
    !type.isNullable &&
    isStringScalar(type)
  );
}

/**
 * Says whether a header's argument is named by casing the header: one that no `x-stainless-param` renames
 * and that is no list. A list keeps its name as it came, which says whether it was renamed
 * (`isJoinedHeaderList`), though the new name be the header's own in snake_case (`X-Tags`, `x_tags`).
 *
 * @param parameter - the parameter, named as in the SDK model.
 * @returns `true` for such a header parameter.
 */
export const isPlainHeader = ({ location, name, wireName, type }: IParameterModel): boolean =>
  location === ParameterLocation.header &&
  name === wireName &&
  type.kind !== TypeReferenceKind.array;

/**
 * Says whether the writer sends a header parameter itself: a list joined as A writes `betas`
 * (`isJoinedHeaderList`) or a plain string (`isScalarHeader`, UNCONFIRMED, U-51).
 *
 * @param parameter - the parameter, named as written.
 * @param modelsByName - the written models.
 * @returns `true` for a header parameter the method merges into `extra_headers`.
 */
export function isWrittenHeaderParameter(
  parameter: IParameterModel,
  modelsByName: ReadonlyMap<string, IModelDefinition>,
): boolean {
  return isJoinedHeaderList(parameter, modelsByName) || isScalarHeader(parameter);
}

/**
 * Builds the keyword argument of a header parameter the method sends (`isWrittenHeaderParameter`):
 * always optional (`A resources/models.py:48@40155da`), a list joined or a plain string.
 *
 * @param parameter - the header parameter, named as written.
 * @param annotation - its type, as an argument.
 * @returns the argument.
 */
export function toHeaderArgument(
  parameter: IParameterModel,
  annotation: IPythonAnnotation,
): IPythonHeaderArgument {
  const { name, wireName, type, location, description } = parameter;
  const isList = type.kind === TypeReferenceKind.array;
  return { name, wireName, isList, annotation, isRequired: false, location, description };
}

/**
 * Writes the merge of a header argument into `extra_headers`, the caller's own headers winning: a
 * list's items joined with commas when given (`A resources/models.py:76-79@40155da`), a plain
 * string as it is (UNCONFIRMED, U-51), `strip_not_given` dropping it when it is not given. It
 * follows the `Accept` line of a binary response (`A resources/beta/files.py:215-216@40155da`).
 *
 * @param argument - the header argument.
 * @returns the lines, indented as a method body, and the helpers they call.
 */
export function renderHeaderMerge(argument: IPythonHeaderArgument): IPythonCodeBlock {
  const { name, wireName, isList } = argument;
  const value = isList
    ? `",".join(str(e) for e in ${name}) if is_given(${name}) else not_given`
    : name;
  return {
    lines: [
      '        extra_headers = {',
      `            **strip_not_given({${JSON.stringify(wireName)}: ${value}}),`,
      '            **(extra_headers or {}),',
      '        }',
    ],
    imports: isList
      ? [pythonImports.stripNotGiven, pythonImports.isGiven, pythonImports.notGiven]
      : [pythonImports.stripNotGiven],
  };
}
