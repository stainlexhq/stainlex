import type { ICliTargetModel, ISdkModel } from '@stainlex/sdk-model';
import { defaultGoLanguageVersion, type ModulePathService } from '@stainlex/target-go/naming';
import {
  goTarget,
  type IDependencyRelease,
  initialSdkVersion,
  TargetConfigurationException,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { toDefaultCliGoVersion } from '../constants/cli-go-version.constant.js';
import {
  describeVersionsOfPath,
  isVersionOfPath,
  toFirstSdkVersion,
} from '../constants/cli-sdk-version.constant.js';
import { cliTarget, sdkVersionKey } from '../constants/cli-target.constant.js';
import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';

/** The host of a module path derived from a repository. */
const repositoryHost = 'github.com';

/** The major version of a Go or npm version: `4` of `v4.46.0` or `4.46.0`. */
const majorVersionPattern = /^v?(\d+)\./u;

/** A module path that already ends in its major version. */
const majorSuffixPattern = /\/v\d+$/u;

/** The first major version whose module path carries it (go.dev/ref/mod#major-version-suffixes). */
const firstSuffixedMajor = 2;

/**
 * Resolves the Go module a CLI is written as, and the Go SDK it requires (F30, M10 task 795; design
 * §4.3, D200).
 *
 * @remarks
 * The repository and the binary name are the SDK model's, already resolved (D209, M8 task 707): this
 * service derives neither. The module path is a pure function of the target and the CLI's own version
 * ({@link resolveModulePath}), which `build` and the release both call, so one version never gives two
 * paths (ruling R42): a published module path is permanent.
 */
export class CliModuleIdentityService {
  /**
   * @param modulePathService - resolves the Go SDK's module path, as the Go writer does.
   */
  constructor(private readonly modulePathService: ModulePathService) {}

  /**
   * Resolves the CLI's own module path: `go_module_path_override`, else `github.com/<org>/<repo>` of
   * its repository; then `/vN` from major version 2, which Go requires (the config reference says the
   * override gets it too), unless the path already ends in one.
   *
   * @param cliTargetModel - the CLI target, or `null` when `targets.cli` is absent.
   * @param cliVersion - the CLI's own version (R-1), never the SDK's. In `build` it is the initial
   *   one, which needs no suffix; the release passes the version it publishes (M10 task 833).
   * @returns the path, or `null` when no key gives one.
   */
  resolveModulePath(cliTargetModel: ICliTargetModel | null, cliVersion: string): string | null {
    if (cliTargetModel === null) {
      return null;
    }
    const { goModulePathOverride, repositorySlug } = cliTargetModel;
    if (goModulePathOverride !== undefined) {
      return this.appendMajorSuffix(goModulePathOverride, cliVersion);
    }
    return repositorySlug === null
      ? null
      : this.appendMajorSuffix(`${repositoryHost}/${repositorySlug}`, cliVersion);
  }

  /**
   * Resolves the module path the CLI imports the Go SDK by: `go_sdk_package`, else exactly what the Go
   * writer writes, with no suffix added.
   *
   * @param model - the SDK model.
   * @returns the path, or `null` when the Go target has none.
   * @throws TargetConfigurationException (`Go/ModulePathConflict`) when the Go target sets two.
   */
  resolveSdkModulePath(model: ISdkModel): string | null {
    return (
      model.cliTarget?.goSdkPackage ?? this.modulePathService.resolveModulePath(model.goTarget)
    );
  }

  /**
   * Resolves everything the CLI's `go.mod`, imports and entry point are written with.
   *
   * @param model - the SDK model.
   * @param dependencyReleases - what the Go SDK has released: empty in `build` (ruling R35), filled at
   *   release by M10 task 833.
   * @param cliVersion - the CLI's own version; the initial one in `build`.
   * @returns the identity. The SDK's version is `go_sdk_version`, else its release, else the first one
   *   its module path allows (UNCONFIRMED, U-8).
   * @throws TargetConfigurationException (`CLI/GoSdkVersionMismatch`) when that version contradicts the
   *   SDK's module path; `CliShapeFinder` reports a set one first, so only a release reaches it.
   * @throws UnwritableSdkModelException, as an internal guard, when a target, a module path or the Go
   *   package name is missing, which `CliShapeFinder` and the Go target report first.
   */
  resolveIdentity(
    model: ISdkModel,
    dependencyReleases: ReadonlyMap<string, IDependencyRelease>,
    cliVersion: string = initialSdkVersion,
  ): ICliModuleIdentity {
    const { cliTarget: cliTargetModel, goTarget: goTargetModel } = model;
    const modulePath = this.resolveModulePath(cliTargetModel, cliVersion);
    const sdkModulePath = this.resolveSdkModulePath(model);
    const sdkPackageName = goTargetModel?.packageName;
    if (
      cliTargetModel === null ||
      modulePath === null ||
      sdkModulePath === null ||
      sdkPackageName === undefined
    ) {
      throw new UnwritableSdkModelException(
        cliTarget,
        'the Go module',
        'targets.cli, its module path, the Go SDK module path and targets.go.package_name must all be set',
      );
    }
    this.assertSdkVersion(model, dependencyReleases);
    return {
      modulePath,
      version: cliVersion,
      binaryName: cliTargetModel.binaryName,
      sdkModulePath,
      sdkPackageName,
      sdkVersion: this.resolveSdkVersion(cliTargetModel, dependencyReleases, sdkModulePath),
      goVersion: this.resolveGoVersion(model),
    };
  }

  /** The CLI's `go` directive: `go_language_version`, else the later of what its modules and the Go SDK need. */
  private resolveGoVersion(model: ISdkModel): string {
    return (
      model.cliTarget?.goLanguageVersion ?? toDefaultCliGoVersion(this.resolveSdkGoVersion(model))
    );
  }

  /**
   * Resolves the Go version the Go SDK declares.
   *
   * @param model - the SDK model.
   * @returns its `go` directive.
   */
  resolveSdkGoVersion({ goTarget: goTargetModel }: ISdkModel): string {
    return goTargetModel?.goLanguageVersion ?? defaultGoLanguageVersion;
  }

  /** Adds `/vN` from major version 2 to a path that has none. */
  private appendMajorSuffix(path: string, cliVersion: string): string {
    const major = Number(majorVersionPattern.exec(cliVersion)?.[1] ?? 0);
    return major < firstSuffixedMajor || majorSuffixPattern.test(path)
      ? path
      : `${path}/v${String(major)}`;
  }

  /**
   * Says that the Go SDK's version contradicts its module path, whose major versions Go wants the same.
   *
   * @param model - the SDK model.
   * @param dependencyReleases - what the Go SDK has released: empty in `build`.
   * @returns the sentence, naming both values and where each is set, or `null` when they agree, or when
   *   the version is the default, which follows the path.
   * @throws TargetConfigurationException (`Go/ModulePathConflict`) when the Go target sets two paths.
   */
  findSdkVersionProblem(
    model: ISdkModel,
    dependencyReleases: ReadonlyMap<string, IDependencyRelease>,
  ): string | null {
    const modulePath = this.resolveSdkModulePath(model);
    const setVersion = model.cliTarget?.goSdkVersion;
    const version = setVersion ?? dependencyReleases.get(goTarget)?.version;
    if (modulePath === null || version === undefined || isVersionOfPath(version, modulePath)) {
      return null;
    }
    const source = setVersion === undefined ? "the Go SDK's released version" : sdkVersionKey;
    return `${source} is ${version}, but ${this.findSdkPathKey(model)} makes the Go SDK's module path ${modulePath}, which needs ${describeVersionsOfPath(modulePath)}; change one of the two`;
  }

  /** Refuses a Go SDK version its module path does not allow. */
  private assertSdkVersion(
    model: ISdkModel,
    dependencyReleases: ReadonlyMap<string, IDependencyRelease>,
  ): void {
    const problem = this.findSdkVersionProblem(model, dependencyReleases);
    if (problem !== null) {
      throw new TargetConfigurationException(
        cliTarget,
        'CLI/GoSdkVersionMismatch',
        sdkVersionKey,
        `${problem}.`,
      );
    }
  }

  /**
   * Finds the key the Go SDK's module path comes from, in the order `resolveSdkModulePath` reads them.
   *
   * @param model - the SDK model.
   * @returns the key's path.
   */
  findSdkPathKey({ cliTarget: cliTargetModel, goTarget: goTargetModel }: ISdkModel): string {
    if (cliTargetModel?.goSdkPackage !== undefined) {
      return 'targets.cli.options.go_sdk_package';
    }
    if (goTargetModel?.modulePath !== undefined) {
      return 'targets.go.module_path';
    }
    return goTargetModel?.goModulePathOverride === undefined
      ? 'targets.go.production_repo'
      : 'targets.go.options.go_module_path_override';
  }

  /** The Go SDK's version as `go.mod` writes it: a manifest's has no leading `v`. */
  private resolveSdkVersion(
    { goSdkVersion }: ICliTargetModel,
    dependencyReleases: ReadonlyMap<string, IDependencyRelease>,
    sdkModulePath: string,
  ): string {
    const version =
      goSdkVersion ?? dependencyReleases.get(goTarget)?.version ?? toFirstSdkVersion(sdkModulePath);
    return /^\d/u.test(version) ? `v${version}` : version;
  }
}
