import { goRootPackageScope, goSharedPackageScope } from './go-target.constant.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';

/**
 * Describes each name declared twice in one scope, in first-declaration order (`NameCollisionService`;
 * moved here in task 636 B2, unchanged).
 *
 * @param declaredNames - every name an SDK declares, with its scope and source.
 * @returns one description per clashing name.
 */
export function describeNameCollisions(declaredNames: readonly IGoDeclaredName[]): string[] {
  const declarations = new Map<string, IGoDeclaredName[]>();
  for (const declared of declaredNames) {
    const key = `${declared.scope}\u0000${declared.name}`;
    declarations.set(key, [...(declarations.get(key) ?? []), declared]);
  }
  return [...declarations.values()].flatMap(([first, ...rest]) =>
    first === undefined || rest.length === 0
      ? []
      : [
          `the name ${first.name} in ${first.scope}, declared by ${[first, ...rest].map(({ source }) => source).join(' and ')}`,
        ],
  );
}

/**
 * Places one `$shared` model's name: a type in package `shared`, and again in the root package,
 * which aliases it (`SharedFileService`); a member stays in its own type (`NameCollisionService`;
 * moved here in task 636 B3, unchanged).
 *
 * @param declared - a name a `$shared` model declares, as the root package would.
 * @returns the names it takes.
 */
export const toSharedModelNames = (declared: IGoDeclaredName): IGoDeclaredName[] =>
  declared.scope === goRootPackageScope
    ? [
        { ...declared, scope: goSharedPackageScope },
        { ...declared, source: `the alias of ${declared.source}` },
      ]
    : [declared];

/**
 * Places the names a v1 method declares: its types in the root package, and its params struct's fields
 * in the struct (`NameCollisionService.listV1Collisions`).
 *
 * @param paramsName - the params struct's name.
 * @param typeNames - the types the method declares.
 * @param fieldNames - the params struct's Go field names.
 * @param source - what declares them, for the description.
 * @returns the names.
 */
export const toV1MethodNames = (
  paramsName: string,
  typeNames: readonly string[],
  fieldNames: readonly string[],
  source: string,
): IGoDeclaredName[] => [
  ...typeNames.map((name) => ({ scope: goRootPackageScope, name, source })),
  ...fieldNames.map((name) => ({ scope: `type ${paramsName}`, name, source })),
];
