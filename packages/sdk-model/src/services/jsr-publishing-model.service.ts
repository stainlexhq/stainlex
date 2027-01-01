import type { IJsrPublishConfig, ITypeScriptTargetConfig } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { jsrRegistry } from '../constants/package-registries.constant.js';
import { RegistryAuthMethod } from '../enums/registry-auth-method.enum.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IRegistryPublishingModel } from '../interfaces/i-registry-publishing-model.js';

/** The config key of the JSR publish setting, where its finding is located. */
const jsrPublishKey = 'targets.typescript.publish.jsr';

/** The same setting as a deprecated `targets.node` config spells it, which validation renamed. */
const nodeJsrPublishKey = 'targets.node.publish.jsr';

/**
 * A name JSR takes: a scope of 2 to 20 and a package of 2 to 58 small letters, digits and hyphens, neither
 * with a hyphen first (https://jsr.io/docs/scopes and https://jsr.io/docs/packages, read 2027-01-01).
 */
const jsrPackageNamePattern = /^@[a-z0-9][a-z0-9-]{1,19}\/[a-z0-9][a-z0-9-]{1,57}$/u;

/**
 * Reads how the TypeScript package is published to JSR, from `targets.typescript.publish.jsr` (F39).
 *
 * @remarks
 * Trusted (OIDC) publishing is the default and `use_access_token: true` chooses the `JSR_TOKEN` secret
 * (`targets/typescript.md`, the config reference, retrieved 2026-10-28). Stainlex's own, UNCONFIRMED: without
 * a `package_name`, as with `jsr: true`, the package has its npm name.
 */
export class JsrPublishingModelService {
  /**
   * Reads the setting: `true` or the object form publishes; `false` or absent publishes nowhere.
   *
   * @param context - the config, its document, which locates the finding, and the collector.
   * @returns the JSR entry, or none.
   * @remarks
   * A name JSR refuses, such as an npm name without a scope, raises `Publish/JsrPackageNameInvalid` (Error)
   * and gives no entry, so no workflow is written that could only fail.
   */
  readPublishing(
    context: Pick<IModelDeclarationContext, 'config' | 'configDocument' | 'collector'>,
  ): IRegistryPublishingModel[] {
    const { codeflow, targets } = context.config;
    const settings = this.readSettings(targets?.typescript);
    if (settings === null) {
      return [];
    }
    const { package_name: packageName = '' } = settings;
    if (!jsrPackageNamePattern.test(packageName)) {
      this.reportName(packageName, context);
      return [];
    }
    return [this.toPublishing(packageName, settings, codeflow?.release_environment)];
  }

  /** Reads the setting in its object form, with the npm name where it names no package; `null` when it is off. */
  private readSettings(target: ITypeScriptTargetConfig | undefined): IJsrPublishConfig | null {
    const setting = target?.publish?.jsr ?? false;
    return setting === false
      ? null
      : { package_name: target?.package_name, ...(setting === true ? {} : setting) };
  }

  /** Maps the setting to its registry entry: OIDC unless it asks for a token. */
  private toPublishing(
    packageName: string,
    { release_environment: environment, use_access_token: isToken }: IJsrPublishConfig,
    codeflowEnvironment: string | undefined,
  ): IRegistryPublishingModel {
    return {
      registry: jsrRegistry,
      packageName,
      authMethod: isToken === true ? RegistryAuthMethod.token : RegistryAuthMethod.oidc,
      releaseEnvironment: environment ?? codeflowEnvironment ?? null,
    };
  }

  /** Raises `Publish/JsrPackageNameInvalid` at the setting. */
  private reportName(
    packageName: string,
    { configDocument, collector }: Pick<IModelDeclarationContext, 'configDocument' | 'collector'>,
  ): void {
    const { positions } = configDocument;
    collector.add({
      code: 'Publish/JsrPackageNameInvalid',
      severity: DiagnosticSeverity.error,
      message: `JSR takes no package named "${packageName}", so the SDK is not published there. A name on JSR is @scope/name, in small letters, digits and hyphens.`,
      location: {
        spec: null,
        config: positions.positionOf(jsrPublishKey) ?? positions.positionOf(nodeJsrPublishKey),
        surface: null,
      },
      target: 'typescript',
      fix: `Set ${jsrPublishKey}.package_name to the package you made on jsr.io, such as @acme/sdk.`,
    });
  }
}
