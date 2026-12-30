import type { ISdkModel } from '@stainlex/sdk-model';
import { type IUnwritableShape, toRowShape } from '@stainlex/writer-kit';

import { goClientRefusalRows as clientRows } from './go-client-refusal-rows.constant.js';
import { goRootPackageScope, goSharedPackageScope } from './go-target.constant.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoNameCollision } from '../interfaces/i-go-name-collision.js';

/**
 * Describes each name declared twice in one scope, in first-declaration order (`NameCollisionService`;
 * moved here in task 636 B2). Two inline types of one name also share every member; those clashes add
 * nothing to the types' own, so they are left out.
 *
 * @param declaredNames - every name an SDK declares, with its scope and source.
 * @returns one collision per clashing name.
 */
export function describeNameCollisions(
  declaredNames: readonly IGoDeclaredName[],
): IGoNameCollision[] {
  const declarations = new Map<string, IGoDeclaredName[]>();
  for (const declared of declaredNames) {
    const key = `${declared.scope}\u0000${declared.name}`;
    declarations.set(key, [...(declarations.get(key) ?? []), declared]);
  }
  const clashingTypes = new Set(
    [...declarations.values()]
      .filter(([first, ...rest]) => first?.scope === goRootPackageScope && rest.length > 0)
      .map(([first]) => `type ${first?.name ?? ''}`),
  );
  return [...declarations.values()].flatMap((clashing) => {
    const [first] = clashing;
    if (first === undefined || clashing.length === 1) {
      return [];
    }
    const owner = clashing.find(({ ownerModelName }) => ownerModelName !== undefined);
    if (owner !== undefined && clashingTypes.has(first.scope)) {
      return [];
    }
    const sources = clashing.map(({ source }) => source);
    return [
      {
        description: `the name ${first.name} in ${first.scope}, declared by ${sources.join(' and ')}`,
        userDetail: [first.name, ...sources].join('`, `'),
        ownerModelName: owner?.ownerModelName ?? null,
      },
    ];
  });
}

/**
 * Marks the inline types of a declared model's params form, and their members, as the model's own
 * (`IGoDeclaredName.ownerModelName`).
 *
 * @param formNames - the names of the form (`ParamStructService.listParamsStructNames`), its own type first.
 * @param modelName - the model.
 * @returns the names, the form's own type and members unmarked.
 */
export function markInlineTypeNames(
  formNames: readonly IGoDeclaredName[],
  modelName: string,
): IGoDeclaredName[] {
  const formName = formNames[0]?.name ?? '';
  return formNames.map((declared) =>
    declared.scope === `type ${formName}` || declared.name === formName
      ? declared
      : { ...declared, ownerModelName: modelName },
  );
}

/**
 * Builds the shape of a clash of two names: the model's that it leaves out, or the whole SDK's.
 *
 * @param collision - the clash.
 * @param model - the SDK model.
 * @returns the shape.
 */
export function toCollisionShape(
  { description, userDetail, ownerModelName }: IGoNameCollision,
  { models }: ISdkModel,
): IUnwritableShape {
  const owner = models.find(({ name }) => name === ownerModelName);
  return toRowShape(clientRows.nameCollision, {
    description,
    specPointer: owner?.specPointer ?? null,
    configKeyPath: null,
    ...(owner === undefined ? {} : { subject: owner.name, userDetail }),
  });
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
