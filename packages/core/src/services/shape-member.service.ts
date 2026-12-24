import {
  type IMethodModel,
  type IModelDefinition,
  type IResourceModel,
  type ISdkModel,
  listNamedModels,
  listPartTypes,
  type TypeReference,
} from '@stainlex/sdk-model';
import type { IUnwritableShape } from '@stainlex/writer-kit';

import { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { INamedMethod } from '../interfaces/i-named-method.js';
import type { IRefusedMember } from '../interfaces/i-refused-member.js';
import type { IShapeMember } from '../interfaces/i-shape-member.js';
import type { ISkipCandidate } from '../interfaces/i-skip-candidate.js';

/** `pagination[<n>]`, the config key of one pagination scheme, alone or as a key's prefix. */
const schemeKeyPattern = /^pagination\[(\d+)\]/;

/**
 * Finds the one member an unwritable shape belongs to, from where the shape is (design v1 §4.2,
 * task 1313): the method, declared model or pagination scheme whose config key or spec node holds
 * the shape's.
 *
 * @remarks
 * - Location, not `subject`, decides: subjects are written per target and some name a client
 *   option. A shape's subject only picks between methods that share one spec node (an alias and its
 *   target, or a component parameter several methods use).
 * - The config key decides first, then the spec node; a method before a model, since a method's
 *   operation never sits under a schema.
 * - A shape that belongs to no member, or to several methods none of which its subject names,
 *   resolves to `null`: it blocks its target, so nothing is ever left out on a guess.
 */
export class ShapeMemberService {
  /**
   * Resolves the member a shape belongs to.
   *
   * @param shape - the shape a writer refused.
   * @param model - the SDK model the writer inspected.
   * @returns the member, or `null` for a shape of the client, the package or a resource as a whole.
   */
  resolveMember(shape: IUnwritableShape, model: ISdkModel): IShapeMember | null {
    const { configKeyPath } = shape;
    const schemeMatch = configKeyPath === null ? null : schemeKeyPattern.exec(configKeyPath);
    if (schemeMatch !== null) {
      const scheme = model.paginationSchemes[Number(schemeMatch[1])];
      return scheme === undefined
        ? null
        : {
            kind: ShapeMemberKind.paginationScheme,
            name: scheme.name,
            configKeyPath: schemeMatch[0],
            specPointer: null,
          };
    }
    return this.resolveMethod(shape, model) ?? this.resolveModel(shape, model);
  }

  /**
   * Resolves the member a refused shape belongs to, with whether a config `skip` leaves it out
   * cleanly, which decides the ways forward its finding offers (review I1).
   *
   * @param shape - the shape a writer refused.
   * @param model - the SDK model the writer inspected.
   * @param target - the writer's target.
   * @returns the member, or `null` for a shape of the client, the package or a resource as a whole.
   */
  resolveRefusedMember(
    shape: IUnwritableShape,
    model: ISdkModel,
    target: string,
  ): IRefusedMember | null {
    const member = this.resolveMember(shape, model);
    if (member === null) {
      return null;
    }
    const isSkippableInConfig =
      member.kind === ShapeMemberKind.method ||
      (member.kind === ShapeMemberKind.model && !this.isModelUsed(model, target, member.name));
    return { ...member, isSkippableInConfig };
  }

  /**
   * Lists every method of the SDK model, the client's first, then each resource's, depth first, each
   * with the name the user knows it by.
   *
   * @param model - the SDK model.
   * @returns the methods, in model order.
   */
  listNamedMethods(model: ISdkModel): INamedMethod[] {
    return [
      ...model.client.methods.map((method) => ({ name: method.name, method })),
      ...model.resources.flatMap((resource) => this.listResourceMethods(resource, [])),
    ];
  }

  /**
   * Lists every declared model and every method, each with the targets that already leave it out
   * and the declared models its types name: what a skipped model cascades to.
   *
   * @param model - the SDK model.
   * @returns the models, then the methods, in model order.
   */
  listSkipCandidates(model: ISdkModel): ISkipCandidate[] {
    return [
      ...model.models.map((definition) => ({
        member: {
          kind: ShapeMemberKind.model,
          name: definition.name,
          configKeyPath: definition.configKeyPath,
          specPointer: definition.specPointer,
        },
        excludedTargets: definition.excludedTargets,
        usedModelNames: this.listDefinitionModelNames(definition),
      })),
      ...this.listNamedMethods(model).map((namedMethod) => ({
        member: this.toMethodMember(namedMethod),
        excludedTargets: namedMethod.method.excludedTargets,
        usedModelNames: this.listMethodModelNames(namedMethod.method),
      })),
    ];
  }

  /**
   * Tells whether another model or a method the target writes names a declared model, so leaving the
   * model out alone would leave a written type naming a type that does not exist (review I1).
   *
   * @param model - the SDK model.
   * @param target - the target.
   * @param modelName - the declared model's type name.
   * @returns whether a written member uses it.
   */
  isModelUsed(model: ISdkModel, target: string, modelName: string): boolean {
    return this.listSkipCandidates(model).some(
      ({ member, excludedTargets, usedModelNames }) =>
        !(member.kind === ShapeMemberKind.model && member.name === modelName) &&
        !excludedTargets.includes(target) &&
        usedModelNames.includes(modelName),
    );
  }

  /**
   * Describes a method as a member.
   *
   * @param namedMethod - the method and its name.
   * @returns the member.
   */
  toMethodMember({ name, method }: INamedMethod): IShapeMember {
    return {
      kind: ShapeMemberKind.method,
      name,
      configKeyPath: method.configKeyPath,
      specPointer: method.specPointer,
    };
  }

  /** The method whose config key or spec node holds the shape's, picked by subject when several do. */
  private resolveMethod(shape: IUnwritableShape, model: ISdkModel): IShapeMember | null {
    const methods = this.listNamedMethods(model);
    const byConfigKey = methods.filter(
      ({ method }) =>
        method.configKeyPath !== null &&
        shape.configKeyPath !== null &&
        this.isWithin(shape.configKeyPath, method.configKeyPath, '.'),
    );
    const specPointer = this.toBarePointer(shape.specPointer);
    const candidates =
      byConfigKey.length > 0 || specPointer === null
        ? byConfigKey
        : methods.filter(
            ({ method }) =>
              this.isWithin(specPointer, this.toBarePointer(method.specPointer) ?? '', '/') ||
              method.parameters.some(
                (parameter) => this.toBarePointer(parameter.specPointer) === specPointer,
              ),
          );
    const [onlyCandidate] = candidates;
    const chosen =
      candidates.length === 1
        ? onlyCandidate
        : candidates.find(
            ({ name, method }) => shape.subject === name || shape.subject === method.name,
          );
    return chosen === undefined ? null : this.toMethodMember(chosen);
  }

  /** The declared model whose config key or schema holds the shape's. */
  private resolveModel(shape: IUnwritableShape, model: ISdkModel): IShapeMember | null {
    const specPointer = this.toBarePointer(shape.specPointer);
    const definition = model.models.find(
      ({ configKeyPath, specPointer: modelPointer }) =>
        (configKeyPath !== null &&
          shape.configKeyPath !== null &&
          this.isWithin(shape.configKeyPath, configKeyPath, '.')) ||
        (specPointer !== null &&
          modelPointer !== null &&
          this.isWithin(specPointer, this.toBarePointer(modelPointer) ?? '', '/')),
    );
    return definition === undefined
      ? null
      : {
          kind: ShapeMemberKind.model,
          name: definition.name,
          configKeyPath: definition.configKeyPath,
          specPointer: definition.specPointer,
        };
  }

  /** A resource's methods, then its sub-resources', each named by its resource path. */
  private listResourceMethods(
    resource: IResourceModel,
    parentNames: readonly string[],
  ): INamedMethod[] {
    const names = [...parentNames, resource.name];
    return [
      ...resource.methods.map((method) => ({ name: [...names, method.name].join('.'), method })),
      ...resource.subresources.flatMap((child) => this.listResourceMethods(child, names)),
    ];
  }

  /** Whether a path is a container's own path or one below it, `separator` apart. */
  private isWithin(path: string, container: string, separator: string): boolean {
    return container !== '' && (path === container || path.startsWith(`${container}${separator}`));
  }

  /** A JSON pointer without the `#` a reference spells it with, so both spellings compare. */
  private toBarePointer(pointer: string | null): string | null {
    return pointer === null ? null : pointer.replace(/^#/, '');
  }

  /** The declared models a model's own types name, with its alias target and its params model. */
  private listDefinitionModelNames(definition: IModelDefinition): string[] {
    const ownTypes: TypeReference[] = [
      ...listPartTypes(definition),
      ...(definition.nonObjectType === null ? [] : [definition.nonObjectType]),
    ];
    return [
      ...ownTypes.flatMap((type) => listNamedModels(type)),
      ...[definition.aliasOf, definition.paramsModelName].filter((name) => name !== null),
    ];
  }

  /** The declared models a method's request, response, page item and stream event name. */
  private listMethodModelNames(method: IMethodModel): string[] {
    const types: TypeReference[] = [
      ...method.parameters.map(({ type }) => type),
      ...method.paramsComposedModels,
      ...[
        method.responseType,
        method.pagination?.itemType ?? null,
        method.streaming?.eventType ?? null,
        method.unconfiguredEventStream?.eventType ?? null,
      ].filter((type) => type !== null),
    ];
    return [
      ...types.flatMap((type) => listNamedModels(type)),
      ...(method.bodyModelName === null ? [] : [method.bodyModelName]),
    ];
  }
}
