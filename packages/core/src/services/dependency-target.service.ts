import { existsSync, readdirSync } from 'node:fs';

import type { ITargetOutputPath } from '@stainlex/config';
import {
  clientResourceName,
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
} from '@stainlex/sdk-model';

import { DependencyOutputMissingException } from '../exceptions/dependency-output-missing.exception.js';
import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';
import type { IExcludedMembers } from '../interfaces/i-excluded-members.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import type { ITargetModel } from '../interfaces/i-target-model.js';

/**
 * Makes a dependent target follow the target it is built on (F20, F30; M8 task 733, M10 seams S4–S6):
 * the CLI wraps the Go SDK, so it never calls a method the Go SDK left out, and its checks find the
 * Go SDK's output.
 *
 * @remarks
 * - The dependencies come from `targetDependencies` (`cli → go`). A target with none is untouched:
 *   its model is returned as given, and it gets no dependency release.
 * - The skips cascade at member level: each resource, method (`$client`'s included) and declared model the dependency's
 *   model excludes for the dependency (from config `skip`/`only`, or left out under
 *   `--skip-unsupported`) also excludes the dependent, written as a config `skip` is.
 * - Dependencies are written and skipped first because the registry lists them first (`go` before
 *   `cli`), so a dependency's model and output exist when its dependent needs them.
 * - What a dependency has released (`ITargetWriterContext.dependencyReleases`) is not read here: in
 *   `build` the dependency's output path holds only generated files (ruling G41), so there is no
 *   release to read. M10 task 833 fills it in action release mode.
 */
export class DependencyTargetService {
  /**
   * @param targetDependencies - the targets each target is built on, keyed by target name.
   */
  constructor(private readonly targetDependencies: ReadonlyMap<string, readonly string[]>) {}

  /**
   * Copies each dependency's exclusions into the dependent's model, before the dependent is
   * inspected.
   *
   * @param target - the target about to be inspected.
   * @param model - the SDK model it would inspect.
   * @param targetModels - the models of the targets inspected so far. A dependency missing from it
   *   (not selected, as under `--target cli`) contributes only the exclusions the SDK model itself
   *   gives it, from config `skip` and `only`: its `--skip-unsupported` skips are unknown. One blocked
   *   by its own refusal blocks its dependent (`reportBlockedDependency`, M10 task 812).
   * @returns the model the target inspects and writes: `model` itself for a target with no
   *   dependency.
   */
  cascadeExclusions(
    target: string,
    model: ISdkModel,
    targetModels: readonly ITargetModel[],
  ): ISdkModel {
    return (this.targetDependencies.get(target) ?? []).reduce((dependentModel, dependency) => {
      const dependencyModel =
        targetModels.find((candidate) => candidate.target === dependency)?.model ?? model;
      return this.excludeMembers(
        dependentModel,
        this.listExcludedMembers(dependencyModel, dependency),
        target,
      );
    }, model);
  }

  /**
   * Refuses a run that would integrate a target without the one it is built on: the merged CLI is checked against
   * the Go SDK, which the same run integrates first.
   *
   * @param targets - the targets the run builds.
   * @returns the targets.
   * @throws DependencyOutputMissingException when one is built on a target the run leaves out.
   */
  requireDependencies(targets: readonly ITargetOutputPath[]): readonly ITargetOutputPath[] {
    for (const { target } of targets) {
      const missing = this.targetDependencies
        .get(target)
        ?.find((dependency) => !targets.some((built) => built.target === dependency));
      if (missing !== undefined) {
        throw new DependencyOutputMissingException(target, missing);
      }
    }
    return targets;
  }

  /**
   * Lists the targets a target is built on.
   *
   * @param target - the target.
   * @returns their names; empty for most targets.
   */
  listDependencies(target: string): readonly string[] {
    return this.targetDependencies.get(target) ?? [];
  }

  /**
   * Describes the targets a target is built on, for its checks.
   *
   * @param target - the target that is checked.
   * @param inputs - the targets the run builds, and each target's output path.
   * @returns the ones this run does not build, whose output is from an earlier run, and how to find the
   *   output path of any.
   */
  describeDependencies(
    target: string,
    {
      enabledTargets,
      targetOutputPaths,
    }: Pick<ITargetBuildInputs, 'enabledTargets' | 'targetOutputPaths'>,
  ): Pick<ITargetCheckRequest, 'earlierDependencies' | 'resolveDependencyOutputPath'> {
    return {
      earlierDependencies: this.listDependencies(target).filter(
        (dependency) => !enabledTargets.includes(dependency),
      ),
      resolveDependencyOutputPath: (dependency) =>
        this.resolveDependencyOutputPath(target, dependency, targetOutputPaths),
    };
  }

  /**
   * Finds a dependency's output path, for its dependent's check-only configs.
   *
   * @param target - the target that is checked, for example `cli`.
   * @param dependency - the dependency's target, for example `go`.
   * @param targetOutputPaths - each target's output path.
   * @returns the dependency's output path.
   * @throws MissingOutputPathException when the dependency has none.
   * @throws DependencyOutputMissingException when nothing is there, or an empty folder: no run has
   *   built the dependency yet.
   */
  resolveDependencyOutputPath(
    target: string,
    dependency: string,
    targetOutputPaths: readonly ITargetOutputPath[],
  ): string {
    const outputPath = targetOutputPaths.find((path) => path.target === dependency)?.outputPath;
    if (outputPath === undefined) {
      throw new MissingOutputPathException(dependency);
    }
    if (!existsSync(outputPath) || readdirSync(outputPath).length === 0) {
      throw new DependencyOutputMissingException(target, dependency);
    }
    return outputPath;
  }

  /**
   * Lists the resources, methods and declared models a model excludes for one target.
   */
  private listExcludedMembers(model: ISdkModel, target: string): IExcludedMembers {
    const resourcePaths = new Set<string>();
    const methodPaths = new Set<string>();
    const visitMethods = (methods: readonly IMethodModel[], resourcePath: string): void =>
      methods
        .filter(({ excludedTargets }) => excludedTargets.includes(target))
        .forEach(({ name }) => methodPaths.add(`${resourcePath}.${name}`));
    const visit = (resource: IResourceModel, parentPath: string | null): void => {
      const resourcePath = parentPath === null ? resource.name : `${parentPath}.${resource.name}`;
      if (resource.excludedTargets.includes(target)) {
        resourcePaths.add(resourcePath);
      }
      visitMethods(resource.methods, resourcePath);
      resource.subresources.forEach((child) => visit(child, resourcePath));
    };
    visitMethods(model.client.methods, clientResourceName);
    model.resources.forEach((resource) => visit(resource, null));
    const modelNames = new Set(
      model.models
        .filter(({ excludedTargets }) => excludedTargets.includes(target))
        .map(({ name }) => name),
    );
    return { resourcePaths, methodPaths, modelNames };
  }

  /**
   * Writes the excluded members into a copy of the dependent's model: each one excludes the
   * dependent too.
   */
  private excludeMembers(model: ISdkModel, excluded: IExcludedMembers, target: string): ISdkModel {
    const exclude = (excludedTargets: readonly string[]): readonly string[] =>
      excludedTargets.includes(target) ? excludedTargets : [...excludedTargets, target];
    const toMethod = (method: IMethodModel, resourcePath: string): IMethodModel =>
      excluded.methodPaths.has(`${resourcePath}.${method.name}`)
        ? { ...method, excludedTargets: exclude(method.excludedTargets) }
        : method;
    const toResource = (resource: IResourceModel, parentPath: string | null): IResourceModel => {
      const resourcePath = parentPath === null ? resource.name : `${parentPath}.${resource.name}`;
      return {
        ...resource,
        excludedTargets: excluded.resourcePaths.has(resourcePath)
          ? exclude(resource.excludedTargets)
          : resource.excludedTargets,
        methods: resource.methods.map((method) => toMethod(method, resourcePath)),
        subresources: resource.subresources.map((child) => toResource(child, resourcePath)),
      };
    };
    return {
      ...model,
      client: {
        ...model.client,
        methods: model.client.methods.map((method) => toMethod(method, clientResourceName)),
      },
      resources: model.resources.map((resource) => toResource(resource, null)),
      models: model.models.map((definition) =>
        excluded.modelNames.has(definition.name)
          ? { ...definition, excludedTargets: exclude(definition.excludedTargets) }
          : definition,
      ),
    };
  }
}
