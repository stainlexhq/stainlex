import {
  type IMethodModel,
  type IModelDefinition,
  type ISdkModel,
  ModelWireUse,
} from '@stainlex/sdk-model';
import { type IWrittenResource, UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  goBuiltinPage,
  goBuiltinTypeNames,
  goDocumentationHost,
  goPackagePaths,
  goStandardTypeLinks,
  goTypeIdentifierPattern,
} from '../constants/go-api-md-link.constant.js';
import { isRawResponse } from '../constants/go-raw-content.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoApiMdParts } from '../interfaces/i-go-api-md-parts.js';
import type { IGoApiMdSides } from '../interfaces/i-go-api-md-sides.js';
import type { IGoApiMdTypes } from '../interfaces/i-go-api-md-types.js';
import type { IGoMethodResponse } from '../interfaces/i-go-method-response.js';
import type { IGoModuleIdentity } from '../interfaces/i-go-module-identity.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** The label above the types a request takes. */
const paramsLabel = 'Params Types:';

/** The label above the types a response returns. */
const responseLabel = 'Response Types:';

/**
 * Writes the Go SDK's `api.md` entries: a resource's `Params Types:` and `Response Types:` lists and
 * the `<code>` line of each method (F34, F23).
 *
 * @remarks
 * The form is the observed one: every type and method name is a link to its page on pkg.go.dev, a
 * type as `<package>.<Name>` (`K api.md:3-9@4b86a0d`, `H api.md:1-4@8dd4897`), and a method as
 * `client.<Resource>.<Method>(ctx context.Context, ...) (*<Result>, error)` titled by the HTTP verb
 * and path (`H api.md:17@8dd4897`, `O api.md:8@f279718`). The types of a resource are its declared
 * models in model order, each on the side of the wire that uses it (an object model's params form is
 * `<Name>Param`, a union model's `<Name>UnionParam` on v1), then its methods' own response structs
 * (`L api.md` Cards: `SpendLimitDuration` lists under both sides, `CardProvisionResponse` last).
 * UNCONFIRMED, and so not written: the `$shared` group, whose heading and labels differ by pin
 * (`K api.md:1@4b86a0d`, `O api.md:1@f279718`, `H api.md:1,5@8dd4897`), and a stream-only method's
 * entry (`GoLanguageProfile.listWrittenMethods` leaves it out).
 */
export class GoApiMdService {
  /**
   * @param parts - the naming, type, signature and module services.
   */
  constructor(private readonly parts: IGoApiMdParts) {}

  /**
   * Writes the lists of one resource's types, each with its label.
   *
   * @param location - the written resource.
   * @param models - the models it declares that the target writes.
   * @param model - the SDK model.
   * @returns the lines of `Params Types:` then `Response Types:`, separated by a blank line and
   *   leaving out an empty list; none when the resource declares no type.
   */
  renderTypes(
    location: IWrittenResource,
    models: readonly IModelDefinition[],
    model: ISdkModel,
  ): string[] {
    const context = this.toTypeContext(model);
    const { paramsTypeNames, responseTypeNames } = this.listTypeNames(location, models, context);
    const lists = [
      { label: paramsLabel, names: paramsTypeNames },
      { label: responseLabel, names: responseTypeNames },
    ].filter(({ names }) => names.length > 0);
    const identity = this.parts.modulePathService.requireModuleIdentity(model.goTarget);
    return lists.flatMap(({ label, names }, index) => [
      ...(index === 0 ? [] : ['']),
      label,
      '',
      ...names.map((name) => this.renderTypeEntry(name, identity)),
    ]);
  }

  /**
   * Writes the entry of one method.
   *
   * @param method - a written method.
   * @param location - the resource that holds it.
   * @param clientPath - the client path to the resource, `client.Images`.
   * @param model - the SDK model.
   * @returns the line.
   * @throws UnwritableSdkModelException when the surface writes no result for the method (a missed
   *   shape).
   */
  renderMethodLine(
    method: IMethodModel,
    location: IWrittenResource,
    clientPath: string,
    model: ISdkModel,
  ): string {
    const context = this.toTypeContext(model);
    const { goNamingService, goServiceRenderer } = this.parts;
    const resource: IGoWrittenResource = { ...location.resource, resourcePath: location.names };
    const identity = this.parts.modulePathService.requireModuleIdentity(model.goTarget);
    const serviceName = goNamingService.toServiceName(location.names, context.namingContext);
    const methodName = goNamingService.toMethodName(method.name, context.namingContext);
    const { declarations } = goServiceRenderer.toMethodArguments(resource, method, context);
    const argumentList = declarations.map((declaration) => {
      const [name = '', type = ''] = declaration.split(' ');
      return `${name} ${this.linkType(type, identity)}`;
    });
    const resultType = this.requireResultType(method, context);
    const results = [
      ...(resultType === null ? [] : [this.linkType(`*${resultType}`, identity)]),
      `<a href="${goBuiltinPage}#error">error</a>`,
    ];
    const resultList = resultType === null ? results.join('') : `(${results.join(', ')})`;
    return `- <code title="${method.httpMethod} ${method.path}">${clientPath}.<a href="${this.toPackageUrl(identity.modulePath)}#${serviceName}.${methodName}">${methodName}</a>(${argumentList.join(', ')}) ${resultList}</code>`;
  }

  /**
   * Lists a resource's type names by side of the wire.
   *
   * @param location - the written resource.
   * @param models - the models it declares.
   * @param context - the SDK model and its naming.
   * @returns the names of each side, models first, then the methods' own response structs.
   */
  private listTypeNames(
    location: IWrittenResource,
    models: readonly IModelDefinition[],
    context: IGoTypeContext,
  ): IGoApiMdTypes {
    const declared = models.map((definition) => this.listModelTypeNames(definition, context));
    const methodResponseNames = location.resource.methods.flatMap((method) => {
      const response = this.findMethodResponse(method, context);
      return response === null ? [] : [response.name];
    });
    return {
      paramsTypeNames: declared.flatMap(({ paramsTypeNames }) => paramsTypeNames),
      responseTypeNames: [
        ...declared.flatMap(({ responseTypeNames }) => responseTypeNames),
        ...methodResponseNames,
      ],
    };
  }

  /**
   * Finds a method's own response struct, by the surface's rule.
   *
   * @param method - a method.
   * @param context - the SDK model and its naming.
   * @returns the struct's name, or `null` when the method answers with no struct of its own.
   */
  private findMethodResponse(
    method: IMethodModel,
    context: IGoTypeContext,
  ): IGoMethodResponse | null {
    const { responseTypeService, v1TypeService } = this.parts;
    return context.namingContext.surface === GoSurface.v1
      ? v1TypeService.v1InlineObjectService.toMethodResponse(method, context)
      : responseTypeService.toMethodResponse(method, context);
  }

  /**
   * Names what one declared model is written as, on each side of the wire that uses it: an object
   * model `<Name>` and `<Name>Param`, an enum model `<Name>` on both, a union model `<Name>Union`
   * and, on v1, `<Name>UnionParam`.
   *
   * @param definition - a declared model.
   * @param context - the SDK model and its naming.
   * @returns the names; none for a model the surface refuses.
   */
  private listModelTypeNames(definition: IModelDefinition, context: IGoTypeContext): IGoApiMdTypes {
    const { name, wireUse } = definition;
    const { goTypeService, v1TypeService, responseTypeService } = this.parts;
    const isV1 = context.namingContext.surface === GoSurface.v1;
    const kind = isV1
      ? v1TypeService.resolveModelKind(definition, context)
      : responseTypeService.toModelKind(definition, context);
    const sides = {
      hasResponse: kind !== null && wireUse !== ModelWireUse.request,
      hasParams: kind !== null && wireUse !== ModelWireUse.response,
    };
    if (kind === GoModelKind.union) {
      return this.listUnionTypeNames(name, sides, isV1);
    }
    const paramName =
      kind === GoModelKind.object ? goTypeService.toParamFormName(name, context) : name;
    return {
      paramsTypeNames: sides.hasParams ? [paramName] : [],
      responseTypeNames: sides.hasResponse ? [name] : [],
    };
  }

  /**
   * Names a union model's forms: `<Name>Union` for responses and, on v1, `<Name>UnionParam` for
   * requests; v2 writes no request union.
   *
   * @param name - the model's name.
   * @param sides - the sides of the wire that use it.
   * @param isV1 - whether the surface is v1.
   * @returns the names.
   */
  private listUnionTypeNames(name: string, sides: IGoApiMdSides, isV1: boolean): IGoApiMdTypes {
    const { v1TypeService } = this.parts;
    return {
      paramsTypeNames: sides.hasParams && isV1 ? [v1TypeService.toUnionName(name, true)] : [],
      responseTypeNames: sides.hasResponse ? [v1TypeService.toUnionName(name, false)] : [],
    };
  }

  /**
   * Names the type a method's result points at, as the writer's own rule gives it: its page, the raw
   * `http.Response`, or the surface's result type.
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the type, or `null` when the method returns only an error.
   * @throws UnwritableSdkModelException when the surface writes no result for the method.
   */
  private requireResultType(method: IMethodModel, context: IGoTypeContext): string | null {
    const { surface } = context.namingContext;
    if (method.pagination !== null) {
      return this.parts.paginationSchemeService.toPagedTypes(method, context).pageType;
    }
    if (isRawResponse(method, surface)) {
      return 'http.Response';
    }
    const resultType =
      surface === GoSurface.v1
        ? this.parts.v1TypeService.toMethodResultType(method, context)
        : this.parts.responseTypeService.toMethodResultType(method, context);
    if (resultType === undefined) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its response');
    }
    return resultType;
  }

  /**
   * Writes the entry of one type: `<package>.<Name>`, each part a link (`K api.md:3@4b86a0d`).
   *
   * @param name - the type's name.
   * @param identity - the module's package and path.
   * @returns the list item.
   */
  private renderTypeEntry(name: string, identity: IGoModuleIdentity): string {
    const page = this.toPackageUrl(identity.modulePath);
    return `- <a href="${page}">${identity.packageName}</a>.<a href="${page}#${name}">${name}</a>`;
  }

  /**
   * Writes a Go type expression with each name a link: `*[]Image` as `\*[]` then the root package's
   * `Image`, a standard-library type through `goStandardTypeLinks`, a builtin to the builtin page.
   *
   * @param typeText - the type as the writer declares it.
   * @param identity - the module's package and path.
   * @returns the type, as HTML with the pointer escaped for Markdown.
   */
  private linkType(typeText: string, identity: IGoModuleIdentity): string {
    return typeText
      .replace(/^\*/u, '\\*')
      .replace(goTypeIdentifierPattern, (identifier, first: string, second?: string) =>
        second === undefined
          ? this.linkIdentifier(identifier, undefined, first, identity)
          : this.linkIdentifier(identifier, first, second, identity),
      );
  }

  /**
   * Links one identifier of a type expression.
   *
   * @param identifier - the identifier as written, with its package when it has one.
   * @param qualifier - the package that qualifies it, or `undefined`.
   * @param name - the name itself.
   * @param identity - the module's package and path.
   * @returns the link.
   */
  private linkIdentifier(
    identifier: string,
    qualifier: string | undefined,
    name: string,
    identity: IGoModuleIdentity,
  ): string {
    const standard = goStandardTypeLinks.get(identifier);
    if (standard !== undefined) {
      return standard;
    }
    if (qualifier === undefined && goBuiltinTypeNames.has(name)) {
      return `<a href="${goBuiltinPage}#${name}">${name}</a>`;
    }
    const subpath = goPackagePaths.get(qualifier ?? '') ?? '';
    const page = `${this.toPackageUrl(identity.modulePath)}${subpath}`;
    return `<a href="${page}">${qualifier ?? identity.packageName}</a>.<a href="${page}#${name}">${name}</a>`;
  }

  /**
   * Writes the documentation URL of the module's root package.
   *
   * @param importPath - the module path.
   * @returns the URL.
   */
  private toPackageUrl(importPath: string): string {
    return `${goDocumentationHost}/${importPath}`;
  }

  /**
   * Resolves the types' context: the model and the surface it is written as.
   *
   * @param model - the SDK model.
   * @returns the context.
   */
  private toTypeContext(model: ISdkModel): IGoTypeContext {
    return { model, namingContext: this.parts.surfaceSelectionService.resolveNamingContext(model) };
  }
}
