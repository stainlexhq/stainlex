import type { IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import type { IUnwritableShape } from '@stainlex/writer-kit';

import { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { INamedMethod } from '../interfaces/i-named-method.js';
import type { IShapeMember } from '../interfaces/i-shape-member.js';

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
}
