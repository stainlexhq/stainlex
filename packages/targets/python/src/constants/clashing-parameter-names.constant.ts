import { type IParameterModel, ParameterLocation } from '@stainlex/sdk-model';

/**
 * Renames the two parameters of a method that share one Python name, a path parameter and a body
 * field: the path argument becomes `path_<name>` and the body keyword `body_<name>`, which the
 * params type declares as `Annotated[str, PropertyInfo(alias="<name>")]` so the wire name is kept.
 * Both pinned SDKs rename both (`KP src/keycardai_api/resources/zones/secrets.py:50,57,88-89,92,100`,
 * `types/zones/secret_create_params.py:30@522d6766`; `CP src/cloudflare/resources/resource_sharing/recipients.py:55-56,94-95,100-101,106`,
 * `types/resource_sharing/recipient_create_params.py:13,16@528eb8e8`; task 1323, maintainer ruling
 * over H-15 (a)). A raw body's positional argument is no field, and a clash with a query parameter
 * or between two parameters of one location is no pinned shape (UNCONFIRMED): both stay as they
 * are, so `ResourceMethodPartsService` refuses the repeated name.
 *
 * @param parameters - the method's parameters, each named as written (cased).
 * @returns the parameters, the clashing path parameters and body fields renamed.
 */
export function renameClashingPathAndBodyNames(
  parameters: readonly IParameterModel[],
): IParameterModel[] {
  const isBodyField = ({ location, isPositional }: IParameterModel): boolean =>
    location === ParameterLocation.body && !isPositional;
  const bodyNames = new Set(parameters.filter(isBodyField).map(({ name }) => name));
  const clashingNames = new Set(
    parameters
      .filter(({ location, name }) => location === ParameterLocation.path && bodyNames.has(name))
      .map(({ name }) => name),
  );
  return parameters.map((parameter) => {
    if (!clashingNames.has(parameter.name)) {
      return parameter;
    }
    if (parameter.location === ParameterLocation.path) {
      return { ...parameter, name: `path_${parameter.name}` };
    }
    return isBodyField(parameter) ? { ...parameter, name: `body_${parameter.name}` } : parameter;
  });
}
