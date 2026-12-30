import { type IMethodModel, type IModelDefinition, ModelWireUse } from '@stainlex/sdk-model';

import { goMethodScopeNames } from '../constants/go-method-names.constant.js';
import { goPagedMethodScopeNames } from '../constants/go-pagination.constant.js';
import { findRawBody, goRawBodyArgumentName } from '../constants/go-raw-content.constant.js';
import {
  defaultGoClientName,
  goOptionsMemberName,
  goRootPackageScope,
  goTarget,
  resolveGoClientName,
} from '../constants/go-target.constant.js';
import {
  hasParamsStruct,
  isDeclaredInResource,
  listPathArguments,
  listRequestProperties,
  listV1ParamsFields,
  listWrittenChildResources,
  listWrittenMethods,
  listWrittenResources,
  toParamsArgumentName,
} from '../constants/go-written-scope.constant.js';
import {
  describeNameCollisions,
  markInlineTypeNames,
  toSharedModelNames,
  toV1MethodNames,
} from '../constants/go-name-collision.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoNameCollision } from '../interfaces/i-go-name-collision.js';
import type { IGoNameCollisionParts } from '../interfaces/i-go-name-collision-parts.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/**
 * Finds the names an SDK would declare twice in one scope, so the shape finder refuses each
 * (`Unsupported/NotYetWritten`) and no SDK that cannot compile is written (P1; task 448 review,
 * I2).
 *
 * @remarks
 * - One check over every emitted identifier, each listed by the service that writes it: the root
 *   package's runtime files, `aliases.go` and client section; each resource's service and
 *   constructor; each response struct, enum, union and params struct, with their fields and
 *   methods; and the constant package.
 * - Two scopes per type are one in Go: a field and a method of one name clash, so both share
 *   `type X`. A union's marker method is listed on each variant's type.
 * - v1 has its own, narrower list (`listV1Collisions`, task 464).
 * - How Stainless names two clashing declarations apart is UNCONFIRMED (no pin shows a clash), so
 *   the clash is refused, never renamed.
 */
export class NameCollisionService {
  /**
   * @param parts - the services that write, and so name, each declaration.
   */
  constructor(private readonly parts: IGoNameCollisionParts) {}

  /**
   * Describes each name declared twice in one scope.
   *
   * @param context - the SDK model and its naming, on v2.
   * @returns one collision per clashing name, in first-declaration order.
   */
  listCollisions(context: IGoTypeContext): IGoNameCollision[] {
    return describeNameCollisions(this.listDeclaredNames(context));
  }

  /**
   * Describes each name a v1 SDK declares twice in one scope (task 464): the client struct,
   * `DefaultClientOptions` and `New<Name>` (`client_name`, task 460) against the runtime's root
   * names, each service and its constructor, each method's params struct and each declared model's
   * top-level types, a `$shared` model's in package `shared` and as its root alias, each method's own
   * response struct with its inline objects (task 636 B3-v1), each params struct's inline enums,
   * a list's items' too, which can coincide (`kind` and `kinds` both give `…Kind`; 457-E), and its
   * fields (R-C);
   * and 450's member clashes, which v1 carries too: `Client`'s `Options`, runtime
   * methods and resource fields (O:client.go:16-50, 146-182@f279718), and each service's `Options`
   * field against its methods.
   *
   * @remarks
   * v1 writes its types through `V1ResourceFileService`, whose other names (enum constants, response
   * inline enums and unions, response struct fields) v2's lists do not describe, so they are not checked here.
   *
   * @param context - the SDK model and its naming, on v1.
   * @returns one collision per clashing name, in first-declaration order.
   */
  listV1Collisions(context: IGoTypeContext): IGoNameCollision[] {
    const resources = listWrittenResources(context.model.resources);
    const { goNamingService, v1TypeService } = this.parts;
    const { namingContext } = context;
    const methodNames = resources.flatMap(({ resourcePath: path, methods }) =>
      listWrittenMethods(methods).flatMap((method) => {
        const paramsName = goNamingService.toParamsTypeName(path, method.name, namingContext);
        const fields = listV1ParamsFields(method);
        return toV1MethodNames(
          paramsName,
          [
            ...(hasParamsStruct(method, GoSurface.v1) ? [paramsName] : []),
            ...v1TypeService.v1InlineEnumService.listEnumNames(fields, paramsName, context),
            ...v1TypeService.v1InlineObjectService.listMethodResponseTypeNames(method, context),
          ],
          fields.map(({ name }) => v1TypeService.toFieldName(name, context)),
          `method ${path.join('.')}.${method.name}`,
        );
      }),
    );
    return describeNameCollisions([
      ...this.listClientNames(resources, context),
      ...resources.flatMap((resource) => [
        ...this.listServiceNames(resource, context),
        ...this.listServiceMemberNames(resource, context),
      ]),
      ...methodNames,
      ...this.listResourceModels(resources, context).flatMap((definition) =>
        this.listV1ModelNames(definition, context),
      ),
      ...this.parts.sharedFileService
        .listModels(context)
        .flatMap((definition) => this.listV1ModelNames(definition, context))
        .flatMap(toSharedModelNames),
    ]);
  }

  /** Every name the SDK declares, with its scope and source. */
  private listDeclaredNames(context: IGoTypeContext): IGoDeclaredName[] {
    const resources = listWrittenResources(context.model.resources);
    return [
      ...this.listClientNames(resources, context),
      ...this.parts.constantFileService.listDeclaredNames(context),
      ...this.parts.paginationSchemeService.listDeclaredNames(context),
      ...resources.flatMap((resource) => this.listResourceNames(resource, context)),
      ...this.listResourceModels(resources, context).flatMap((definition) =>
        this.listModelNames(definition, context),
      ),
      ...this.listSharedModelNames(context),
    ];
  }

  /** The runtime's and the client's root names, and the members of `type Client`. */
  private listClientNames(
    resources: readonly IGoWrittenResource[],
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { surface } = context.namingContext;
    return [
      ...this.parts.goRuntimeFilesService
        .listRootDeclaredNames(surface)
        .map((name) => ({ scope: goRootPackageScope, name, source: 'the runtime' })),
      ...this.parts.goClientFileService
        .listRootDeclaredNames(surface, resolveGoClientName(context.model.goTarget))
        .map((name) => ({ scope: goRootPackageScope, name, source: 'the client' })),
      ...this.listClientMemberNames(
        resources.filter(({ resourcePath }) => resourcePath.length === 1),
        context,
      ),
    ];
  }

  /** The declared models of the written resources that Go does not exclude. */
  private listResourceModels(
    resources: readonly IGoWrittenResource[],
    context: IGoTypeContext,
  ): IModelDefinition[] {
    return context.model.models.filter(
      (definition) =>
        resources.some((resource) => isDeclaredInResource(definition, resource)) &&
        !definition.excludedTargets.includes(goTarget),
    );
  }

  /**
   * A declared model's top-level v1 types, by what v1 writes it as (`V1ResourceFileService`): an
   * enum's type; an object's response struct and `<Model>Param` form, or a union's two forms, by the
   * sides of the wire that use it (L:authrulev2.go:238,444,4519,4558@008aeaf), and its response inline
   * objects' structs (task 636 B3-v1), or a request-only model's params form's inline enums (457-E);
   * none for a model v1 does not write.
   */
  private listV1ModelNames(
    definition: IModelDefinition,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { v1TypeService } = this.parts;
    const { name, wireUse } = definition;
    const kind = v1TypeService.resolveModelKind(definition, context);
    if (kind === null) {
      return [];
    }
    const sides = [
      ...(wireUse === ModelWireUse.request ? [] : [false]),
      ...(wireUse === ModelWireUse.response || kind === GoModelKind.enum ? [] : [true]),
    ];
    const inlineNames = sides.includes(false)
      ? v1TypeService.v1InlineObjectService
          .listInlineObjects(definition.properties, name, context)
          .map((inlineObject) => inlineObject.name)
      : v1TypeService.v1InlineEnumService.listEnumNames(
          listRequestProperties(definition.properties),
          name,
          context,
        );
    return [
      ...sides.map((isParams) => v1TypeService.toSideName(name, kind, isParams, context)),
      ...inlineNames,
    ].map((typeName) => ({ scope: goRootPackageScope, name: typeName, source: `model ${name}` }));
  }

  /**
   * The members of `type Client` (task 448 re-review, R2): its `Options` field and one field per
   * resource (`GoClientFileService`), and the runtime's methods on it, `Execute`, `Get`, `Post`,
   * `Put`, `Patch` and `Delete` (runtime/common/client.go:49-83). A resource named like one of them
   * would not compile, so it is refused.
   */
  private listClientMemberNames(
    resources: readonly IGoWrittenResource[],
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { goClientFileService, goRuntimeFilesService } = this.parts;
    const { namingContext } = context;
    const scope = `type ${resolveGoClientName(context.model.goTarget)}`;
    return [
      { scope, name: goOptionsMemberName, source: 'the client' },
      ...goRuntimeFilesService
        .listRootMethodNames(namingContext.surface, defaultGoClientName)
        .map((name) => ({ scope, name, source: 'the runtime' })),
      ...resources.map((resource) => ({
        scope,
        name: goClientFileService.toClientFieldName(resource, context),
        source: `resource ${resource.resourcePath.join('.')}`,
      })),
    ];
  }

  /**
   * The members of a resource's `type <X>Service` (task 448 re-review, R2): its `Options` field,
   * a field per written sub-resource (`Volumes`, H:instance.go:31-36@8dd4897) and each method's Go
   * name, once (two methods of one Go name are the shape finder's `listMethodNameCollisions`). A
   * method named `options`, or like a sub-resource, would not compile, so it is refused.
   */
  private listServiceMemberNames(
    resource: IGoWrittenResource,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { goNamingService } = this.parts;
    const { namingContext } = context;
    const scope = `type ${goNamingService.toServiceName(resource.resourcePath, namingContext)}`;
    const methods = listWrittenMethods(resource.methods).map((method) => ({
      scope,
      name: goNamingService.toMethodName(method.name, namingContext),
      source: `method ${resource.resourcePath.join('.')}.${method.name}`,
    }));
    const children = listWrittenChildResources(resource.subresources, resource.resourcePath);
    return [
      { scope, name: goOptionsMemberName, source: `resource ${resource.resourcePath.join('.')}` },
      ...children.map((child) => ({
        scope,
        name: goNamingService.toExportedName(child.name, namingContext),
        source: `resource ${child.resourcePath.join('.')}`,
      })),
      ...methods.filter(
        ({ name }, index) => methods.findIndex((method) => method.name === name) === index,
      ),
    ];
  }

  /** A resource's service and its constructor, in the root package. */
  private listServiceNames(
    resource: IGoWrittenResource,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { goNamingService } = this.parts;
    const { namingContext } = context;
    const source = `resource ${resource.resourcePath.join('.')}`;
    return [
      goNamingService.toServiceName(resource.resourcePath, namingContext),
      goNamingService.toServiceConstructorName(resource.resourcePath, namingContext),
    ].map((name) => ({ scope: goRootPackageScope, name, source }));
  }

  /**
   * A resource's service and constructor, its members, and its methods' params structs and own
   * response structs.
   */
  private listResourceNames(
    resource: IGoWrittenResource,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { paramStructService } = this.parts;
    return this.listServiceNames(resource, context)
      .concat(this.listServiceMemberNames(resource, context))
      .concat(
        listWrittenMethods(resource.methods).flatMap((method) => {
          const struct = paramStructService.buildMethodParams(resource, method, context);
          const response = this.parts.responseTypeService.toMethodResponse(method, context);
          return [
            ...this.listMethodScopeNames(resource, method, context),
            ...(response === null
              ? []
              : this.parts.responseDeclaredNameService.listResponseStructNames(
                  { ...response, properties: response.type.properties },
                  `method ${resource.resourcePath.join('.')}.${method.name} (its response)`,
                  context,
                )),
            ...(struct === null
              ? []
              : paramStructService.listParamsStructNames(
                  struct,
                  context,
                  `method ${resource.resourcePath.join('.')}.${method.name}`,
                )),
          ];
        }),
      );
  }

  /**
   * The names a v2 method's body sees (`GoServiceRenderer`, H:volume.go:46-60@8dd4897): the receiver
   * `r`, `ctx`, each path argument, a raw body (`findRawBody`, task 457), the params argument
   * (`body` or `query`), `opts`, the results `res` (with a response) and `err`, the local `path`,
   * and the packages the body calls. A path parameter or raw body named like any of them would not
   * compile, so it is refused (task 449 review, Q2).
   */
  private listMethodScopeNames(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { goNamingService, responseTypeService } = this.parts;
    const scope = `method ${resource.resourcePath.join('.')}.${method.name}`;
    const hasResult = responseTypeService.toMethodResultType(method, context) !== null;
    const rawBody = findRawBody(method);
    return [
      ...[
        ...goMethodScopeNames,
        ...(method.pagination === null ? [] : goPagedMethodScopeNames),
      ].map((name) => ({ scope, name, source: 'the method' })),
      ...(hasResult ? [{ scope, name: 'res', source: 'the method' }] : []),
      ...listPathArguments(method).map(({ name, wireName }) => ({
        scope,
        name: goNamingService.toLocalName(name, context.namingContext),
        source: `path parameter ${wireName}`,
      })),
      ...(rawBody === null
        ? []
        : [{ scope, name: goRawBodyArgumentName, source: `raw body ${rawBody.wireName}` }]),
      ...(hasParamsStruct(method, GoSurface.v2)
        ? [{ scope, name: toParamsArgumentName(method), source: 'the params argument' }]
        : []),
    ];
  }

  /**
   * The `$shared` models' names: each type in package `shared`, and again in the root package, which
   * aliases it (`SharedFileService`); the members stay in their own types.
   */
  private listSharedModelNames(context: IGoTypeContext): IGoDeclaredName[] {
    const sharedContext = { ...context, isSharedPackage: true };
    return this.parts.sharedFileService
      .listModels(context)
      .flatMap((definition) => this.listModelNames(definition, sharedContext))
      .flatMap(toSharedModelNames);
  }

  /** A declared model's names, by what it is written as. */
  private listModelNames(definition: IModelDefinition, context: IGoTypeContext): IGoDeclaredName[] {
    const { responseTypeService } = this.parts;
    const kind = responseTypeService.toModelKind(definition, context);
    return kind === GoModelKind.object
      ? this.listObjectModelNames(definition, context)
      : this.parts.responseDeclaredNameService.listNonObjectModelNames(definition, kind, context);
  }

  /** An object model's response struct and params form names, by the sides that use it. */
  private listObjectModelNames(
    definition: IModelDefinition,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { paramStructService, responseDeclaredNameService } = this.parts;
    const { name, wireUse } = definition;
    const responseNames =
      wireUse === ModelWireUse.request
        ? []
        : responseDeclaredNameService.listStructNames(definition, context);
    if (wireUse === ModelWireUse.response) {
      return responseNames;
    }
    const form = paramStructService.buildParamForm(definition, context);
    const formNames = paramStructService.listParamsStructNames(
      form,
      context,
      `model ${name} (its params form)`,
    );
    return [...responseNames, ...markInlineTypeNames(formNames, name)];
  }
}
