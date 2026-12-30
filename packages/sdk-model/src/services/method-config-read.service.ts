import {
  type IMethodCliConfig,
  type IMethodConfig,
  type KeyPathService,
  nodeTargetSynonyms,
  typescriptTarget,
} from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';

import { cliOutputFormatByName } from '../constants/cli-output-format.constant.js';
import { documentationKeys, variantOnlyKeys } from '../constants/variant-only-keys.constant.js';
import type { IKeyFinding } from '../interfaces/i-key-finding.js';
import type { IMethodCliModel } from '../interfaces/i-method-cli-model.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IResourceScope } from '../interfaces/i-resource-scope.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';

import type { TargetAttributeService } from './target-attribute.service.js';

/** The `skip_test_reason` map keys of the TypeScript SDK: `typescript`, then its synonyms (`node`). */
const typescriptLanguages: readonly string[] = [
  typescriptTarget,
  ...Object.keys(nodeTargetSynonyms).filter(
    (synonym) => nodeTargetSynonyms[synonym] === typescriptTarget,
  ),
];

/** The `skip_test_reason` map key of the Python SDK, its target name (F22). */
const pythonLanguage = 'python';

/** The `skip_test_reason` map key of the Go SDK, its target name (F23). */
const goLanguage = 'go';

/** The `skip_test_reason` map key of the CLI, its target name (F30). */
const cliLanguage = 'cli';

/**
 * Reads what a configured method's own config says (F6): its declaration, its attributes, and the
 * keys its variant cannot apply, which both the `http` and the `alias` mapping read the same way.
 */
export class MethodConfigReadService {
  /**
   * @param keyPathService - locates a config key, for its findings' position.
   * @param targetAttributeService - reads each method's excluded targets and deprecation.
   */
  constructor(
    private readonly keyPathService: KeyPathService,
    private readonly targetAttributeService: TargetAttributeService,
  ) {}

  /**
   * Reads a method's declaration, the shorthand read as an `http` object with that endpoint.
   *
   * @param scope - the resource that declares the method.
   * @param methodName - the method's name.
   * @returns the declaration, empty when the resource declares no method of that name.
   */
  readDeclaration(scope: IResourceScope, methodName: string): IMethodConfig {
    const methods = scope.config?.methods ?? {};
    const entry = Object.hasOwn(methods, methodName) ? methods[methodName] : undefined;
    return typeof entry === 'string' ? { endpoint: entry } : (entry ?? {});
  }

  /**
   * Reads the attributes a method's own config gives it.
   *
   * @param scope - the resource, whose excluded targets the method's include.
   * @param declaration - the method's declaration.
   * @param location - where the method is configured.
   * @param context - the build context.
   * @returns the method's excluded targets, deprecation, whether it is documented, why its
   *   tests are skipped, its `docs.response_property` and its `cli` block.
   */
  readAttributes(
    scope: IResourceScope,
    declaration: IMethodConfig,
    location: IDiagnosticLocation,
    context: ISdkModelBuildContext,
  ): Pick<
    IMethodModel,
    | 'excludedTargets'
    | 'deprecation'
    | 'isDocumented'
    | 'skipTestReason'
    | 'pythonSkipTestReason'
    | 'goSkipTestReason'
    | 'cliSkipTestReason'
    | 'docsResponseProperty'
    | 'cli'
  > {
    return {
      excludedTargets: this.targetAttributeService.resolveExcludedTargets(
        declaration,
        scope.excludedTargets,
        () => {
          this.targetAttributeService.reportSkipAndOnly(location, context.collector);
        },
      ),
      deprecation: this.targetAttributeService.resolveDeprecation(declaration.deprecated),
      isDocumented: declaration.document !== false,
      skipTestReason: this.resolveSkipTestReason(declaration.skip_test_reason, typescriptLanguages),
      pythonSkipTestReason: this.resolveSkipTestReason(declaration.skip_test_reason, [
        pythonLanguage,
      ]),
      goSkipTestReason: this.resolveSkipTestReason(declaration.skip_test_reason, [goLanguage]),
      cliSkipTestReason: this.resolveSkipTestReason(declaration.skip_test_reason, [cliLanguage]),
      docsResponseProperty: this.resolveDocsResponseProperty(declaration.docs?.response_property),
      cli: this.resolveCli(declaration.cli ?? {}),
    };
  }

  /**
   * Reads a method's `cli` block (F30, M8 task 707): `enabled` defaults to `true` ([SCH], cli.md);
   * `filter` and `format` stay absent unless set.
   *
   * @param cli - the block, `{}` when absent.
   */
  private resolveCli(cli: IMethodCliConfig): IMethodCliModel {
    return {
      isEnabled: cli.enabled ?? true,
      ...(cli.filter === undefined ? {} : { filter: cli.filter }),
      ...(cli.format === undefined ? {} : { format: cliOutputFormatByName[cli.format] }),
    };
  }

  /**
   * Reads a method's `docs.response_property` (F34): a name, `false` for the whole response, and
   * `true`, which the config reference does not define, as unset.
   *
   * @param responseProperty - the written value, or absent.
   */
  private resolveDocsResponseProperty(
    responseProperty: string | boolean | undefined,
  ): string | false | null {
    return responseProperty === undefined || responseProperty === true ? null : responseProperty;
  }

  /**
   * Reads a method's `skip_test_reason` for one SDK (F35).
   *
   * @param skipTestReason - the string form, a map of reasons by language, or absent.
   * @param languages - the map keys that name the SDK, in the order they are tried: `typescript`
   *   then its `node` synonym, `python`, `go`, or `cli`.
   * @returns the string; else the map's entry of the first key it has; else `null`. The order
   *   between the TypeScript spellings is UNCONFIRMED, and a `default` key is not read, because no
   *   source documents one for this key.
   */
  private resolveSkipTestReason(
    skipTestReason: IMethodConfig['skip_test_reason'],
    languages: readonly string[],
  ): string | null {
    if (skipTestReason === undefined || typeof skipTestReason === 'string') {
      return skipTestReason ?? null;
    }
    const language = languages.find((name) => Object.hasOwn(skipTestReason, name));
    return language === undefined ? null : (skipTestReason[language] ?? null);
  }

  /**
   * Reports the keys of another method variant that a method sets, each once (F6, F14, F17; OD-17):
   * a key only another variant applies can never apply (`Config/KeyNotApplicable`, D49), and on an
   * `http` or `alias` method `description` and `summary` are not honoured yet
   * (`Config/NotYetHonoured`, MB-13). Every variant calls it, so no key is reported twice.
   *
   * @param methodTokens - the method's key tokens.
   * @param declaration - the method's declaration.
   * @param methodType - the method's own type: `http`, `alias`, `websocket` or `webhook_unwrap`.
   * @param context - the build context.
   */
  reportForeignVariantKeys(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    methodType: string,
    context: ISdkModelBuildContext,
  ): void {
    const foreignVariants = Object.entries(variantOnlyKeys).filter(
      ([variant]) => variant !== methodType,
    );
    for (const [variant, keys] of foreignVariants) {
      for (const key of keys) {
        this.reportIgnoredKey(
          [...methodTokens, key],
          declaration[key] === undefined
            ? null
            : { code: 'Config/KeyNotApplicable', problem: `only a ${variant} method applies it` },
          context,
        );
      }
    }
    const isDocumented = Object.hasOwn(variantOnlyKeys, methodType);
    for (const key of isDocumented ? [] : documentationKeys) {
      this.reportIgnoredKey(
        [...methodTokens, key],
        declaration[key] === undefined
          ? null
          : {
              code: 'Config/NotYetHonoured',
              problem: `it documents a websocket or webhook_unwrap method, and is not honoured on an ${methodType} method yet`,
            },
        context,
      );
    }
  }

  /**
   * Reports a key a method's variant cannot apply, which is ignored rather than dropped silently.
   *
   * @param keyTokens - the key's tokens.
   * @param finding - `Config/KeyNotApplicable` for a key that can never apply (D49) or
   *   `Config/NotYetHonoured` for one not honoured yet, with why it does not apply as a clause and
   *   any owner in its `detail`; `null` when the method does not set the key, so nothing is
   *   reported.
   * @param context - the build context.
   */
  reportIgnoredKey(
    keyTokens: readonly string[],
    finding: IKeyFinding | null,
    context: ISdkModelBuildContext,
  ): void {
    if (finding === null) {
      return;
    }
    const location = this.keyPathService.locateConfigKey(context.configDocument, keyTokens);
    context.collector.add({
      code: finding.code,
      severity: DiagnosticSeverity.error,
      message: `${location.config?.keyPath ?? keyTokens.join('.')} is ignored: ${finding.problem}.`,
      location,
      target: null,
      fix: `Remove ${keyTokens.at(-1) ?? 'the key'}.`,
      ...(finding.detail === undefined ? {} : { detail: finding.detail }),
    });
  }
}
