import type { IDeclarationNode } from '../interfaces/i-declaration-node.js';
import type { IDocsDeclaration } from '../interfaces/i-docs-sdk-json.js';

/** Finds the link to a model's section, or `undefined` when no page shows the model. */
export type ModelHrefResolver = (modelPath: string) => string | undefined;

/** What the tree walk carries down. */
interface ITreeWalk {
  readonly declarations: Readonly<Record<string, IDocsDeclaration>>;
  readonly resolveModelHref: ModelHrefResolver;
}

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
 * Builds the row of one declaration, and the rows below it.
 *
 * @param walk - the declarations and the model links.
 * @param path - the declaration's path.
 * @param ancestors - the paths above it.
 * @returns the row, or `undefined` for a path that is not declared.
 */
function toNode(
  walk: ITreeWalk,
  path: string,
  ancestors: readonly string[],
): IDeclarationNode | undefined {
  const declaration = walk.declarations[path];
  if (declaration === undefined) {
    return undefined;
  }
  const { childrenParentSchema, children = [], deprecated, modelPath } = declaration;
  const isEnum = childrenParentSchema === 'enum';
  // A model below the top row is linked, never expanded: a page then holds its own fields only, however the models
  // of a large API refer to one another.
  const isExpanded = !isEnum && (modelPath === undefined || ancestors.length === 0);
  return {
    name: declaration.key ?? declaration.ident,
    typeText: declaration.typeText,
    typeHref: modelPath === undefined ? undefined : walk.resolveModelHref(modelPath),
    isOptional: declaration.optional === true,
    isNullable: declaration.nullable === true,
    isDeprecated: deprecated !== undefined && deprecated !== false,
    deprecationMessage: typeof deprecated === 'string' ? deprecated : undefined,
    description: declaration.docstring,
    constraints: Object.entries(declaration.constraints ?? {}).map(
      ([name, value]) => `${name}: ${String(value)}`,
    ),
    enumValues: isEnum
      ? children.flatMap((child) => {
          const value = walk.declarations[child];
          return value === undefined ? [] : [toEnumValue(value)];
        })
      : [],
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
  walk: ITreeWalk,
  paths: readonly string[],
  ancestors: readonly string[],
): IDeclarationNode[] {
  return paths
    .filter((path) => !ancestors.includes(path))
    .map((path) => toNode(walk, path, ancestors))
    .filter((node) => node !== undefined);
}

/**
 * Builds a parameter or response tree from the flat declarations of one language, in the order they list their
 * children, which is the SDKs' shared field order.
 *
 * @remarks
 * A named model is expanded only as a top row, such as the type a method responds with. Below that it is a link to
 * the model's own section, so the pages of an API grow with its size and not with how its models refer to each other.
 *
 * @param paths - the top rows' paths: a method's `paramsChildren` or `responseChildren`, or a model's own path.
 * @param declarations - `decls` of the page's language.
 * @param resolveModelHref - finds a model's link.
 * @returns the rows.
 */
export function buildDeclarationNodes(
  paths: readonly string[],
  declarations: Readonly<Record<string, IDocsDeclaration>>,
  resolveModelHref: ModelHrefResolver,
): IDeclarationNode[] {
  return toNodes({ declarations, resolveModelHref }, paths, []);
}
