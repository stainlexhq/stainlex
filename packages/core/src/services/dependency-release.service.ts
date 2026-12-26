import { resolveReleaseBranch } from '@stainlex/config';
import {
  goModulePath,
  goSumPath,
  releaseManifestFileName,
  rootPackagePath,
} from '@stainlex/release';
import { productionRemote } from '@stainlex/repo';
import type { ICliTargetModel, ISdkModel } from '@stainlex/sdk-model';
import { cliTarget } from '@stainlex/target-cli';
import { goTarget, type IDependencyRelease } from '@stainlex/writer-kit';

import type { IDependencyReleaseParts } from '../interfaces/i-dependency-release-parts.js';
import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';

/**
 * Gives `build --integrate` what a CLI's own repository says of its releases: the CLI's version, which decides its module
 * path from major version 2 on (ruling R42), and the Go SDK's version it requires, with that version's hashes (F30, F38,
 * M10 task 833, seam S6).
 *
 * @remarks
 * - The CLI's version is the one of `.release-please-manifest.json` on its release branch, where the last release landed;
 *   the release itself writes the path of the version it publishes.
 * - The Go SDK's version and hashes are those of `go.mod` and `go.sum` on the integrated branch, where the release of the
 *   SDK put them (`CliDependencyBumpService`). So `build` needs no network and never undoes that commit.
 * - A plain `build` has an output path and no repository to read, so it writes a CLI that has no release yet.
 */
export class DependencyReleaseService {
  /**
   * @param parts - git, the Go SDK's module path and the readers of the release files.
   */
  constructor(private readonly parts: IDependencyReleaseParts) {}

  /**
   * Adds the releases to what the targets are built from.
   *
   * @param inputs - the stage's inputs.
   * @param clones - the run's clones.
   * @returns the inputs; as given when the run builds no CLI.
   * @throws ReleaseFileInvalidException when the CLI's manifest is invalid.
   * @throws GitCommandFailedException when git cannot run.
   */
  async applyReleases(
    inputs: ITargetBuildInputs,
    clones: readonly IIntegrationClone[],
  ): Promise<ITargetBuildInputs> {
    const clone = clones.find(({ target }) => target === cliTarget);
    const model =
      inputs.targetModels.find(({ target }) => target === cliTarget)?.model ?? inputs.model;
    if (clone === undefined || model.cliTarget === null) {
      return inputs;
    }
    const ownVersion = await this.readOwnVersion(inputs, clone);
    const release = await this.readSdkRelease(clone, model, model.cliTarget);
    const releasedModel: ISdkModel = {
      ...model,
      cliTarget: {
        ...model.cliTarget,
        ...(ownVersion === null ? {} : { releasedVersion: ownVersion }),
        ...(release === null ? {} : { goSdkVersion: release.version }),
      },
    };
    return {
      ...inputs,
      targetModels: [
        ...inputs.targetModels.filter(({ target }) => target !== cliTarget),
        { target: cliTarget, model: releasedModel },
      ],
      dependencyReleases: new Map(release === null ? [] : [[goTarget, release]]),
    };
  }

  /** The version the CLI released last, or `null` before its first release. */
  private async readOwnVersion(
    { config }: ITargetBuildInputs,
    clone: IIntegrationClone,
  ): Promise<string | null> {
    const releaseBranch = resolveReleaseBranch(
      config.targets,
      cliTarget,
      config.organization.github_org,
    );
    const text =
      (await this.readFile(
        clone,
        `refs/remotes/${productionRemote}/${releaseBranch}`,
        releaseManifestFileName,
      )) ??
      (await this.readFile(clone, `refs/heads/${clone.integratedBranch}`, releaseManifestFileName));
    const { releaseManifestService } = this.parts;
    return text === null
      ? null
      : releaseManifestService.findVersion(
          releaseManifestService.read(text, releaseManifestFileName),
          rootPackagePath,
        );
  }

  /**
   * The released Go SDK the CLI requires. A version the config sets wins, with the hashes the CLI has for it.
   *
   * @returns the release, or `null` when `go.sum` holds no hash of it: the CLI has met no release of the SDK, or the SDK
   *   moved to another module path since.
   */
  private async readSdkRelease(
    clone: IIntegrationClone,
    model: ISdkModel,
    { goSdkPackage, goSdkVersion }: ICliTargetModel,
  ): Promise<IDependencyRelease | null> {
    const branch = `refs/heads/${clone.integratedBranch}`;
    const path = goSdkPackage ?? this.parts.modulePathService.resolveModulePath(model.goTarget);
    const version =
      goSdkVersion?.replace(/^(?=\d)/u, 'v') ??
      this.findRequiredVersion(await this.readFile(clone, branch, goModulePath), path);
    if (path === null || version === undefined) {
      return null;
    }
    const goSum = (await this.readFile(clone, branch, goSumPath)) ?? '';
    const goSumLines = this.parts.goModuleFilesService.listSumLines(goSum, { path, version });
    return goSumLines.length === 0 ? null : { version, goSumLines };
  }

  /** The version `go.mod` requires a module at, if it does. */
  private findRequiredVersion(goMod: string | null, path: string | null): string | undefined {
    return this.parts.goModuleFilesService
      .listRequirements(goMod ?? '')
      .find((requirement) => requirement.path === path)?.version;
  }

  /** Reads a file of a branch; `null` when the branch or the file is not there, as in a new repository. */
  private async readFile(
    { outputPath }: IIntegrationClone,
    revision: string,
    path: string,
  ): Promise<string | null> {
    const isThere = (await this.parts.gitBranchService.findTip(outputPath, revision)) !== null;
    return isThere ? this.parts.history.readFileAt(outputPath, revision, path) : null;
  }
}
