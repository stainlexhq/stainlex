import type { IGoTargetModel, IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import type { ModulePathService } from '@stainlex/target-go/naming';
import {
  type ITargetInspection,
  type IUnwritableShape,
  TargetConfigurationException,
  toRowShape,
} from '@stainlex/writer-kit';

import { toMethodConfigPath, toTypedCommand } from '../constants/cli-command-name.constant.js';
import { listNameCollisions } from '../constants/cli-name-collision.constant.js';
import { cliShapeDiagnostics } from '../constants/cli-shape-diagnostics.constant.js';
import { cliShapeOwner, cliTarget } from '../constants/cli-target.constant.js';
import { cliMethodRows, cliTargetRows } from '../constants/cli-unsupported-rows.constant.js';
import {
  findUnsupportedKind,
  isCommandWanted,
  isExcludedFromCli,
} from '../constants/cli-written-scope.constant.js';
import { CliShapeKind } from '../enums/cli-shape-kind.enum.js';
import type { ICliLeftOutMethod } from '../interfaces/i-cli-left-out-method.js';
import type { ICliShape } from '../interfaces/i-cli-shape.js';

/** The config keys that give the Go SDK its module path, the one most users set first. */
const goModuleKeys =
  'targets.go.production_repo, or targets.go.options.go_module_path_override for a path of your own';

/**
 * Finds what the CLI cannot write, and what the user must know of what it writes, before anything is
 * written (F30, M10 task 793; design §3.9 and §4.2).
 *
 * @remarks
 * - A method no command can call is left out with a Warning, as Stainless does, and stays in the Go
 *   SDK. A method the config leaves out of the CLI or of the Go SDK has no finding: its Go SDK's says
 *   why (seam S5).
 * - Two commands of one name, and a Go SDK with no module path, are Errors that stop the target. Each
 *   Error comes with a shape of the target as a whole, which belongs to no method, so
 *   `--skip-unsupported` never drops one of two colliding commands on a guess.
 * - A derived repository or binary name is a Note on every run (D209): the module path a published
 *   CLI is installed by is permanent.
 */
export class CliShapeFinder {
  /**
   * @param modulePathService - resolves the Go SDK's module path, as the Go writer does.
   */
  constructor(private readonly modulePathService: ModulePathService) {}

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
      .filter(({ excludedTargets }) => !isExcludedFromCli(excludedTargets))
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

  /** The Error of a Go SDK the CLI has no module path to import by. */
  private listGoModuleShapes({ goTarget }: ISdkModel): ICliShape[] {
    const conflict = this.findModulePathProblem(goTarget);
    return conflict === null
      ? []
      : [
          {
            kind: CliShapeKind.goModuleUnresolved,
            configPath: 'targets.go.production_repo',
            specPointer: null,
            description: conflict,
            detail: this.toDetail(cliTargetRows.goModuleUnresolved.reason, [
              'targets.go.production_repo',
              'targets.go.options.go_module_path_override',
            ]),
          },
        ];
  }

  /**
   * Says why the Go SDK has no one module path. Its two keys disagreeing is the Go target's own
   * finding (`Go/ModulePathConflict`), so the CLI names its own code rather than repeat it.
   *
   * @param goTarget - the Go target, or `null` when `targets.go` is absent or skipped.
   * @returns the user's sentence, or `null` when a path resolves.
   */
  private findModulePathProblem(goTarget: IGoTargetModel | null): string | null {
    try {
      return this.modulePathService.resolveModulePath(goTarget) === null
        ? `the Go SDK the CLI is built on has no module path; set ${goModuleKeys}`
        : null;
    } catch (error) {
      if (!(error instanceof TargetConfigurationException)) {
        throw error;
      }
      return `the Go SDK the CLI is built on has two module paths; ${error.message.replace(/\.$/u, '')}`;
    }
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
    if (kind !== CliShapeKind.commandNameCollision && kind !== CliShapeKind.goModuleUnresolved) {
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
