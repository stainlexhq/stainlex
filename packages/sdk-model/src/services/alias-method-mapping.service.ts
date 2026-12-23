import type { IMethodConfig } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';

import { aliasMethodType, httpMethodType } from '../constants/method-type.constant.js';
import type { IMethodDeclaration } from '../interfaces/i-method-declaration.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IResourceScope } from '../interfaces/i-resource-scope.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';

import type { MethodConfigReadService } from './method-config-read.service.js';

/**
 * Maps one resource's `alias` methods onto the methods they name (F6).
 *
 * @remarks
 * An alias (`to`) is resolved after every other method, because it may come before its target in
 * source order. It takes its target's endpoint, parameters, unwrapped response and type names
 * unchanged and claims no type name of its own. Its own `endpoint` can never apply
 * (`Config/KeyNotApplicable`, Error, D49); its `positional_params`, `unwrap_response`,
 * `body_param_name` and `default_request_options` are `Config/NotYetHonoured` (Error), as are its
 * `description` and `summary`;
 * a websocket key is `Config/KeyNotApplicable` (MB-13). A `to` that names no method of the same
 * resource, or a method that is not `http`, is `Method/AliasTargetInvalid` (Error). An alias of an
 * `http` method whose endpoint did not bind is left out without a second finding.
 */
export class AliasMethodMappingService {
  /**
   * @param methodConfigReadService - reads a method's declaration and attributes and reports the
   *   keys it ignores.
   */
  constructor(private readonly methodConfigReadService: MethodConfigReadService) {}

  /**
   * Maps one alias method onto the method it names, or reports a target it cannot name.
   *
   * @param scope - the resource that declares the alias.
   * @param method - the method's declaration.
   * @param boundMethods - the resource's bound non-alias methods by name.
   * @param context - the build context.
   * @returns the alias, or `null` for a method that is not an alias or whose target is not bound.
   */
  mapAliasMethod(
    scope: IResourceScope,
    method: IMethodDeclaration,
    boundMethods: ReadonlyMap<string, IMethodModel>,
    context: ISdkModelBuildContext,
  ): IMethodModel | null {
    const { declaration, location } = method;
    if (declaration.type !== aliasMethodType) {
      return null;
    }
    const methodTokens = [...scope.keyTokens, 'methods', method.name];
    this.reportIgnoredAliasKeys(methodTokens, declaration, context);
    this.methodConfigReadService.reportForeignVariantKeys(
      methodTokens,
      declaration,
      aliasMethodType,
      context,
    );
    const target = declaration.to ?? null;
    const targetMethod = target === null ? undefined : boundMethods.get(target);
    if (targetMethod !== undefined) {
      return {
        ...targetMethod,
        name: method.name,
        aliasOf: targetMethod.name,
        ...this.methodConfigReadService.readAttributes(scope, declaration, location, context),
      };
    }
    if (!this.isHttpMethod(scope, target)) {
      this.reportInvalidAliasTarget(scope, target, location, context);
    }
    return null;
  }

  /**
   * Reports the keys an alias does not apply. Its `endpoint` can never apply, because an alias
   * binds through `to` (`Config/KeyNotApplicable`, D49, ruling T36-b). Its `positional_params`,
   * `unwrap_response`, `body_param_name`, `default_request_options` (M2a task 28) and `streaming`
   * (F14, M2b task 71) are not honoured on an alias yet
   * (`Config/NotYetHonoured`): the alias calls its target with the target's own, and whether
   * Stainless lets an alias override them is UNCONFIRMED.
   */
  private reportIgnoredAliasKeys(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    context: ISdkModelBuildContext,
  ): void {
    this.methodConfigReadService.reportIgnoredKey(
      [...methodTokens, 'endpoint'],
      declaration.endpoint === undefined
        ? null
        : {
            code: 'Config/KeyNotApplicable',
            problem:
              'an alias binds the endpoint of the method it points to, so endpoint does not apply',
          },
      context,
    );
    const overrideKeys: ReadonlyArray<[string, boolean]> = [
      ['positional_params', declaration.positional_params !== undefined],
      ['unwrap_response', declaration.unwrap_response !== undefined],
      ['body_param_name', declaration.body_param_name !== undefined],
      ['default_request_options', declaration.default_request_options !== undefined],
      ['streaming', declaration.streaming !== undefined],
    ];
    for (const [key, isSet] of overrideKeys) {
      this.methodConfigReadService.reportIgnoredKey(
        [...methodTokens, key],
        isSet
          ? {
              code: 'Config/NotYetHonoured',
              problem: `${key} is not honoured on an alias yet, so the alias calls the method it points to with that method's own`,
            }
          : null,
        context,
      );
    }
  }

  /**
   * Reports an alias whose `to` is missing or names no `http` method of the same resource. An
   * alias of another alias names a method that exists, so its message says why it is refused.
   */
  private reportInvalidAliasTarget(
    scope: IResourceScope,
    target: string | null,
    location: IDiagnosticLocation,
    context: ISdkModelBuildContext,
  ): void {
    const alias = location.config?.keyPath ?? 'method';
    context.collector.add({
      code: 'Method/AliasTargetInvalid',
      severity: DiagnosticSeverity.error,
      message: this.isAliasMethod(scope, target)
        ? `The alias ${alias} points to '${target}', which is itself an alias; an alias must point to an http method of the same resource.`
        : `The alias ${alias} must point to an http method of the same resource, but its to is ${target === null ? 'missing' : `'${target}'`}.`,
      location,
      target: null,
      fix: 'Set to to the name of an http method in this resource.',
    });
  }

  /** Whether a resource declares an `alias` method of this name. */
  private isAliasMethod(scope: IResourceScope, methodName: string | null): boolean {
    if (methodName === null || !Object.hasOwn(scope.config?.methods ?? {}, methodName)) {
      return false;
    }
    return this.methodConfigReadService.readDeclaration(scope, methodName).type === aliasMethodType;
  }

  /**
   * Whether a resource declares an `http` method of this name, bound or not.
   */
  private isHttpMethod(scope: IResourceScope, methodName: string | null): boolean {
    if (methodName === null || !Object.hasOwn(scope.config?.methods ?? {}, methodName)) {
      return false;
    }
    const type = this.methodConfigReadService.readDeclaration(scope, methodName).type;
    return (type ?? httpMethodType) === httpMethodType;
  }
}
