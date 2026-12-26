import type { IDeclarationNode } from '../interfaces/i-declaration-node.js';
import type { IDeclarationWalk, ModelHrefResolver } from '../interfaces/i-declaration-walk.js';
import type { IDocsDeclaration } from '../interfaces/i-docs-sdk-json.js';

/** What ends the path of a model's own declaration, after the model's path. */
export const modelDeclarationSuffix = ' > (schema)';

/**
 * Writes an enum value as the language does: its type text, or a constant with its value.
 *
 * @param declaration - the value's declaration.
 * @returns the text.
 */
function toEnumValue(declaration: IDocsDeclaration): string {
  const { ident, typeText, value } = declaration;
  if (ident !== undefined && value !== undefined) {
    return `${ident} = ${JSON.stringify(value)}`;
  }
  return (
    typeText ?? (value === undefined ? (declaration.text ?? ident ?? '') : JSON.stringify(value))
  );
}

/**
 * Lists what the spec limits a declaration to, a string default in quotes, so `"20"` is no number and `""` is seen.
 *
 * @param declaration - the declaration.
 * @returns one text for each, such as `minimum: 1`.
 */
function listConstraints({ constraints = {}, defaultJson }: IDocsDeclaration): string[] {
  return Object.entries(constraints).map(
    ([name, value]) =>
      `${name}: ${(name === 'default' ? defaultJson : undefined) ?? String(value)}`,
  );
}

/**
 * Says whether a declaration is a model: a model's own, or one typed by a model, whose fields it shows.
 *
 * @param walk - the declarations.
 * @param path - the declaration's path.
 * @returns `true` when it is.
 */
function isModel(walk: IDeclarationWalk, path: string): boolean {
  return path.endsWith(modelDeclarationSuffix) || walk.declarations[path]?.modelPath !== undefined;
}

/**
 * Builds the row of one declaration, and the rows below it.
 *
 * @param walk - the declarations and the model links.
 * @param path - the declaration's path.
 * @param ancestors - the paths above it.
 * @returns the row, or `undefined` for a path that is not declared.
 */
function toNode(
  walk: IDeclarationWalk,
  path: string,
  ancestors: readonly string[],
): IDeclarationNode | undefined {
  const declaration = walk.declarations[path];
  if (declaration === undefined) {
    return undefined;
  }
  const { childrenParentSchema, children = [], deprecated, modelPath, schemaPath } = declaration;
  const isEnum = childrenParentSchema === 'enum';
  // Only the first model on the way down is expanded. A model inside a model is linked, so a field opens one model at
  // most, however the models of a large API refer to one another.
  const isInsideModel = ancestors.some((ancestor) => isModel(walk, ancestor));
  // A schema that is no model has no section to link to, so its fields are shown where the page meets it first.
  const isShown =
    schemaPath !== undefined && ancestors.length > 0 && walk.shownSchemas.has(schemaPath);
  const isExpanded = !isEnum && !isShown && (modelPath === undefined || !isInsideModel);
  if (schemaPath !== undefined) {
    walk.shownSchemas.add(schemaPath);
  }
  return {
    name: declaration.key ?? declaration.ident,
    typeText: declaration.typeText,
    typeHref: modelPath === undefined ? undefined : walk.resolveModelHref(modelPath),
    mediaType: declaration.mediaType,
    otherMediaTypes: declaration.otherMediaTypes ?? [],
    status: declaration.status,
    isOptional: declaration.optional === true,
    isReadOnly: declaration.readOnly === true,
    isWriteOnly: declaration.writeOnly === true,
    isNullable: declaration.nullable === true,
    isDeprecated: deprecated !== undefined && deprecated !== false,
    deprecationMessage: typeof deprecated === 'string' ? deprecated : undefined,
    description: declaration.docstring,
    parameterStyle: declaration.parameterStyle,
    constraints: listConstraints(declaration),
    enumValues: isEnum
      ? children.flatMap((child) => {
          const value = walk.declarations[child];
          return value === undefined ? [] : [toEnumValue(value)];
        })
      : [],
    shownSchema: isShown && children.length > 0 ? walk.declarations[schemaPath]?.ident : undefined,
    isUnion: childrenParentSchema === 'union',
    children: isExpanded ? toNodes(walk, children, [...ancestors, path]) : [],
  };
}

/**
 * Builds the rows of several declarations, leaving out one that is already above itself.
 *
 * @param walk - the declarations and the model links.
 * @param paths - the declarations' paths, in display order.
 * @param ancestors - the paths above them.
 * @returns the rows.
 */
function toNodes(
  walk: IDeclarationWalk,
  paths: readonly string[],
  ancestors: readonly string[],
): IDeclarationNode[] {
  return paths
    .filter((path) => !ancestors.includes(path))
    .map((path) => toNode(walk, path, ancestors))
    .filter((node) => node !== undefined);
}

/**
 * Says in words what a row's type does not: whether it is required, optional, nullable, sent one way only or deprecated.
 * A read-only row is never required, as a caller does not send it.
 *
 * @param node - the row.
 * @param isInput - whether it is something a caller sends, where a required row is marked.
 * @param isVariant - whether it is a union's variant, which is neither required nor optional.
 * @returns the words.
 */
export function listNodeFlags(
  node: IDeclarationNode,
  isInput: boolean,
  isVariant: boolean,
): string[] {
  return [
    ...(isInput && !isVariant && !node.isOptional && !node.isReadOnly ? ['required'] : []),
    ...(node.isOptional ? ['optional'] : []),
    ...(node.isReadOnly ? ['read-only'] : []),
    ...(node.isWriteOnly ? ['write-only'] : []),
    ...(node.isNullable ? ['nullable'] : []),
    ...(node.isDeprecated ? ['deprecated'] : []),
  ];
}

/**
 * Builds a parameter or response tree from the flat declarations of one language, in the order they list their
 * children, which is the SDKs' shared field order.
 *
 * @remarks
 * A named model is expanded where it is met first: the type a method responds with, or a field of its body. Inside a
 * model, another one is a link to its own section, so the pages of an API grow with its size and not with how its
 * models refer to each other. A schema that is no model is expanded once per page for the same reason.
 *
 * @param paths - the top rows' paths: a method's `paramsChildren` or `responseChildren`, or a model's own path.
 * @param declarations - `decls` of the page's language.
 * @param resolveModelHref - finds a model's link.
 * @param shownSchemas - the schemas the page's earlier trees have expanded, which this one adds to.
 * @returns the rows.
 */
export function buildDeclarationNodes(
  paths: readonly string[],
  declarations: Readonly<Record<string, IDocsDeclaration>>,
  resolveModelHref: ModelHrefResolver,
  shownSchemas = new Set<string>(),
): IDeclarationNode[] {
  return toNodes({ declarations, resolveModelHref, shownSchemas }, paths, []);
}
