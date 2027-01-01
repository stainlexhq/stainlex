import type { IResourceConfig } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';
import type { IOpenApiSchema } from '@stainlex/openapi';

import { firstFallbackSuffix } from '../constants/name-fallback.constant.js';
import { reservedNamePrefix } from '../constants/reserved-resource-names.constant.js';
import type { ICasingModel } from '../interfaces/i-casing-model.js';
import type { IDeclaredModel } from '../interfaces/i-declared-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IModelDeclarationParts } from '../interfaces/i-model-declaration-parts.js';
import type { IModelDeclarationSource } from '../interfaces/i-model-declaration-source.js';

/**
 * Reads the declared models: every `resources.<r>.models` entry, at any depth of `subresources`,
 * then every `x-stainless-model` (F7, F8), with the schema each one names and the attributes its
 * declaration gives.
 *
 * @remarks
 * `ModelReferenceService` turns each `openapi_uri` and each `deduplicate` entry into a canonical
 * reference, refusing what it cannot read. `type: alias` declares an alias, resolved by
 * `ModelDefinitionService`.
 *
 * A listed copy renders as the model wherever the type walk meets it. An inline request-body root
 * listed in `deduplicate` changes nothing, because a body is flattened into parameters whether or
 * not it is a model, as a `$ref` body to the model is.
 *
 * Two declarations with one type name are `Model/DuplicateName` (the later is dropped); two models
 * of one schema, by its own reference or a `deduplicate` entry, are `Model/DuplicateDefinition`
 * (both kept, the first holding the schema's uses).
 * An `x-stainless-model` naming a model the config already declares adds nothing: the config wins.
 */
export class ModelDeclarationService {
  /**
   * @param parts - the model-reference service that reads each schema value, the type-reference
   *   service that follows each reference, the attribute, extension, naming and schema-diagnostic
   *   services and the key-path writer.
   */
  constructor(private readonly parts: IModelDeclarationParts) {}

  /**
   * Resolves every declared model's schema and attributes.
   *
   * @param context - the config, its key order and positions, the spec, the casing and the collector.
   * @returns the config's models in source order across resources, then the spec's in spec order,
   *   without those whose schema cannot be found and the later of two with one name.
   */
  resolveDeclaredModels(context: IModelDeclarationContext): IDeclaredModel[] {
    const configModels = this.listConfigSources(context).flatMap((source) =>
      this.declare(source, context),
    );
    const specModels = this.parts.modelExtensionService
      .listSpecDeclarations(context, configModels)
      .flatMap((source) => this.declare(source, context));
    return this.renameClassClashes(
      this.dropDuplicates([...configModels, ...specModels], context),
      context,
    );
  }

  /**
   * Lists every reference a declared model covers, in source order: its own reference, when it has
   * a schema, then each of its `deduplicate` entries (erratum 33-R3(1)): what the SDK-model
   * build keys its model-by-reference lookup on.
   *
   * @param declaredModels - the declared models, in source order.
   * @returns each covered reference paired with the name of the model that covers it.
   */
  listModelReferences(declaredModels: readonly IDeclaredModel[]): Array<[string, string]> {
    return declaredModels.flatMap(
      ({ name, reference, schema, duplicateReferences }): Array<[string, string]> =>
        [...(reference === null || schema === null ? [] : [reference]), ...duplicateReferences].map(
          (covered) => [covered, name],
        ),
    );
  }

  /**
   * Lists the dotted link of every declared model that is not an alias, with its type name, in
   * source order: what an alias's `to`, a `param_model` and an `x-stainless-model` path look up.
   *
   * @param declaredModels - the declared models, in source order.
   * @returns each link paired with the name of the model it links to.
   */
  listModelLinks(declaredModels: readonly IDeclaredModel[]): Array<[string, string]> {
    return declaredModels.flatMap(
      ({ name, resourcePath, configName, aliasTarget }): Array<[string, string]> =>
        aliasTarget === null
          ? [[this.parts.modelNamingService.formatModelLink(resourcePath, configName), name]]
          : [],
    );
  }

  /**
   * Lists the models of every resource in source order, `$shared` included: a resource's own, then
   * those of its sub-resources, to any depth.
   */
  private listConfigSources(context: IModelDeclarationContext): IModelDeclarationSource[] {
    const { config, keyOrder } = context;
    return keyOrder
      .listChildNames(['resources'])
      .flatMap((name) =>
        this.listResourceSources(['resources', name], [name], config.resources?.[name], context),
      );
  }

  /**
   * Lists one resource's `models` entries, then its sub-resources', depth first. A sub-resource
   * named with the reserved `$` prefix is refused by the resource tree, so its models are not read.
   *
   * @param keyTokens - the resource's config key tokens, for example `['resources', 'accounts']`.
   * @param resourcePath - the resource's names from the top, for example `['accounts']`.
   * @param resourceConfig - the resource's config, or `undefined` when its value is empty.
   * @param context - the declaration context.
   */
  private listResourceSources(
    keyTokens: readonly string[],
    resourcePath: readonly string[],
    resourceConfig: IResourceConfig | undefined,
    context: IModelDeclarationContext,
  ): IModelDeclarationSource[] {
    const { keyOrder } = context;
    const ownSources = keyOrder.listChildNames([...keyTokens, 'models']).flatMap((configName) => {
      const value = resourceConfig?.models?.[configName];
      if (value === undefined) {
        return [];
      }
      return [
        {
          resourcePath,
          configName,
          modelConfig: typeof value === 'string' ? { openapi_uri: value } : value,
          location: this.locateConfigKey([...keyTokens, 'models', configName], context),
        },
      ];
    });
    const subresourceTokens = [...keyTokens, 'subresources'];
    const subresourceSources = keyOrder
      .listChildNames(subresourceTokens)
      .filter((name) => !name.startsWith(reservedNamePrefix))
      .flatMap((name) =>
        this.listResourceSources(
          [...subresourceTokens, name],
          [...resourcePath, name],
          resourceConfig?.subresources?.[name],
          context,
        ),
      );
    return [...ownSources, ...subresourceSources];
  }

  /**
   * Resolves one declaration into a declared model.
   *
   * @returns the model, or nothing when its schema cannot be found or an alias names no target.
   */
  private declare(
    source: IModelDeclarationSource,
    context: IModelDeclarationContext,
  ): IDeclaredModel[] {
    const { modelConfig } = source;
    if (modelConfig.type === 'alias') {
      if (modelConfig.to === undefined) {
        this.parts.modelReferenceService.reportNotFound(
          source,
          'is an alias that gives no to',
          context,
        );
        return [];
      }
      return [
        this.toDeclaredModel(
          source,
          { reference: null, schema: null, aliasTarget: modelConfig.to },
          context,
        ),
      ];
    }
    const reference = this.parts.modelReferenceService.resolveReference(source, context);
    const schema =
      reference === null
        ? null
        : this.parts.typeReferenceService.resolveSchema({ $ref: reference }, context);
    return schema === null
      ? []
      : [this.toDeclaredModel(source, { reference, schema, aliasTarget: null }, context)];
  }

  /** Builds a declared model from its declaration and what it names. */
  private toDeclaredModel(
    source: IModelDeclarationSource,
    target: Pick<IDeclaredModel, 'reference' | 'schema' | 'aliasTarget'>,
    context: IModelDeclarationContext,
  ): IDeclaredModel {
    return {
      ...this.readAttributes(source, target.schema, target.reference, context),
      ...target,
      name: this.parts.modelNamingService.resolveTypeName(source.configName, context.casing),
      nameBeforeClassRename: null,
      configKeyPath: source.location.config?.keyPath ?? null,
      configName: source.configName,
      resourcePath: source.resourcePath,
      isStandaloneApi: this.isStandaloneResource(source.resourcePath, context),
      location: source.location,
    };
  }

  /**
   * Whether the resource a model is declared under sets `standalone_api: true`, walking `resources`
   * and each `subresources` down to it; `false` for `$shared`, which has no config. The one place a
   * declared model's flag is read, whether a config entry or `x-stainless-model` declares it.
   */
  private isStandaloneResource(
    resourcePath: readonly string[],
    context: IModelDeclarationContext,
  ): boolean {
    const [topName, ...nestedNames] = resourcePath;
    let config = topName === undefined ? undefined : context.config.resources?.[topName];
    for (const name of nestedNames) {
      config = config?.subresources?.[name];
    }
    return config?.standalone_api === true;
  }

  /** Reads the attributes a declaration and its schema give a model. */
  private readAttributes(
    source: IModelDeclarationSource,
    schema: IOpenApiSchema | null,
    reference: string | null,
    context: IModelDeclarationContext,
  ): Pick<
    IDeclaredModel,
    | 'paramsModelTarget'
    | 'deprecation'
    | 'excludedTargets'
    | 'isForced'
    | 'isParamsForced'
    | 'duplicateReferences'
  > {
    const { modelAttributeService, schemaDiagnosticService } = this.parts;
    const { modelConfig } = source;
    const schemaPointer =
      reference === null ? '' : schemaDiagnosticService.toSchemaPointer(reference);
    return {
      paramsModelTarget: modelConfig.param_model ?? null,
      deprecation: modelAttributeService.resolveDeprecation(source, schema, schemaPointer, context),
      excludedTargets: modelAttributeService.resolveExcludedTargets(
        source,
        schema,
        schemaPointer,
        context,
      ),
      isForced: modelConfig.force_generation === true,
      isParamsForced: modelConfig.force_params_generation === true,
      duplicateReferences: this.parts.modelReferenceService.resolveDuplicateReferences(
        source,
        context,
      ),
    };
  }

  /**
   * Drops the later of two models with one type name (`Model/DuplicateName`) and reports a model
   * whose schema an earlier one already names (`Model/DuplicateDefinition`).
   */
  private dropDuplicates(
    declaredModels: readonly IDeclaredModel[],
    context: IModelDeclarationContext,
  ): IDeclaredModel[] {
    const kept: IDeclaredModel[] = [];
    for (const model of declaredModels) {
      const sameName = kept.find(({ name }) => name === model.name);
      if (sameName === undefined) {
        this.reportSharedSchema(model, kept, context);
        kept.push(model);
      } else {
        context.collector.add({
          code: 'Model/DuplicateName',
          severity: DiagnosticSeverity.error,
          message: `The model ${this.parts.modelNamingService.formatModelLink(model.resourcePath, model.configName)} is named ${model.name}, as ${this.parts.modelNamingService.formatModelLink(sameName.resourcePath, sameName.configName)} already is, so it is left out.`,
          location: model.location,
          target: null,
          fix: 'Give one of the two models another name.',
        });
      }
    }
    return kept;
  }

  /**
   * Renames a model whose name is the class of a resource in one of its two families (its
   * resource's parent's and its resource's own, `ModelNamingService.resolveTypeNameFamilies`): a
   * TypeScript parent namespace and index export both, so the build would fail at `tsc` (M5c task
   * 494). The model takes the next free `<name><n>` from 2 and raises `Name/Collision` (Warning),
   * as a nested type does; the class keeps its name, which the config's resource key gives. The
   * name it had is kept as `nameBeforeClassRename`, for a target whose classes never clash.
   * Renaming the model, not the class, is stainlex-own: UNCONFIRMED (D38). A model named like its own
   * resource's class, or a sub-resource's of it, keeps its name, as the pins do
   * (`isNameKeptBesideClass`, H-M7 7).
   *
   * @param models - the declared models, in source order.
   * @param context - the declaration context.
   * @returns the models, a clashing one renamed.
   */
  private renameClassClashes(
    models: readonly IDeclaredModel[],
    context: IModelDeclarationContext,
  ): IDeclaredModel[] {
    const { modelNamingService } = this.parts;
    const classNames = modelNamingService.listResourceClassNames(context.keyOrder, context.casing);
    const takenNames = new Set(models.map(({ name }) => name));
    return models.map((model) => {
      const families = modelNamingService.resolveTypeNameFamilies(
        model.resourcePath.flatMap((name, index) => [
          index === 0 ? 'resources' : 'subresources',
          name,
        ]),
      );
      const findClassFamily = (name: string): string | undefined =>
        families.find((family) => classNames.get(family)?.has(name) === true);
      const clashFamily = findClassFamily(model.name);
      if (
        clashFamily === undefined ||
        this.isNameKeptBesideClass(model, families, classNames, context.casing)
      ) {
        return model;
      }
      let name = model.name;
      for (
        let suffix = firstFallbackSuffix;
        findClassFamily(name) !== undefined || takenNames.has(name);
        suffix += 1
      ) {
        name = `${model.name}${String(suffix)}`;
      }
      takenNames.add(name);
      const scope = clashFamily === '' ? 'at the top level' : `under ${clashFamily}`;
      context.collector.add({
        code: 'Name/Collision',
        severity: DiagnosticSeverity.warning,
        message: `The model ${modelNamingService.formatModelLink(model.resourcePath, model.configName)} would be named ${model.name}, which is also the class name of a resource ${scope}, so it is named ${name}.`,
        location: model.location,
        target: null,
        fix: 'Give the model another name, or rename the resource.',
      });
      return { ...model, name, nameBeforeClassRename: model.name };
    });
  }

  /**
   * Says whether a model named like a resource class keeps its name, as hypeman-ts `22f83f9d` and
   * hypeman-go 0.21.0 both show it does (H-M7 7), in the two shapes those pins have:
   * - the only class it is named like is its own, top-level resource's (`Resources` beside the
   *   resource `resources`): TypeScript merges the class and the interface in the one file;
   * - the only class it is named like is a direct sub-resource's of its resource (`SnapshotSchedule`
   *   beside `instances.snapshot_schedule`): TypeScript reaches the model through its resource's
   *   module, `InstancesAPI.SnapshotSchedule`. That module's name is made from the resource's class,
   *   so the model is still renamed when another resource has that class (stainlex-own).
   *
   * A nested model named like its own sub-resource's class is renamed: no pin shows that merge, and the
   * parent's namespace would export the name twice (review finding 1). Any other clash is renamed too.
   *
   * @param model - the declared model.
   * @param families - its families, parent's first.
   * @param classNames - every resource's class name, by family.
   * @param casing - the SDK's casing, which cases the model's resource name as a class name.
   * @returns `true` when the model keeps its name.
   */
  private isNameKeptBesideClass(
    model: IDeclaredModel,
    families: readonly string[],
    classNames: ReadonlyMap<string, ReadonlySet<string>>,
    casing: ICasingModel,
  ): boolean {
    const ownResourceName = model.resourcePath.at(-1);
    if (ownResourceName === undefined) {
      return false;
    }
    const ownFamily = model.resourcePath.join('.');
    const ownClassName = this.parts.modelNamingService.toPascalCase(ownResourceName, casing);
    const clashFamilies = families.filter(
      (family) => classNames.get(family)?.has(model.name) === true,
    );
    if (clashFamilies.every((family) => family === ownFamily)) {
      return [...classNames.values()].filter((names) => names.has(ownClassName)).length === 1;
    }
    const isOwnClassTopLevel = model.resourcePath.length === 1 && ownClassName === model.name;
    return isOwnClassTopLevel && !clashFamilies.includes(ownFamily);
  }

  /**
   * Reports a model that covers a schema reference an earlier model already covers, by its own
   * reference or a `deduplicate` entry. A model covers only the `$ref`s to its own schema and the
   * schemas it deduplicates, so two models whose schemas are merely equal each keep their own
   * (erratum 33-R3(1), ruling R8).
   */
  private reportSharedSchema(
    model: IDeclaredModel,
    earlierModels: readonly IDeclaredModel[],
    context: IModelDeclarationContext,
  ): void {
    const coveredReferences = this.listCoveredReferences(model);
    const earlier = earlierModels.find((candidate) =>
      this.listCoveredReferences(candidate).some((reference) =>
        coveredReferences.includes(reference),
      ),
    );
    if (earlier !== undefined) {
      context.collector.add({
        code: 'Model/DuplicateDefinition',
        severity: DiagnosticSeverity.warning,
        message: `The model ${model.name} has the same schema as ${earlier.name}, which names every use of it.`,
        location: model.location,
        target: null,
        fix: `Declare the schema once, or alias ${model.name} to ${earlier.name} with type: alias.`,
      });
    }
  }

  /** Lists the schema references a model covers: its own, then its `deduplicate` entries'. */
  private listCoveredReferences(model: IDeclaredModel): readonly string[] {
    return model.reference === null
      ? model.duplicateReferences
      : [model.reference, ...model.duplicateReferences];
  }

  private locateConfigKey(
    keyTokens: readonly string[],
    context: IModelDeclarationContext,
  ): IDiagnosticLocation {
    return this.parts.keyPathService.locateConfigKey(context.configDocument, keyTokens);
  }
}
