import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ITargetOutputPath } from '@stainlex/config';
import {
  type ReleaseManifestService,
  releaseManifestFileName,
  rootPackagePath,
} from '@stainlex/release';
import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import type { IDependencyRelease } from '@stainlex/writer-kit';

import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';
import type { IExcludedMembers } from '../interfaces/i-excluded-members.js';
import type { ITargetModel } from '../interfaces/i-target-model.js';

/**
 * Makes a dependent target follow the target it is built on (F20, F30; M8 task 733, M10 seams S4–S6):
 * the CLI wraps the Go SDK, so it never calls a method the Go SDK left out, its checks find the Go
 * SDK's output, and it is told the Go SDK's released version.
 *
 * @remarks
 * - The dependencies come from `targetDependencies` (`cli → go`). A target with none is untouched:
 *   its model is returned as given, and it gets no dependency release.
 * - The skips cascade at member level: each resource, method and declared model the dependency's
 *   model excludes for the dependency (from config `skip`/`only`, or left out under
 *   `--skip-unsupported`) also excludes the dependent, written as a config `skip` is.
 * - Dependencies are written and skipped first because the registry lists them first (`go` before
 *   `cli`), so a dependency's model and output exist when its dependent needs them.
 */
export class DependencyTargetService {
  /**
   * @param targetDependencies - the targets each target is built on, keyed by target name.
   * @param releaseManifestService - reads a dependency's release manifest.
   */
  constructor(
    private readonly targetDependencies: ReadonlyMap<string, readonly string[]>,
    private readonly releaseManifestService: ReleaseManifestService,
  ) {}

  /**
   * Copies each dependency's exclusions into the dependent's model, before the dependent is
   * inspected.
   *
   * @param target - the target about to be inspected.
   * @param model - the SDK model it would inspect.
   * @param targetModels - the models of the targets inspected so far; a dependency missing from it
   *   (blocked by its own refusal) contributes the exclusions the SDK model itself gives it.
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
   * Finds a dependency's output path, for its dependent's check-only configs.
   *
   * @param dependency - the dependency's target, for example `go`.
   * @param targetOutputPaths - each target's output path.
   * @returns the dependency's output path.
   * @throws MissingOutputPathException when the dependency has none.
   */
  resolveDependencyOutputPath(
    dependency: string,
    targetOutputPaths: readonly ITargetOutputPath[],
  ): string {
    const outputPath = targetOutputPaths.find(({ target }) => target === dependency)?.outputPath;
    if (outputPath === undefined) {
      throw new MissingOutputPathException(dependency);
    }
    return outputPath;
  }

  /**
   * Reads what each of a target's dependencies has released, from the release manifest in the
   * dependency's output path. `goSumLines` is empty: `build` has no release to read them from (M10
   * task 833 fills them in action release mode).
   *
   * @param target - the target being written.
   * @param targetOutputPaths - each target's output path.
   * @returns the releases keyed by dependency target; a dependency with no output path, no manifest
   *   or no root entry in it (a new SDK) has no entry.
   * @throws ReleaseFileInvalidException when a dependency's manifest is invalid.
   */
  async readDependencyReleases(
    target: string,
    targetOutputPaths: readonly ITargetOutputPath[],
  ): Promise<ReadonlyMap<string, IDependencyRelease>> {
    const releases = new Map<string, IDependencyRelease>();
    for (const dependency of this.targetDependencies.get(target) ?? []) {
      const outputPath = targetOutputPaths.find(
        (candidate) => candidate.target === dependency,
      )?.outputPath;
      const version =
        outputPath === undefined ? null : await this.readReleasedVersion(outputPath);
      if (version !== null) {
        releases.set(dependency, { version, goSumLines: [] });
      }
    }
    return releases;
  }

  /**
   * Reads the root package's version from an output path's release manifest.
   *
   * @returns the version, or `null` when there is no manifest or it has no root entry.
   */
  private async readReleasedVersion(outputPath: string): Promise<string | null> {
    const text = await readFile(join(outputPath, releaseManifestFileName), 'utf8').catch(
      (error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return null;
        }
        throw error;
      },
    );
    if (text === null) {
      return null;
    }
    const manifest = this.releaseManifestService.read(text, releaseManifestFileName);
    return this.releaseManifestService.findVersion(manifest, rootPackagePath);
  }

  /**
   * Lists the resources, methods and declared models a model excludes for one target.
   */
  private listExcludedMembers(model: ISdkModel, target: string): IExcludedMembers {
    const resourcePaths = new Set<string>();
    const methodPaths = new Set<string>();
    const visit = (resource: IResourceModel, parentPath: string | null): void => {
      const resourcePath = parentPath === null ? resource.name : `${parentPath}.${resource.name}`;
      if (resource.excludedTargets.includes(target)) {
        resourcePaths.add(resourcePath);
      }
      resource.methods
        .filter(({ excludedTargets }) => excludedTargets.includes(target))
        .forEach(({ name }) => methodPaths.add(`${resourcePath}.${name}`));
      resource.subresources.forEach((child) => visit(child, resourcePath));
    };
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
  private excludeMembers(
    model: ISdkModel,
    excluded: IExcludedMembers,
    target: string,
  ): ISdkModel {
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
      resources: model.resources.map((resource) => toResource(resource, null)),
      models: model.models.map((definition) =>
        excluded.modelNames.has(definition.name)
          ? { ...definition, excludedTargets: exclude(definition.excludedTargets) }
          : definition,
      ),
    };
  }
}
