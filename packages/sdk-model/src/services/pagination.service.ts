import type { IMethodConfig, KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';

import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IMethodPaginationModel } from '../interfaces/i-method-pagination-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IPaginationDeclaration } from '../interfaces/i-pagination-declaration.js';
import type { IPaginationSchemeModel } from '../interfaces/i-pagination-scheme-model.js';
import type { IPaginationScope } from '../interfaces/i-pagination-scope.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IResourceTree } from '../interfaces/i-resource-tree.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { PageAliasService } from './page-alias.service.js';
import type { PaginationMatchService } from './pagination-match.service.js';

/** The method name matched automatically, and the prefix of the others (F13, research row 15). */
const listMethodName = 'list';
const listMethodPrefix = 'list_';

/** The config key of the client's own methods. */
const clientResourceTokens: readonly string[] = ['resources', '$client'];

/**
 * Decides which methods are paginated, and by which scheme (F13), once the declared models exist.
 *
 * @remarks
 * - `paginated: false` never pages a method; `paginated: <name>` pins that scheme, and one that
 *   does not fit is `Method/ExpectedMatchPaginationScheme` (Warning).
 * - `paginated: true`, or a method named `list` or `list_*` with no `paginated`, takes the scheme
 *   that fits. Several fitting is `Method/MatchedMultiplePages` (Warning), and the first in config
 *   order wins; none fitting `paginated: true` is `Method/PaginatedWithoutMatchingScheme`
 *   (Warning). Plain `list` is matched: real configs opt it out with `paginated: false`.
 * - A scheme that would page a method but for its unwrapped response is `Config/NotYetHonoured`
 *   (Error, F13) at the method (ruling T43-a).
 * - With no `pagination` at all (an empty list counts as none), a method that would be matched
 *   raises `Pagination/NotConfigured` (Note) once per build, and one with `paginated` set raises
 *   `Method/PaginatedWithoutMatchingScheme`. When the Note fires is UNCONFIRMED (D38): its
 *   catalogue entry says only that no pagination is configured.
 * - A method whose item is a declared model, or an inline object that takes the method's response
 *   name, also gets a page alias, decided by `PageAliasService`.
 * - `paginated` comes from the method's config entry, else from its operation's
 *   `x-stainless-method`. An alias takes its target's page.
 */
export class PaginationService {
  /**
   * @param paginationMatchService - tells whether a scheme fits a method.
   * @param pageAliasService - decides each paginated method's page alias.
   * @param keyPathService - writes the config key paths findings are located at.
   */
  constructor(
    private readonly paginationMatchService: PaginationMatchService,
    private readonly pageAliasService: PageAliasService,
    private readonly keyPathService: KeyPathService,
  ) {}

  /**
   * Sets every method's page, the client's own and those of each resource at any depth.
   *
   * @param tree - the resources and the client's methods, unpaginated.
   * @param schemes - the checked schemes.
   * @param models - the declared models, for model-typed responses.
   * @param context - the config, the spec-declared methods and the collector.
   * @returns the same tree with each method's `pagination` set.
   */
  paginateTree(
    tree: IResourceTree,
    schemes: readonly IPaginationSchemeModel[],
    models: readonly IModelDefinition[],
    context: ISdkModelBuildContext,
  ): IResourceTree {
    const scope: IPaginationScope = {
      schemes,
      models,
      context,
      isNotConfiguredReported: false,
    };
    return {
      resources: tree.resources.map((resource) =>
        this.paginateResource(resource, ['resources', resource.name], scope),
      ),
      clientMethods: this.paginateMethods(tree.clientMethods, clientResourceTokens, scope),
    };
  }

  /** Pages one resource's methods, then its sub-resources'. */
  private paginateResource(
    resource: IResourceModel,
    resourceTokens: readonly string[],
    scope: IPaginationScope,
  ): IResourceModel {
    return {
      ...resource,
      methods: this.paginateMethods(resource.methods, resourceTokens, scope),
      subresources: resource.subresources.map((subresource) =>
        this.paginateResource(
          subresource,
          [...resourceTokens, 'subresources', subresource.name],
          scope,
        ),
      ),
    };
  }

  /** Pages one resource's methods; an alias then takes its target's page. */
  private paginateMethods(
    methods: readonly IMethodModel[],
    resourceTokens: readonly string[],
    scope: IPaginationScope,
  ): IMethodModel[] {
    const paged = methods.map((method) =>
      method.aliasOf === null
        ? { ...method, pagination: this.decide(method, resourceTokens, scope) }
        : method,
    );
    return paged.map((method) =>
      method.aliasOf === null
        ? method
        : {
            ...method,
            pagination: paged.find(({ name }) => name === method.aliasOf)?.pagination ?? null,
          },
    );
  }

  /** Decides one method's page, reporting what the declaration asks for and cannot have. */
  private decide(
    method: IMethodModel,
    resourceTokens: readonly string[],
    scope: IPaginationScope,
  ): IMethodPaginationModel | null {
    const declaration = this.readDeclaration(method, resourceTokens, scope.context);
    const { paginated } = declaration;
    if (!this.isPagingAsked(method, paginated)) {
      return null;
    }
    const { pagination } = scope.context.config;
    if (pagination === undefined || (Array.isArray(pagination) && pagination.length === 0)) {
      this.reportUnconfigured(declaration, scope);
      return null;
    }
    if (this.reportUnwrapped(method, declaration, scope)) {
      return null;
    }
    const choice =
      typeof paginated === 'string'
        ? this.decidePinned(method, paginated, declaration, scope)
        : this.decideMatched(method, declaration, scope);
    return choice === null
      ? null
      : this.pageAliasService.buildPagination(choice, method.responseTypeName, declaration, scope);
  }

  /**
   * Tells whether a method asks to be paged: `paginated` set to anything but `false`, or, with no
   * `paginated`, a name that is `list` or starts with `list_`.
   */
  private isPagingAsked(method: IMethodModel, paginated: boolean | string | undefined): boolean {
    if (paginated !== undefined) {
      return paginated !== false;
    }
    return method.name === listMethodName || method.name.startsWith(listMethodPrefix);
  }

  /**
   * Refuses to page a method a scheme would page but for its unwrapped response (ruling T43-a):
   * `Config/NotYetHonoured` (Error) naming F13 at the method, whether `paginated` asked for the page
   * or the name matched it. The method keeps its unwrapped response.
   *
   * @returns `true` when the method was refused.
   */
  private reportUnwrapped(
    method: IMethodModel,
    declaration: IPaginationDeclaration,
    scope: IPaginationScope,
  ): boolean {
    const { paginated } = declaration;
    const scheme = scope.schemes.find(
      (candidate) =>
        (typeof paginated !== 'string' || candidate.name === paginated) &&
        this.paginationMatchService.fitsBesideUnwrap(method, candidate, scope.models),
    );
    if (scheme !== undefined) {
      scope.context.collector.add({
        code: 'Config/NotYetHonoured',
        severity: DiagnosticSeverity.error,
        message: `The ${scheme.name} scheme would page this method, but its response is unwrapped from ${method.responseEnvelopeProperty ?? ''}: pagination of an unwrapped response is not honoured yet, so the method is not paginated.`,
        location: declaration.methodLocation,
        target: null,
        detail: 'Owner: F13.',
        fix: 'Remove the unwrap (unwrap_response: false) so the method returns the page.',
      });
    }
    return scheme !== undefined;
  }

  /** Decides the page of a method that takes whichever scheme fits it. */
  private decideMatched(
    method: IMethodModel,
    declaration: IPaginationDeclaration,
    scope: IPaginationScope,
  ): Pick<IMethodPaginationModel, 'schemeName' | 'itemType'> | null {
    const fitting = scope.schemes.flatMap((scheme) => {
      const itemType = this.paginationMatchService.matchItemType(method, scheme, scope.models);
      return itemType === null ? [] : [{ schemeName: scheme.name, itemType }];
    });
    const [first] = fitting;
    if (fitting.length > 1) {
      this.report(
        scope.context,
        'Method/MatchedMultiplePages',
        declaration.methodLocation,
        `${fitting.length} pagination schemes fit this method, so the first, ${first?.schemeName ?? ''}, is used.`,
      );
    }
    if (first === undefined && declaration.paginated === true) {
      this.report(
        scope.context,
        'Method/PaginatedWithoutMatchingScheme',
        declaration.paginatedLocation,
        'This method is marked paginated, but no pagination scheme fits it, so it is not paginated.',
      );
    }
    return first ?? null;
  }

  /** Decides the page of a method that pins a scheme by name. */
  private decidePinned(
    method: IMethodModel,
    schemeName: string,
    declaration: IPaginationDeclaration,
    scope: IPaginationScope,
  ): Pick<IMethodPaginationModel, 'schemeName' | 'itemType'> | null {
    const scheme = scope.schemes.find(({ name }) => name === schemeName);
    const itemType =
      scheme === undefined
        ? null
        : this.paginationMatchService.matchItemType(method, scheme, scope.models);
    if (itemType === null) {
      this.report(
        scope.context,
        'Method/ExpectedMatchPaginationScheme',
        declaration.paginatedLocation,
        `The pagination scheme ${schemeName} does not fit this method, so it is not paginated.`,
      );
      return null;
    }
    return { schemeName, itemType };
  }

  /** Reports a method that would page when no scheme is configured. */
  private reportUnconfigured(declaration: IPaginationDeclaration, scope: IPaginationScope): void {
    if (declaration.paginated !== undefined) {
      this.report(
        scope.context,
        'Method/PaginatedWithoutMatchingScheme',
        declaration.paginatedLocation,
        'This method is marked paginated, but the config has no pagination scheme, so it is not paginated.',
      );
    } else if (!scope.isNotConfiguredReported) {
      scope.isNotConfiguredReported = true;
      scope.context.collector.add({
        code: 'Pagination/NotConfigured',
        severity: DiagnosticSeverity.note,
        message:
          'No pagination is configured, so list methods return their response as it is. Confirm the API returns no pages.',
        location: declaration.methodLocation,
        target: null,
        fix: 'Declare the page shape under pagination if the API pages its lists.',
      });
    }
  }

  /**
   * Reads a method's `paginated`: from its config entry when the config declares it, else from the
   * `x-stainless-method` that declares it in the spec.
   */
  private readDeclaration(
    method: IMethodModel,
    resourceTokens: readonly string[],
    context: ISdkModelBuildContext,
  ): IPaginationDeclaration {
    const entry = this.findConfigEntry(resourceTokens, method.name, context);
    if (entry !== undefined) {
      const methodTokens = [...resourceTokens, 'methods', method.name];
      const paginated = typeof entry === 'string' ? undefined : entry.paginated;
      const methodLocation = this.locate(context, methodTokens);
      return {
        paginated,
        methodLocation,
        paginatedLocation:
          paginated === undefined
            ? methodLocation
            : this.locate(context, [...methodTokens, 'paginated']),
        resourceTokens,
      };
    }
    const specMethod = context.specMethodDeclarations.find(
      ({ resourceKeyTokens, name }) =>
        name === method.name && resourceKeyTokens.join('\n') === resourceTokens.join('\n'),
    );
    const location = specMethod?.location ?? { spec: null, config: null, surface: null };
    return {
      paginated: specMethod?.declaration.paginated,
      methodLocation: location,
      paginatedLocation: location,
      resourceTokens,
    };
  }

  /**
   * Finds a method's config entry by its resource's key tokens: `resources.<name>`, then
   * `subresources.<name>` for each level below.
   */
  private findConfigEntry(
    resourceTokens: readonly string[],
    methodName: string,
    context: ISdkModelBuildContext,
  ): string | IMethodConfig | undefined {
    const [topName, ...nestedNames] = resourceTokens.filter((_token, index) => index % 2 === 1);
    let resource = this.findChild(context.config.resources, topName);
    for (const nestedName of nestedNames) {
      resource = this.findChild(resource?.subresources, nestedName);
    }
    return this.findChild(resource?.methods, methodName);
  }

  /** Reads one entry of a config map, which may be absent. */
  private findChild<TEntry>(
    entries: Readonly<Record<string, TEntry>> | undefined,
    name: string | undefined,
  ): TEntry | undefined {
    return entries !== undefined && name !== undefined && Object.hasOwn(entries, name)
      ? entries[name]
      : undefined;
  }

  /** Locates a config key. */
  private locate(context: ISdkModelBuildContext, tokens: readonly string[]): IDiagnosticLocation {
    return this.keyPathService.locateConfigKey(context.configDocument, tokens);
  }

  /** Raises one Warning. */
  private report(
    context: ISdkModelBuildContext,
    code: string,
    location: IDiagnosticLocation,
    message: string,
  ): void {
    context.collector.add({
      code,
      severity: DiagnosticSeverity.warning,
      message,
      location,
      target: null,
      fix: null,
    });
  }
}
