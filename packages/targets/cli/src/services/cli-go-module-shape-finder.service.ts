import type { ICliTargetModel, ISdkModel } from '@stainlex/sdk-model';
import { goTarget, initialSdkVersion, TargetConfigurationException } from '@stainlex/writer-kit';

import {
  isGoVersionBelow,
  isGoVersionSupported,
  minimumCliGoVersion,
} from '../constants/cli-go-version.constant.js';
import { isModulePathAllowed } from '../constants/cli-module-path.constant.js';
import { toShapeDetail } from '../constants/cli-shape-diagnostics.constant.js';
import { cliTarget, sdkVersionKey } from '../constants/cli-target.constant.js';
import { cliTargetRows } from '../constants/cli-unsupported-rows.constant.js';
import { CliShapeKind } from '../enums/cli-shape-kind.enum.js';
import type { ICliShape } from '../interfaces/i-cli-shape.js';
import type { CliModuleIdentityService } from './cli-module-identity.service.js';

/** The key that sets the CLI's `go` directive. */
const goVersionKey = `targets.${cliTarget}.options.go_language_version`;

/** The key that names the Go SDK's package. */
const goPackageNameKey = `targets.${goTarget}.package_name`;

/** The key that names a target's repository, which its module path is derived from. */
const toRepositoryKey = (target: string): string => `targets.${target}.production_repo`;

/** The key that sets a target's module path itself. */
const toOverrideKey = (target: string): string =>
  `targets.${target}.options.go_module_path_override`;

/** What to do about a missing module path, the key most users need first (R42). */
const toModulePathAdvice = (target: string): string =>
  `set ${toRepositoryKey(target)} to its repository, which is all most users need, or ${toOverrideKey(target)} for a path of your own`;

/**
 * Finds what stops the CLI from being a Go module that builds and installs (F30, M10 task 793; design §4.2): a
 * module path that is missing or that Go does not allow, the CLI's own or the Go SDK's, and a version of
 * the Go SDK or of Go that does not fit. Each is an Error of the target as a whole.
 */
export class CliGoModuleShapeFinder {
  /**
   * @param cliModuleIdentityService - resolves the CLI's and the Go SDK's module paths.
   */
  constructor(private readonly cliModuleIdentityService: CliModuleIdentityService) {}

  /**
   * Lists the Errors.
   *
   * @param model - the SDK model.
   * @returns one per missing or refused path, then the version of the Go SDK, then that of Go.
   */
  listShapes(model: ISdkModel): ICliShape[] {
    return [
      ...this.listGoModuleShapes(model),
      ...this.listModulePathShapes(model),
      ...this.listSdkVersionShapes(model),
      ...this.listGoVersionShapes(model),
    ];
  }

  /** The Errors of a CLI with no module path to import the Go SDK by, or none of its own. */
  private listGoModuleShapes(model: ISdkModel): ICliShape[] {
    return [
      ...this.toGoModuleShape(goTarget, this.findSdkModuleProblem(model)),
      ...this.listPackageNameShapes(model),
      ...this.toGoModuleShape(cliTarget, this.findOwnModuleProblem(model.cliTarget)),
    ];
  }

  /** The Error of a Go SDK with no package name, by which every command calls it. */
  private listPackageNameShapes({ goTarget: goTargetModel }: ISdkModel): ICliShape[] {
    return goTargetModel?.packageName !== undefined
      ? []
      : [
          {
            kind: CliShapeKind.goModuleUnresolved,
            configPath: goPackageNameKey,
            specPointer: null,
            description: `the Go SDK the CLI is built on has no package name; set ${goPackageNameKey} to the name Go code uses`,
            detail: toShapeDetail(cliTargetRows.goModuleUnresolved.reason, [goPackageNameKey]),
          },
        ];
  }

  /**
   * Words an unresolved module path.
   *
   * @param target - the target whose keys give the path.
   * @param problem - what is wrong and what to do, or `null` when a path resolves.
   */
  private toGoModuleShape(target: string, problem: string | null): ICliShape[] {
    const repositoryKey = toRepositoryKey(target);
    return problem === null
      ? []
      : [
          {
            kind: CliShapeKind.goModuleUnresolved,
            configPath: repositoryKey,
            specPointer: null,
            description: problem,
            detail: toShapeDetail(cliTargetRows.goModuleUnresolved.reason, [
              repositoryKey,
              toOverrideKey(target),
            ]),
          },
        ];
  }

  /**
   * Says why the Go SDK has no one module path. Its two keys disagreeing is the Go target's own
   * finding (`Go/ModulePathConflict`), so the CLI names its own code rather than repeat it.
   *
   * @param model - the SDK model.
   * @returns what is wrong and what to do, or `null` when a path resolves.
   */
  private findSdkModuleProblem(model: ISdkModel): string | null {
    try {
      return this.cliModuleIdentityService.resolveSdkModulePath(model) === null
        ? `the Go SDK the CLI is built on has no module path; ${toModulePathAdvice(goTarget)}`
        : null;
    } catch (error) {
      if (!(error instanceof TargetConfigurationException)) {
        throw error;
      }
      return `the Go SDK the CLI is built on has two module paths; set only one of targets.go.module_path and ${toOverrideKey(goTarget)}`;
    }
  }

  /** Says that the CLI has no module path of its own, or `null` when it has, or is no target. */
  private findOwnModuleProblem(cliTargetModel: ICliTargetModel | null): string | null {
    const isMissing =
      cliTargetModel !== null &&
      this.cliModuleIdentityService.resolveModulePath(cliTargetModel, initialSdkVersion) === null;
    return isMissing ? `the CLI has no module path; ${toModulePathAdvice(cliTarget)}` : null;
  }

  /** The Errors of a module path Go does not allow, the Go SDK's and the CLI's own. */
  private listModulePathShapes(model: ISdkModel): ICliShape[] {
    const { cliTarget: cliTargetModel } = model;
    const sdkPath =
      this.findSdkModuleProblem(model) === null
        ? this.cliModuleIdentityService.resolveSdkModulePath(model)
        : null;
    const ownPath = this.cliModuleIdentityService.resolveModulePath(
      cliTargetModel,
      initialSdkVersion,
    );
    const ownKey =
      cliTargetModel?.goModulePathOverride === undefined
        ? toRepositoryKey(cliTarget)
        : toOverrideKey(cliTarget);
    return [
      {
        owner: "the Go SDK's",
        path: sdkPath,
        key: this.cliModuleIdentityService.findSdkPathKey(model),
        example: 'github.com/acme/acme-go',
      },
      {
        owner: "the CLI's",
        path: ownPath,
        key: ownKey,
        example: 'github.com/acme/acme-cli',
      },
    ]
      .filter(({ path }) => path !== null && !isModulePathAllowed(path))
      .map(({ example, key, owner, path }) => ({
        kind: CliShapeKind.goModulePathNotAllowed,
        configPath: key,
        specPointer: null,
        description: `${key} makes ${owner} Go module path '${String(path)}', which Go does not allow; it must give a path such as ${example}, with no https:// before it`,
        detail: toShapeDetail(cliTargetRows.goModulePathNotAllowed.reason, [key]),
      }));
  }

  /** The Error of a Go SDK version its module path does not allow, once that path resolves. */
  private listSdkVersionShapes(model: ISdkModel): ICliShape[] {
    const problem =
      this.findSdkModuleProblem(model) === null
        ? this.cliModuleIdentityService.findSdkVersionProblem(model, new Map())
        : null;
    return problem === null
      ? []
      : [
          {
            kind: CliShapeKind.goSdkVersionMismatch,
            configPath: sdkVersionKey,
            specPointer: null,
            description: problem,
            detail: toShapeDetail(cliTargetRows.goSdkVersionMismatch.reason, [sdkVersionKey]),
          },
        ];
  }

  /** The Error of a `go_language_version` the CLI's modules, or its Go SDK, do not build with (R45). */
  private listGoVersionShapes(model: ISdkModel): ICliShape[] {
    const version = model.cliTarget?.goLanguageVersion;
    const sdkVersion = this.cliModuleIdentityService.resolveSdkGoVersion(model);
    if (
      version === undefined ||
      (isGoVersionSupported(version) && !isGoVersionBelow(version, sdkVersion))
    ) {
      return [];
    }
    const [builtOn, neededVersion] = isGoVersionBelow(minimumCliGoVersion, sdkVersion)
      ? ['the Go SDK the CLI is built on needs', sdkVersion]
      : ['the modules the CLI is built on need', minimumCliGoVersion];
    return [
      {
        kind: CliShapeKind.goVersionTooLow,
        configPath: goVersionKey,
        specPointer: null,
        description: `${goVersionKey} is ${version}, but ${builtOn} Go ${neededVersion} or later; remove the key, or set ${neededVersion} or later`,
        detail: toShapeDetail(cliTargetRows.goVersionTooLow.reason, [goVersionKey]),
      },
    ];
  }
}
