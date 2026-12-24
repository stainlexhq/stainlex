import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  type TypeReference,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import { pythonImports } from './python-imports.constant.js';
import { pythonMethodRefusalRows } from './python-method-refusal-rows.constant.js';
import { pythonTarget } from './python-target.constant.js';

/** A path placeholder, `{name}`, its wire name captured. */
const placeholderPattern = /\{([^}]+)\}/g;

/**
 * Lists the path parameters a method's path template is filled with, in the order the path names
 * them: the positional ones and the keyword ones alike, as A fills and guards `skill_id` before the
 * positional `version` (`A resources/beta/skills/versions.py:166-169,180@40155da`). A raw body's
 * positional parameter is not one.
 *
 * @param method - the method, whose path orders them.
 * @param parameters - its written parameters, each named as written.
 * @returns the path parameters, in path order; one the path does not name comes last.
 */
export function listPathTemplateParameters(
  method: IMethodModel,
  parameters: readonly IParameterModel[],
): IParameterModel[] {
  const wireNames = [...method.path.matchAll(placeholderPattern)].map(([, name]) => name);
  const position = ({ wireName }: IParameterModel): number => {
    const index = wireNames.indexOf(wireName);
    return index === -1 ? wireNames.length : index;
  };
  return parameters
    .filter(({ location }) => location === ParameterLocation.path)
    .sort((left, right) => position(left) - position(right));
}

/**
 * Reads a method's path arguments: the positional ones its signature takes before the bare `*`,
 * and every path parameter its path template is filled with, keyword ones included, in path order.
 *
 * @param method - the method, whose path orders them.
 * @param parameters - its written parameters, each named as written.
 * @param annotate - writes the Python annotation of a path parameter's type.
 * @returns the positional names, and every path argument with its annotation.
 */
export function readPathArguments(
  method: IMethodModel,
  parameters: readonly IParameterModel[],
  annotate: (type: TypeReference) => string,
): Pick<IResourceMethodParts, 'pathArgumentNames' | 'pathTemplateArguments'> {
  const pathParameters = listPathTemplateParameters(method, parameters);
  return {
    pathArgumentNames: pathParameters
      .filter(({ isPositional }) => isPositional)
      .map(({ name }) => name),
    pathTemplateArguments: pathParameters.map(({ name, type }) => ({
      name,
      annotation: annotate(type),
    })),
  };
}

/**
 * Writes the path a method's call passes: `path_template("/x/{name}", name=name)` naming each
 * placeholder by its argument and filling them in path order (`O resources/agency.py:69@b90fe1f`,
 * `A resources/beta/skills/versions.py:180@40155da`), or the path as a string literal when it has no
 * placeholder (`I resources/embeddings.py:102@12b6674`).
 *
 * @param method - the method.
 * @param parameters - its written parameters, each named as written.
 * @param subject - the method, which a refusal names.
 * @returns the path, and the `path_template` import when it is one.
 * @throws UnwritableSdkModelException, as an internal guard, for a placeholder no path parameter
 *   fills.
 */
export function toPathTemplate(
  method: IMethodModel,
  parameters: readonly IParameterModel[],
  subject: string,
): IPythonAnnotation {
  const pathParameters = listPathTemplateParameters(method, parameters);
  if (pathParameters.length === 0) {
    return { text: JSON.stringify(method.path), imports: [] };
  }
  const template = method.path.replace(placeholderPattern, (_, wireName: string) => {
    const parameter = pathParameters.find((candidate) => candidate.wireName === wireName);
    if (parameter === undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        subject,
        `a path placeholder ${wireName} no path parameter fills`,
        pythonMethodRefusalRows.pathPlaceholder,
      );
    }
    return `{${parameter.name}}`;
  });
  const fills = pathParameters.map(({ name }) => `${name}=${name}`).join(', ');
  return {
    text: `path_template(${JSON.stringify(template)}, ${fills})`,
    imports: [pythonImports.pathTemplate],
  };
}
