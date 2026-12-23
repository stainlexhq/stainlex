import { resolveRepositorySlug } from '@stainlex/config';
import type { IGoTargetModel } from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  TargetConfigurationException,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import {
  goClientRefusalRows,
  toConfigShape,
} from '../constants/go-client-refusal-rows.constant.js';
import {
  defaultGoLanguageVersion,
  derivedModuleHost,
  goTarget,
} from '../constants/go-target.constant.js';
import type { IGoModuleIdentity } from '../interfaces/i-go-module-identity.js';

/**
 * Resolves the Go module an SDK is written as: the one rule the writer, the shape finder and the
 * conformance driver share, so the driver's `require` and `replace` always name the SDK's own module.
 *
 * @remarks
 * The module path is, in order (F23, "Module path"):
 * 1. `targets.go.module_path`, which the Go docs show and the config reference does not define
 *    (UNCONFIRMED), else
 * 2. `targets.go.options.go_module_path_override`, else
 * 3. `github.com/<org>/<repo>` from `targets.go.production_repo`: the form all four observed SDKs
 *    have, with no `/vN` suffix (go-output-observed-v1, "Module and dependencies").
 *
 * The Stainless config reference says the override still appends the major-version suffix
 * (config-reference-targets.md, `go_module_path_override`), and the Go docs say `/vN` is appended from
 * major version 2. No observed SDK is at v2.x, so both are UNCONFIRMED and no suffix is added, to the
 * override or to a derived path.
 *
 * Both keys set to different values is `Go/ModulePathConflict`. The `go` directive is
 * `targets.go.options.go_language_version`, else `1.22`, on both surfaces (F23: the stainlex choice
 * for a new SDK; the Stainless default is UNCONFIRMED, and O and L declare 1.22).
 */
export class ModulePathService {
  /**
   * The module path's shape, for `GoUnwritableShapeFinder` (moved here in task 1312): none
   * resolves, because none of `module_path`, `go_module_path_override` and `production_repo` gives
   * one. The two keys disagreeing is not a shape but `Go/ModulePathConflict`, which
   * `resolveModulePath` throws (F23 acceptance 5).
   *
   * @param goTargetModel - the Go target, or `null` when `targets.go` is absent.
   * @returns the shape, or `null` when a module path resolves.
   * @throws TargetConfigurationException (`Go/ModulePathConflict`) when the two keys disagree.
   */
  findModulePathShape(goTargetModel: IGoTargetModel | null): IUnwritableShape | null {
    return this.resolveModulePath(goTargetModel) === null
      ? toConfigShape(goClientRefusalRows.modulePath, 'targets.go.options.go_module_path_override')
      : null;
  }

  /**
   * Resolves the module path.
   *
   * @param goTargetModel - the Go target, or `null` when `targets.go` is absent.
   * @returns the module path, or `null` when no key sets one and the production repository gives none.
   * @throws TargetConfigurationException (`Go/ModulePathConflict`) when `module_path` and
   *   `go_module_path_override` differ.
   */
  resolveModulePath(goTargetModel: IGoTargetModel | null): string | null {
    const modulePath = goTargetModel?.modulePath;
    const modulePathOverride = goTargetModel?.goModulePathOverride;
    if (
      modulePath !== undefined &&
      modulePathOverride !== undefined &&
      modulePath !== modulePathOverride
    ) {
      throw new TargetConfigurationException(
        goTarget,
        'Go/ModulePathConflict',
        'targets.go.module_path',
        `targets.go.module_path ('${modulePath}') and targets.go.options.go_module_path_override ('${modulePathOverride}') are both set and differ. Set one of them, or give both the same value.`,
      );
    }
    return modulePath ?? modulePathOverride ?? this.deriveFromProductionRepo(goTargetModel);
  }

  /**
   * Resolves the package name, module path and `go` directive an SDK is written with.
   *
   * @param goTargetModel - the Go target, or `null` when `targets.go` is absent.
   * @returns the module's identity.
   * @throws TargetConfigurationException (`Go/ModulePathConflict`) when `module_path` and
   *   `go_module_path_override` differ.
   * @throws UnwritableSdkModelException when `targets.go` is absent, or its package name or module
   *   path is missing, which `GoUnwritableShapeFinder` reports first as `Unsupported/NotYetWritten`.
   */
  requireModuleIdentity(goTargetModel: IGoTargetModel | null): IGoModuleIdentity {
    const modulePath = this.resolveModulePath(goTargetModel);
    if (goTargetModel?.packageName === undefined || modulePath === null) {
      throw new UnwritableSdkModelException(
        goTarget,
        'the Go module',
        'targets.go.package_name must be set, and one of targets.go.module_path, targets.go.options.go_module_path_override or targets.go.production_repo',
      );
    }
    return {
      packageName: goTargetModel.packageName,
      modulePath,
      goVersion: goTargetModel.goLanguageVersion ?? defaultGoLanguageVersion,
    };
  }

  /**
   * `github.com/<org>/<repo>` from `production_repo`, or `null` when it names no repository
   * (`resolveRepositorySlug`, the rule every reader shares, R44).
   */
  private deriveFromProductionRepo(goTargetModel: IGoTargetModel | null): string | null {
    const repository = resolveRepositorySlug(goTargetModel?.productionRepo);
    return repository === null ? null : `${derivedModuleHost}/${repository}`;
  }
}
