import {
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';
import { goTarget, type ILocatedResourceMethod } from '@stainlex/writer-kit';

import { CliShapeKind } from '../enums/cli-shape-kind.enum.js';
import type { ICliResourceNode } from '../interfaces/i-cli-resource-node.js';
import { cliTarget } from './cli-target.constant.js';

/** The one binary body type a command sends (M10 design §3.2: `ApplicationOctetStream`). */
export const octetStreamMediaType = 'application/octet-stream';

/** The request encodings a command sends, whatever their media type (M10 design §3.9). */
const sentEncodings: readonly RequestEncoding[] = [
  RequestEncoding.json,
  RequestEncoding.multipart,
  RequestEncoding.formUrlEncoded,
];

/**
 * Whether the CLI leaves a member out by the config: excluded for the CLI, or for the Go SDK it
 * calls (M10 design §3.9, seam S5), so a command never calls a method the SDK does not have.
 *
 * @param excludedTargets - the member's excluded targets.
 * @returns whether it is left out.
 */
export const isExcludedFromCli = (excludedTargets: readonly string[]): boolean =>
  excludedTargets.includes(cliTarget) || excludedTargets.includes(goTarget);

/** Whether a method's request body is of a type a command can send; true with no body. */
const isBodySent = ({ requestEncoding, requestMediaType }: IMethodModel): boolean =>
  requestEncoding === null ||
  sentEncodings.includes(requestEncoding) ||
  (requestEncoding === RequestEncoding.binary && requestMediaType === octetStreamMediaType);

/**
 * Finds why an HTTP method cannot be a command (M10 design §3.9), after Stainless's rule that such a
 * method is left out with a Warning (cli.md).
 *
 * @param method - a method.
 * @returns the kind of shape, or `null` when a command can call it.
 */
export const findUnsupportedKind = (
  method: IMethodModel,
): CliShapeKind.unsupportedCookie | CliShapeKind.unsupportedContentType | null => {
  if (method.parameters.some(({ location }) => location === ParameterLocation.cookie)) {
    return CliShapeKind.unsupportedCookie;
  }
  return isBodySent(method) ? null : CliShapeKind.unsupportedContentType;
};

/**
 * Whether the config asks for a method's command: it is not excluded and `cli.enabled` is not
 * `false` (F30 acceptance 4).
 *
 * @param method - a method, of any type.
 * @returns whether a command is asked for, supported or not.
 */
export const isCommandWanted = ({
  cli,
  excludedTargets,
}: Pick<IMethodModel, 'cli' | 'excludedTargets'>): boolean =>
  cli.isEnabled && !isExcludedFromCli(excludedTargets);

/**
 * Lists the methods that become commands: the wanted ones a command can call.
 *
 * @param methods - a resource's or the client's methods.
 * @returns the methods, in declaration order.
 */
export const listCommandMethods = (methods: readonly IMethodModel[]): IMethodModel[] =>
  methods.filter((method) => isCommandWanted(method) && findUnsupportedKind(method) === null);

/**
 * Lists the resources, each followed by its sub-resources, depth first and in declaration order, with
 * the methods that become commands. A resource excluded for the CLI or the Go SDK is left out with
 * everything under it.
 *
 * @param resources - the SDK model's resources, or a resource's sub-resources.
 * @param parentPath - the config names that reach them: empty for the top-level ones.
 * @returns the resources, those with no command included.
 */
export const listCliResources = (
  resources: readonly IResourceModel[],
  parentPath: readonly string[] = [],
): ICliResourceNode[] =>
  resources
    .filter(({ excludedTargets }) => !isExcludedFromCli(excludedTargets))
    .flatMap((resource) => {
      const resourcePath = [...parentPath, resource.name];
      return [
        { resource, resourcePath, commandMethods: listCommandMethods(resource.methods) },
        ...listCliResources(resource.subresources, resourcePath),
      ];
    });

/**
 * Lists the methods that become commands, with the resources that reach each.
 *
 * @param model - the SDK model.
 * @returns each resource's, in the config's order, then the `$client` ones.
 */
export const listLocatedMethods = ({ client, resources }: ISdkModel): ILocatedResourceMethod[] => [
  ...listCliResources(resources).flatMap(({ commandMethods, resourcePath }) =>
    commandMethods.map((method) => ({ method, resourcePath })),
  ),
  ...listCommandMethods(client.methods).map((method) => ({ method, resourcePath: [] })),
];
