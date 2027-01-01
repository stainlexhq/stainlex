import type { ISdkModel } from '@stainlex/sdk-model';

import { toModuleAlias } from '../constants/resource-file-paths.constant.js';
import { toBaseClassName } from '../constants/tree-shaking.constant.js';
import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { ITypeScriptMember } from '../interfaces/i-typescript-member.js';
import type { MethodOwnedTypeService } from './method-owned-type.service.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import type { ResourceTypeDeclarationService } from './resource-type-declaration.service.js';
import type { TypePositionService } from './type-position.service.js';

/**
 * Writes what a resource's file exports under its class name: the `declare namespace` that
 * re-exports the resource's types and each written sub-resource's class and types, and the
 * assignments that set each sub-resource class on the resource class, in the reference SDK's shape
 * (AN `resources/beta/beta.ts`: `Beta.Models = Models;`, then `declare namespace Beta` with
 * `export { Models as Models, type BetaModelInfo as BetaModelInfo, … }`).
 *
 * @remarks
 * - It also names the types a resource's file exports, the one list `src/resources/index.ts`, a
 *   sub-resource directory's `index.ts` and the parent's namespace re-export.
 * - A sub-resource's members alias through the `<Child>API` namespace import the class property
 *   already uses (`export import Cards = CardsAPI.Cards;`, `export type Card = CardsAPI.Card;`), the
 *   form the client namespace takes (ruling OD-56), rather than the reference's named imports: no
 *   name of the child's can clash with one the parent's file declares.
 * - A sub-resource class named like one of the resource's own types is neither set on the resource's
 *   class nor re-exported: the name stays the type's, as hypeman-ts keeps `Instances.SnapshotSchedule`
 *   the model (`src/resources/instances/instances.ts:670,1136-1195`, H-M7 7). The sub-resource's own
 *   types still are, and the class is reached as `client.instances.snapshotSchedule`.
 * - Only direct sub-resources are re-exported; a grandchild is reached through its parent, as
 *   `Beta.Messages.Batches` is in the reference SDK.
 */
export class ResourceNamespaceService {
  /**
   * @param resourceLayoutService - lists the written models and methods.
   * @param resourceTypeDeclarationService - names the types the methods declare.
   * @param methodOwnedTypeService - names the websocket and webhook types.
   * @param typePositionService - names each model's Param form.
   */
  constructor(
    private readonly resourceLayoutService: ResourceLayoutService,
    private readonly resourceTypeDeclarationService: ResourceTypeDeclarationService,
    private readonly methodOwnedTypeService: MethodOwnedTypeService,
    private readonly typePositionService: TypePositionService,
  ) {}

  /**
   * Names the types a written resource's file declares and exports: its models, each with its
   * Param form when it has one, then its methods' types, then those its websocket and webhook
   * methods own.
   *
   * @param location - the resource and where it goes.
   * @param model - the SDK model.
   * @returns the type names, in declaration order.
   */
  listExportedTypeNames(location: IResourceLocation, model: ISdkModel): string[] {
    return [
      ...this.listModelTypeNames(location.names, model),
      ...this.resourceTypeDeclarationService.listMethodTypeNames(
        this.resourceLayoutService.listWrittenMethods(location.resource.methods),
        model,
      ),
      ...this.methodOwnedTypeService.listMethodOwnedTypes(location, model).map(({ name }) => name),
    ];
  }

  /**
   * Names the types a resource name's written models are declared as: each model, then its Param
   * form when it has one (TS-2, OD-64). A models-only file such as `$shared` exports exactly these.
   *
   * @param resourcePath - the resource's name path, for example `['accounts', 'cards']`.
   * @param model - the SDK model.
   * @returns the type names, in declaration order.
   */
  listModelTypeNames(resourcePath: readonly string[], model: ISdkModel): string[] {
    return this.resourceLayoutService
      .listWrittenModels(resourcePath, model)
      .flatMap((definition) => this.typePositionService.listTypeNames(definition, model.models));
  }

  /**
   * Sets each sub-resource's class on the resource's (`Accounts.Cards = CardsAPI.Cards;`), so the
   * value the namespace declares exists at runtime.
   *
   * @param location - the resource.
   * @param children - its written sub-resources.
   * @param model - the SDK model: with `enable_treeshaking` each sub-resource's base class is set
   *   too, right after the class (`Teams.BaseLogo = BaseLogo;`, `teams.ts:446@e335bef`).
   * @returns one assignment per sub-resource class, in order.
   */
  buildSubresourceAssignments(
    location: IResourceLocation,
    children: readonly IResourceLocation[],
    model: ISdkModel,
  ): ITypeScriptDeclaration[] {
    return children.flatMap(({ className }) =>
      this.listChildClassNames(className, location, model).map((childClassName) => ({
        kind: TypeScriptDeclarationKind.assignment,
        name: `${location.className}.${childClassName}`,
        isExported: false,
        docComment: null,
        heritage: null,
        members: [],
        initializer: `${toModuleAlias(className)}.${childClassName}`,
      })),
    );
  }

  /**
   * Names the classes a parent carries for a sub-resource: its class, and with tree shaking its base.
   * One named like a type of the parent's own is left out.
   *
   * @param className - the sub-resource's class.
   * @param parent - the resource that holds the sub-resource.
   * @param model - the SDK model.
   * @returns the class names, in order.
   */
  listChildClassNames(className: string, parent: IResourceLocation, model: ISdkModel): string[] {
    const ownTypeNames = this.listExportedTypeNames(parent, model);
    return [className, ...(model.client.isTreeShakable ? [toBaseClassName(className)] : [])].filter(
      (name) => !ownTypeNames.includes(name),
    );
  }

  /**
   * Declares the namespace that re-exports the resource's types under its class name, so
   * `Accounts.Account` names the same type as `Account`, then each sub-resource with its types, so
   * `Accounts.Cards` is the `Cards` class and `Accounts.Card` its type. No namespace is
   * re-exported: neither a nested-type one nor the `declare namespace` of a spread body's variants
   * (`MethodTypeDeclarationService.buildSpreadParams`), whose type alias of the same name is. A type
   * only its file exports (`listFileOnlyTypeNames`) is left out of both.
   *
   * @param location - the resource.
   * @param typeDeclarations - the types its file declares.
   * @param children - its written sub-resources.
   * @param model - the SDK model, for the sub-resources' types.
   * @returns the namespace declaration.
   */
  buildNamespaceDeclaration(
    location: IResourceLocation,
    typeDeclarations: readonly ITypeScriptDeclaration[],
    children: readonly IResourceLocation[],
    model: ISdkModel,
  ): ITypeScriptDeclaration {
    const fileOnlyTypeNames = this.listFileOnlyTypeNames(location);
    const exported = typeDeclarations
      .filter(
        ({ kind, name }) =>
          kind !== TypeScriptDeclarationKind.typeNamespace &&
          kind !== TypeScriptDeclarationKind.namespace &&
          !fileOnlyTypeNames.includes(name),
      )
      .map(({ name }) => `type ${name} as ${name}`)
      .join(', ');
    return {
      kind: TypeScriptDeclarationKind.namespace,
      name: location.className,
      isExported: true,
      docComment: null,
      heritage: null,
      members: [
        { docComment: null, code: `export { ${exported} };` },
        ...children.map((child) => this.buildSubresourceExports(child, location, model)),
      ],
      initializer: null,
    };
  }

  /** Re-exports one sub-resource: its class (`listChildClassNames`), then each type its file exports. */
  private buildSubresourceExports(
    child: IResourceLocation,
    parent: IResourceLocation,
    model: ISdkModel,
  ): ITypeScriptMember {
    const { className } = child;
    const importName = toModuleAlias(className);
    const fileOnlyTypeNames = this.listFileOnlyTypeNames(child);
    return {
      docComment: null,
      code: [
        ...this.listChildClassNames(className, parent, model).map(
          (childClassName) => `export import ${childClassName} = ${importName}.${childClassName};`,
        ),
        ...this.listExportedTypeNames(child, model)
          .filter((typeName) => !fileOnlyTypeNames.includes(typeName))
          .map((typeName) => `export type ${typeName} = ${importName}.${typeName};`),
      ].join('\n'),
    };
  }

  /**
   * Names the types a resource's file exports that no namespace re-exports: each dual-mode method's
   * `<Base>Base` (`ResourceTypeDeclarationService.listFileOnlyTypeNames`). The reference SDK leaves
   * `MessageCreateParamsBase` out of both its `Messages` and its `Beta` namespace (AN-M2b 10).
   *
   * @param location - the resource.
   * @returns the file-only type names.
   */
  private listFileOnlyTypeNames(location: IResourceLocation): string[] {
    return this.resourceTypeDeclarationService.listFileOnlyTypeNames(
      this.resourceLayoutService.listWrittenMethods(location.resource.methods),
    );
  }
}
