import type { ICliTargetModel, IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import {
  goTarget,
  initialSdkVersion,
  type ITargetInspection,
  type IUnwritableShape,
  TargetConfigurationException,
  toRowShape,
} from '@stainlex/writer-kit';

import { toMethodConfigPath, toTypedCommand } from '../constants/cli-command-name.constant.js';
import { isGoVersionSupported, minimumCliGoVersion } from '../constants/cli-go-version.constant.js';
import { findHomebrewTapProblem, homebrewTapKey } from '../constants/cli-homebrew-tap.constant.js';
import { listNameCollisions } from '../constants/cli-name-collision.constant.js';
import { cliShapeDiagnostics } from '../constants/cli-shape-diagnostics.constant.js';
import { cliShapeOwner, cliTarget, sdkVersionKey } from '../constants/cli-target.constant.js';
import { cliMethodRows, cliTargetRows } from '../constants/cli-unsupported-rows.constant.js';
import {
  findUnsupportedKind,
  isCommandWanted,
  isExcludedFromCli,
} from '../constants/cli-written-scope.constant.js';
import { CliShapeKind } from '../enums/cli-shape-kind.enum.js';
import type { ICliLeftOutMethod } from '../interfaces/i-cli-left-out-method.js';
import type { ICliShape } from '../interfaces/i-cli-shape.js';
import type { CliModuleIdentityService } from './cli-module-identity.service.js';

/** The kinds that stop the target, each with a row of the target as a whole. */
type TargetShapeKind =
  | CliShapeKind.binaryNameNotAllowed
  | CliShapeKind.commandNameCollision
  | CliShapeKind.goModuleUnresolved
  | CliShapeKind.goSdkVersionMismatch
  | CliShapeKind.goVersionTooLow;

/** Whether a kind stops the target. */
const isTargetKind = (kind: CliShapeKind): kind is TargetShapeKind => kind in cliTargetRows;

/** The key that sets the binary's name. */
const binaryNameKey = `targets.${cliTarget}.binary_name`;

/**
 * What a binary name may hold: it is a folder of `cmd/`, which Go reads as part of an import path,
 * and `./...` skips one that starts with `_` or `.`.
 */
const binaryNamePattern = /^[A-Za-z0-9](?:[\w.-]*[A-Za-z0-9])?$/u;

/** The key that sets the CLI's `go` directive. */
const goVersionKey = `targets.${cliTarget}.options.go_language_version`;

/** The key that names a target's repository, which its module path is derived from. */
const toRepositoryKey = (target: string): string => `targets.${target}.production_repo`;

/** The key that sets a target's module path itself. */
const toOverrideKey = (target: string): string =>
  `targets.${target}.options.go_module_path_override`;

/** What to do about a missing module path, the key most users need first (R42). */
const toModulePathAdvice = (target: string): string =>
  `set ${toRepositoryKey(target)} to its repository, which is all most users need, or ${toOverrideKey(target)} for a path of your own`;

/**
 * Finds what the CLI cannot write, and what the user must know of what it writes, before anything
 * is written (F30, M10 task 793; design §3.9 and §4.2).
 *
 * @remarks
 * - A method no command can call is left out with a Warning, as Stainless does, and stays in the Go
 *   SDK. A method the config leaves out of the CLI or of the Go SDK has no finding: its Go SDK's
 *   says why (seam S5).
 * - Two commands of one name, and a Go SDK or a CLI with no module path, and a Go
 *   version the CLI's modules do not build with, are Errors that stop the target. Each
 *   Error comes with a shape of the target as a whole, which belongs to no method, so
 *   `--skip-unsupported` never drops one of two colliding commands on a guess.
 * - A derived repository or binary name is a Note on every run (D209): the module path a published
 *   CLI is installed by is permanent.
 */
export class CliShapeFinder {
  /**
   * @param cliModuleIdentityService - resolves the CLI's and the Go SDK's module paths.
   */
  constructor(private readonly cliModuleIdentityService: CliModuleIdentityService) {}

  /**
   * Inspects the SDK model for the writer: each finding under its code, and one shape per Error.
   *
   * @param model - the SDK model, with the Go SDK's skips.
   * @returns the findings in model order, and the shapes that stop the target.
   */
  inspect(model: ISdkModel): ITargetInspection {
    const shapes = this.listShapes(model);
    return {
      shapes: shapes.flatMap((shape) => this.toBlockingShape(shape)),
      warnings: shapes.map(({ kind, configPath, specPointer, description, detail }) => ({
        ...cliShapeDiagnostics[kind],
        specPointer,
        configKeyPath: configPath,
        description,
        detail,
      })),
    };
  }

  /**
   * Lists everything the finder has to say.
   *
   * @param model - the SDK model, with the Go SDK's skips.
   * @returns the methods left out, in model order, then the collisions, the Go module, and the
   *   derived names.
   */
  listShapes(model: ISdkModel): ICliShape[] {
    return [
      ...model.client.methods.flatMap((method) => this.listMethodShapes(method, [])),
      ...this.listResourceShapes(model.resources, []),
      ...this.listCollisionShapes(model),
      ...this.listGoModuleShapes(model),
      ...this.listBinaryNameShapes(model),
      ...this.listSdkVersionShapes(model),
      ...this.listGoVersionShapes(model),
      ...this.listHomebrewTapShapes(model),
      ...this.listDerivedNameShapes(model),
    ];
  }

  /** The methods left out of each resource and its sub-resources, depth first. */
  private listResourceShapes(
    resources: readonly IResourceModel[],
    parentPath: readonly string[],
  ): ICliShape[] {
    return resources
      .filter(({ excludedTargets }) => !isExcludedFromCli(excludedTargets))
      .flatMap((resource) => {
        const resourcePath = [...parentPath, resource.name];
        return [
          ...resource.methods.flatMap((method) => this.listMethodShapes(method, resourcePath)),
          ...this.listOtherMethodShapes(resource, resourcePath),
          ...this.listResourceShapes(resource.subresources, resourcePath),
        ];
      });
  }

  /** An HTTP method's finding, when the config asks for its command and none can call it. */
  private listMethodShapes(method: IMethodModel, resourcePath: readonly string[]): ICliShape[] {
    const kind = isCommandWanted(method) ? findUnsupportedKind(method) : null;
    if (kind === null) {
      return [];
    }
    return [
      this.toLeftOutShape({
        kind,
        command: toTypedCommand(resourcePath, method.name),
        mediaType: kind === CliShapeKind.unsupportedContentType ? method.requestMediaType : null,
        configPath: toMethodConfigPath(resourcePath, method),
        specPointer: method.configKeyPath === null ? method.specPointer : null,
      }),
    ];
  }

  /** The findings of a resource's webhook-unwrap and WebSocket methods, which are not requests. */
  private listOtherMethodShapes(
    { webhookUnwrapMethods, webSocketMethod }: IResourceModel,
    resourcePath: readonly string[],
  ): ICliShape[] {
    return [...webhookUnwrapMethods, ...(webSocketMethod === null ? [] : [webSocketMethod])]
      .filter(isCommandWanted)
      .map(({ name, configKeyPath }) =>
        this.toLeftOutShape({
          kind: CliShapeKind.unsupportedMethodType,
          command: toTypedCommand(resourcePath, name),
          mediaType: null,
          configPath: configKeyPath,
          specPointer: null,
        }),
      );
  }

  /** Words one method left out, from its registry row. */
  private toLeftOutShape({
    kind,
    command,
    mediaType,
    configPath,
    specPointer,
  }: ICliLeftOutMethod): ICliShape {
    const { userPhrase, reason } = cliMethodRows[kind];
    const why = mediaType === null ? userPhrase : `${userPhrase} (\`${mediaType}\`)`;
    return {
      kind,
      configPath,
      specPointer,
      description: `the command \`${command}\` is left out, because ${why}; set \`skip: [${cliTarget}]\` on the method to leave it out on purpose`,
      detail: this.toDetail(reason, [configPath]),
    };
  }

  /** One Error per command or group whose name is taken. */
  private listCollisionShapes(model: ISdkModel): ICliShape[] {
    return listNameCollisions(model).map(({ commandName, firstConfigPath, secondConfigPath }) => ({
      kind: CliShapeKind.commandNameCollision,
      configPath: secondConfigPath,
      specPointer: null,
      description: `${firstConfigPath} and ${secondConfigPath} both give the command \`${commandName}\`; rename one of them, or set \`cli.enabled: false\` on the methods of one`,
      detail: this.toDetail(cliTargetRows.commandNameCollision.reason, [
        firstConfigPath,
        secondConfigPath,
      ]),
    }));
  }

  /** The Errors of a CLI with no module path to import the Go SDK by, or none of its own. */
  private listGoModuleShapes(model: ISdkModel): ICliShape[] {
    return [
      ...this.toGoModuleShape(goTarget, this.findSdkModuleProblem(model)),
      ...this.toGoModuleShape(cliTarget, this.findOwnModuleProblem(model.cliTarget)),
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
            detail: this.toDetail(cliTargetRows.goModuleUnresolved.reason, [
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

  /** The Error of a binary name that cannot name its folder. */
  private listBinaryNameShapes({ cliTarget: cliTargetModel }: ISdkModel): ICliShape[] {
    if (cliTargetModel === null || binaryNamePattern.test(cliTargetModel.binaryName)) {
      return [];
    }
    return [
      {
        kind: CliShapeKind.binaryNameNotAllowed,
        configPath: binaryNameKey,
        specPointer: null,
        description: `the binary name '${cliTargetModel.binaryName}' cannot name a Go command; set ${binaryNameKey} to letters, digits, '.', '_' and '-', starting and ending with a letter or digit`,
        detail: this.toDetail(cliTargetRows.binaryNameNotAllowed.reason, [binaryNameKey]),
      },
    ];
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
            detail: this.toDetail(cliTargetRows.goSdkVersionMismatch.reason, [sdkVersionKey]),
          },
        ];
  }

  /** The Error of a `go_language_version` the CLI's modules do not build with (R45). */
  private listGoVersionShapes({ cliTarget: cliTargetModel }: ISdkModel): ICliShape[] {
    const version = cliTargetModel?.goLanguageVersion;
    if (version === undefined || isGoVersionSupported(version)) {
      return [];
    }
    return [
      {
        kind: CliShapeKind.goVersionTooLow,
        configPath: goVersionKey,
        specPointer: null,
        description: `${goVersionKey} is ${version}, but the modules the CLI is built on need Go ${minimumCliGoVersion} or later; remove the key, or set ${minimumCliGoVersion} or later`,
        detail: this.toDetail(cliTargetRows.goVersionTooLow.reason, [goVersionKey]),
      },
    ];
  }

  /** The Error of a Homebrew cask with no repository to push it to. */
  private listHomebrewTapShapes({ cliTarget: cliTargetModel }: ISdkModel): ICliShape[] {
    const problem = findHomebrewTapProblem(cliTargetModel);
    if (problem === null) {
      return [];
    }
    return [
      {
        kind: CliShapeKind.homebrewTapInvalid,
        configPath: homebrewTapKey,
        specPointer: null,
        description: `${homebrewTapKey} ${problem}, so the release has no tap to push the cask to; set it to owner/homebrew-name, or remove publish.homebrew`,
        detail: this.toDetail(cliTargetRows.homebrewTapInvalid.reason, [homebrewTapKey]),
      },
    ];
  }

  /** The Note of a repository or binary name the config does not set. */
  private listDerivedNameShapes({ cliTarget: cliTargetModel }: ISdkModel): ICliShape[] {
    if (cliTargetModel === null) {
      return [];
    }
    const { binaryName, isBinaryNameDerived, isProductionRepoDerived, productionRepo } =
      cliTargetModel;
    const derived = [
      ...(isProductionRepoDerived
        ? [{ name: `repo ${String(productionRepo)}`, key: 'targets.cli.production_repo' }]
        : []),
      ...(isBinaryNameDerived
        ? [{ name: `binary ${binaryName}`, key: 'targets.cli.binary_name' }]
        : []),
    ];
    if (derived.length === 0) {
      return [];
    }
    const [verb, pronoun] = derived.length === 1 ? ['was', 'it'] : ['were', 'them'];
    const names = derived.map(({ name }) => name).join(' and ');
    const keys = derived.map(({ key }) => key);
    return [
      {
        kind: CliShapeKind.derivedName,
        configPath: `targets.${cliTarget}`,
        specPointer: null,
        description: `${names} ${verb} derived; set ${keys.join(' and ')} to pin ${pronoun}`,
        detail: this.toDetail(
          'a published module path and binary name are permanent, so a derived one is named on every run (D209)',
          keys,
        ),
      },
    ];
  }

  /** The shape an Error stops the target with: of the target as a whole, so it is never skipped. */
  private toBlockingShape({ kind, description }: ICliShape): IUnwritableShape[] {
    if (!isTargetKind(kind)) {
      return [];
    }
    return [
      toRowShape(cliTargetRows[kind], { description, specPointer: null, configKeyPath: null }),
    ];
  }

  /** A finding's maintainer text (M18 H-9). */
  private toDetail(reason: string, configPaths: readonly string[]): string {
    return `Owner: ${cliShapeOwner}. Reason: ${reason}. Config path: ${configPaths.join(', ')}.`;
  }
}
