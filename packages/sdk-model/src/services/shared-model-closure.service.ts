import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  FixOperationKind,
  type IFixPatch,
} from '@stainlex/diagnostics';
import type { KeyPathService } from '@stainlex/config';

import { listNamedModels, listPartTypes } from '../constants/model-reach.constant.js';
import { sharedResourceName } from '../constants/reserved-resource-names.constant.js';
import type { IDeclaredModel } from '../interfaces/i-declared-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';

/**
 * Checks that `$shared` is closed over what it uses: a `$shared` model may use only `$shared` models
 * (F7, M18 task 1333).
 *
 * @remarks
 * - Stainless's shared package imports nothing from a resource, so every pin's `shared` models use
 *   only shared models (Go `shared/shared.go` imports only `internal/*`). A `$shared` model that
 *   uses a model of a resource cannot be written there, so it is `Model/SharedUsesUnshared`
 *   (Error), at the shared model's declaration.
 * - The patch moves every model the shared one needs, and what those need in turn, into `$shared`,
 *   so one pass leaves the config closed. It is omitted when a model to move has no config entry
 *   (declared by `x-stainless-model` in the spec).
 * - A model's uses are its fields, composed models, unmerged parts, non-object type and alias
 *   target, each followed through inline parts and stopping at each model it names.
 */
export class SharedModelClosureService {
  /**
   * @param keyPathService - writes the config key paths of a patch.
   */
  constructor(private readonly keyPathService: KeyPathService) {}

  /**
   * Reports each declared `$shared` model that uses a model outside `$shared`.
   *
   * @param declaredModels - the declared models, in source order.
   * @param definitions - their definitions: what each one uses.
   * @param collector - receives `Model/SharedUsesUnshared`.
   */
  reportUnsharedUses(
    declaredModels: readonly IDeclaredModel[],
    definitions: readonly IModelDefinition[],
    collector: DiagnosticCollector,
  ): void {
    const declaredByName = new Map(declaredModels.map((model) => [model.name, model]));
    const definitionByName = new Map(
      definitions.map((definition) => [definition.name, definition]),
    );
    const isShared = (name: string): boolean =>
      declaredByName.get(name)?.resourcePath.join('.') === sharedResourceName;
    for (const model of declaredModels.filter(({ name }) => isShared(name))) {
      const definition = definitionByName.get(model.name);
      const directUses = [...new Set(definition === undefined ? [] : this.listUses(definition))];
      const unshared = directUses.filter((name) => declaredByName.has(name) && !isShared(name));
      if (unshared.length === 0) {
        continue;
      }
      const toMove = this.listMoveClosure(unshared, isShared, definitionByName);
      collector.add({
        code: 'Model/SharedUsesUnshared',
        severity: DiagnosticSeverity.error,
        message: `The $shared model '${model.name}' uses ${unshared.join(', ')}, which ${unshared.length === 1 ? 'is' : 'are'} not shared: the shared package cannot use a model of a resource.`,
        location: model.location,
        target: null,
        fix: `Move ${toMove.join(', ')} to resources.${sharedResourceName}.models.`,
        patch: this.buildPatch(toMove, declaredByName),
      });
    }
  }

  /** Lists the models a definition names, through its fields and parts, and an alias's target. */
  private listUses(definition: IModelDefinition): string[] {
    const ownTypes = definition.nonObjectType === null ? [] : [definition.nonObjectType];
    return [
      ...[...ownTypes, ...listPartTypes(definition)].flatMap(listNamedModels),
      ...(definition.aliasOf === null ? [] : [definition.aliasOf]),
    ];
  }

  /** Lists the unshared models to move: the ones used and, transitively, what they use. */
  private listMoveClosure(
    names: readonly string[],
    isShared: (name: string) => boolean,
    definitionByName: ReadonlyMap<string, IModelDefinition>,
  ): string[] {
    const closure = new Set<string>();
    const pending = [...names];
    for (let name = pending.shift(); name !== undefined; name = pending.shift()) {
      const definition = definitionByName.get(name);
      if (definition === undefined || closure.has(name) || isShared(name)) {
        continue;
      }
      closure.add(name);
      pending.push(...this.listUses(definition));
    }
    return [...closure];
  }

  /**
   * Builds the patch that moves each model's config entry under `$shared`.
   *
   * @returns the patch, or `undefined` when a model has no config entry.
   */
  private buildPatch(
    names: readonly string[],
    declaredByName: ReadonlyMap<string, IDeclaredModel>,
  ): IFixPatch | undefined {
    const models = names.flatMap((name) => declaredByName.get(name) ?? []);
    if (models.some(({ location }) => location.config === null)) {
      return undefined;
    }
    return {
      operations: models.map(({ resourcePath, configName }) => ({
        kind: FixOperationKind.move,
        keyPath: this.keyPathService.format(this.toEntryTokens(resourcePath, configName)),
        value: this.keyPathService.format(this.toEntryTokens([sharedResourceName], configName)),
      })),
    };
  }

  /** The key tokens of a `models` entry: `resources.<r>.subresources.<s>.models.<name>`. */
  private toEntryTokens(resourcePath: readonly string[], configName: string): string[] {
    return [
      'resources',
      ...resourcePath.flatMap((name, index) => (index === 0 ? [name] : ['subresources', name])),
      'models',
      configName,
    ];
  }
}
