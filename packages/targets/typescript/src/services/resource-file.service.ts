import type { IMethodModel, ISdkModel } from '@stainlex/sdk-model';

import { TypePosition } from '../enums/type-position.enum.js';
import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { IResourceFileParts } from '../interfaces/i-resource-file-parts.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { ITypeScriptImport } from '../interfaces/i-typescript-import.js';
import type { ITypeScriptSourceFile } from '../interfaces/i-typescript-source-file.js';
import {
  paginationFilePath,
  toModuleAlias,
  topLevelFilePath,
} from '../constants/resource-file-paths.constant.js';
import { splitResourceClass } from '../constants/tree-shaking.constant.js';
import { isFileArgumentSent, isFileSent } from '../constants/upload-writing.constant.js';

/** The client file, which imports the types of the methods that sit on the client. */
const clientFilePath = 'src/client.ts';

/**
 * The class name `top-level.ts` is aliased by when it imports itself for a dual-mode client
 * method's mode aliases (`TopLevelAPI`); UNCONFIRMED, no Stainless SDK shows such a method.
 */
const topLevelClassName = 'TopLevel';

/**
 * Builds each written resource's file, the models-only files and `src/resources/top-level.ts`, in
 * the layout of a Stainless SDK (`ResourceLayoutService` places them).
 *
 * @remarks
 * A resource file holds the resource class, then the models the resource declares, then its methods'
 * response types, then their params types, then its websocket method's event and query types (F14) and its
 * webhook-unwrap methods' event unions (F17),
 * then a `declare namespace` re-exporting those types under
 * the class name, and each written sub-resource's class and types, which the class is also given
 * (`Accounts.Cards = CardsAPI.Cards;`), both written by `ResourceNamespaceService`. The class
 * carries one property per written sub-resource
 * (`cards: CardsAPI.Cards = new CardsAPI.Cards(this._client)`) before its methods, and the
 * resource's description and deprecation as its doc comment. An alias method reuses its target's
 * types, so they are declared once, by the target.
 *
 * A model declared by another resource is imported from that resource's file. A resource name with
 * models but no written resource (`$shared`) gets a file of its models alone. A model excluded from
 * TypeScript is not written, and a use of it is refused rather than left dangling. The types of the
 * client's own methods go in `top-level.ts`, which the client imports (UNCONFIRMED, D38: the file
 * name follows Stainless SDKs such as lithic-node, which the wiki does not record).
 */
export class ResourceFileService {
  /**
   * @param parts - the layout, the type declarations (HTTP and websocket or webhook), the method
   *   writers and the renderer.
   */
  constructor(private readonly parts: IResourceFileParts) {}

  /**
   * Builds one written resource's file.
   *
   * @param location - the resource and where it goes.
   * @param locations - every written resource, for its sub-resources' files.
   * @param model - the SDK model, for the models the resource declares or uses.
   * @returns the source file at the location's path.
   */
  buildResourceFile(
    location: IResourceLocation,
    locations: readonly IResourceLocation[],
    model: ISdkModel,
  ): ITypeScriptSourceFile {
    const { filePath, resource } = location;
    const { methodImportService } = this.parts;
    const methods = this.parts.resourceLayoutService.listWrittenMethods(resource.methods);
    const children = this.parts.resourceLayoutService.listChildren(location, locations);
    const typeDeclarations = [
      ...this.parts.resourceTypeDeclarationService.buildModelDeclarations(location.names, model),
      ...this.parts.resourceTypeDeclarationService.buildMethodTypeDeclarations(
        methods,
        model,
        toModuleAlias(location.className),
      ),
      ...this.parts.methodOwnedTypeService.buildMethodOwnedTypeDeclarations(location, model),
    ];
    return {
      path: filePath,
      imports: [
        ...this.parts.webhookMethodService.buildImports(location, model),
        this.parts.methodImportService.importFrom(filePath, 'src/core/resource.ts', [
          'APIResource',
        ]),
        this.parts.methodImportService.importFrom(filePath, 'src/core/api-promise.ts', [
          'APIPromise',
        ]),
        ...methodImportService.buildHeaderImports(filePath, methods, resource.defaultHeaders),
        ...methodImportService.buildErrorImports(filePath, methods, model),
        this.parts.methodImportService.importFrom(filePath, 'src/internal/request-options.ts', [
          'RequestOptions',
        ]),
        ...methodImportService.buildUploadImports(filePath, methods, isFileSent(methods)),
        ...methodImportService.buildStreamImports(filePath, methods),
        ...this.buildPageImports(filePath, methods, model, true),
        ...methodImportService.buildModuleImports(filePath, location.className, children, methods),
        ...this.buildUsedModelImports(location, methods, model),
      ],
      declarations: [
        ...this.buildClassDeclarations(location, children, methods, model),
        ...typeDeclarations,
        ...this.parts.resourceNamespaceService.buildSubresourceAssignments(
          location,
          children,
          model,
        ),
        this.parts.resourceNamespaceService.buildNamespaceDeclaration(
          location,
          typeDeclarations,
          children,
          model,
        ),
      ],
    };
  }

  /**
   * Imports the models a resource's file uses: those its declarations and methods name, and those
   * its websocket and webhook methods own.
   *
   * @param location - the resource and where it goes.
   * @param methods - the resource's written methods.
   * @param model - the SDK model.
   * @returns the model imports, as `buildModelImports` writes them.
   */
  private buildUsedModelImports(
    location: IResourceLocation,
    methods: readonly IMethodModel[],
    model: ISdkModel,
  ): ITypeScriptImport[] {
    const usedModelNames = [
      ...this.parts.resourceTypeDeclarationService.listUsedModelNames(
        location.names,
        methods,
        model,
      ),
      ...this.parts.methodOwnedTypeService.listMethodOwnedModelNames(location, model),
    ];
    return this.buildModelImports(location.filePath, usedModelNames, model);
  }

  /**
   * Builds a file for each resource that declares written models but is no written resource,
   * such as `$shared`: its models alone, at `src/resources/<kebab-name>.ts`.
   *
   * @param model - the SDK model.
   * @returns the files, in the order their first model comes. One whose path a written resource's
   *   file already has is listed by `ResourceLayoutService.listLayoutShapes` first.
   */
  buildModelOnlyFiles(model: ISdkModel): ITypeScriptSourceFile[] {
    return this.parts.resourceLayoutService
      .listModelOnlyResourcePaths(model)
      .map((resourcePath) => {
        const path = this.parts.resourceLayoutService.toModelOnlyFilePath(resourcePath);
        return {
          path,
          imports: this.buildModelImports(
            path,
            this.parts.resourceLayoutService
              .listWrittenModels(resourcePath, model)
              .flatMap((definition) =>
                this.parts.resourceTypeDeclarationService.listDefinitionModelNames(
                  definition,
                  model,
                ),
              ),
            model,
          ),
          declarations: this.parts.resourceTypeDeclarationService.buildModelDeclarations(
            resourcePath,
            model,
          ),
        };
      });
  }

  /**
   * Builds `src/resources/top-level.ts`: the types of the methods that sit on the client.
   *
   * @remarks
   * The file is written even when no client method has a type of its own, empty, as the reference
   * SDK has it (AN-M3 7; UNCONFIRMED whether Stainless always writes it: one data point).
   *
   * @param model - the SDK model.
   * @returns the file; with no declarations when no written client method has a type of its own.
   */
  buildTopLevelFile(model: ISdkModel): ITypeScriptSourceFile {
    const methods = this.parts.resourceLayoutService.listWrittenMethods(model.client.methods);
    const declarations = this.parts.resourceTypeDeclarationService.buildMethodTypeDeclarations(
      methods,
      model,
      toModuleAlias(topLevelClassName),
    );
    if (declarations.length === 0) {
      return { path: topLevelFilePath, imports: [], declarations: [] };
    }
    return {
      path: topLevelFilePath,
      imports: [
        ...(isFileSent(methods)
          ? [this.parts.methodImportService.importUploadable(topLevelFilePath)]
          : []),
        ...this.buildPageClassImports(topLevelFilePath, methods, model),
        ...this.parts.methodImportService.buildModuleImports(
          topLevelFilePath,
          topLevelClassName,
          [],
          methods,
        ),
        ...this.buildModelImports(
          topLevelFilePath,
          this.parts.resourceTypeDeclarationService.listUsedModelNames(null, methods, model),
          model,
        ),
      ],
      declarations,
    };
  }

  /**
   * Imports into `src/client.ts` the types its own methods use: theirs from `top-level.ts`, and the
   * models from the files that declare them.
   *
   * @param model - the SDK model.
   * @returns the import statements, type-only.
   */
  buildClientMethodImports(model: ISdkModel): ITypeScriptImport[] {
    const methods = this.parts.resourceLayoutService.listWrittenMethods(model.client.methods);
    const typeNames = this.parts.resourceTypeDeclarationService.listMethodTypeNames(methods, model);
    const { methodImportService } = this.parts;
    return [
      ...methodImportService.buildHeaderImports(clientFilePath, methods, []),
      ...methodImportService.buildUploadImports(
        clientFilePath,
        methods,
        isFileArgumentSent(methods),
      ),
      ...methodImportService.buildStreamImports(clientFilePath, methods),
      ...this.buildPageImports(clientFilePath, methods, model, false),
      ...(typeNames.length === 0
        ? []
        : [
            {
              ...this.parts.methodImportService.importFrom(
                clientFilePath,
                topLevelFilePath,
                typeNames,
              ),
              isTypeOnly: true,
            },
          ]),
      ...this.buildModelImports(
        clientFilePath,
        this.parts.resourceTypeDeclarationService.listUsedModelNames(null, methods, model),
        model,
      ),
    ];
  }

  /**
   * Imports, as types, the page classes the page aliases of a file name and the page params its
   * params types extend (F13): `top-level.ts` has no class that calls them, so it needs only the
   * types. None when no method has an alias or page params.
   */
  private buildPageClassImports(
    fromPath: string,
    methods: readonly IMethodModel[],
    model: ISdkModel,
  ): ITypeScriptImport[] {
    const pageClassNames = [
      ...this.parts.resourceMethodService.listPageClassNames(
        methods.filter(({ pagination }) => pagination?.hasPageAlias === true),
        model,
      ),
      ...this.parts.pageParamsService.listPageParamsNames(methods, model),
    ];
    return pageClassNames.length === 0
      ? []
      : [
          {
            ...this.parts.methodImportService.importFrom(
              fromPath,
              paginationFilePath,
              pageClassNames,
            ),
            isTypeOnly: true,
          },
        ];
  }

  /**
   * Imports what paginated methods return (F13): `PagePromise` from the runtime, and their page
   * classes from `src/pagination.ts`, beside, when the file declares the methods' params types,
   * the page params they extend, as types. None when no method of the file is paginated.
   */
  private buildPageImports(
    fromPath: string,
    methods: readonly IMethodModel[],
    model: ISdkModel,
    isParamsDeclared: boolean,
  ): ITypeScriptImport[] {
    const pageParamsNames = isParamsDeclared
      ? this.parts.pageParamsService.listPageParamsNames(methods, model)
      : [];
    const pageClassNames = this.parts.resourceMethodService.listPageClassNames(methods, model);
    return pageClassNames.length === 0
      ? []
      : [
          this.parts.methodImportService.importFrom(fromPath, 'src/core/pagination.ts', [
            'PagePromise',
          ]),
          this.parts.methodImportService.importFrom(fromPath, paginationFilePath, [
            ...pageClassNames,
            ...pageParamsNames.map((name) => `type ${name}`),
          ]),
        ];
  }

  /**
   * Imports, by name, every used model another file declares. A `$shared` model the writer names
   * `Shared.<name>` (`TypePositionService.qualifyModelName`) is reached through the shared file's
   * namespace instead (`MethodImportService.importSharedNamespace`). A use of a model TypeScript
   * does not write is listed by the unwritable-shape finder first.
   */
  private buildModelImports(
    fromPath: string,
    usedModelNames: readonly string[],
    model: ISdkModel,
  ): ITypeScriptImport[] {
    const { sharedNamespaceModelNames } = this.parts.typePositionService.buildScope(
      TypePosition.response,
      model.models,
    );
    const importedByFile = new Map<string, Set<string>>();
    for (const modelName of usedModelNames) {
      const definition = this.parts.typePositionService.findModel(modelName, model.models);
      const modelPath =
        definition === undefined
          ? fromPath
          : this.parts.resourceLayoutService.resolveModelFilePath(definition.resourcePath, model);
      if (modelPath !== fromPath && !sharedNamespaceModelNames.has(modelName)) {
        importedByFile.set(modelPath, (importedByFile.get(modelPath) ?? new Set()).add(modelName));
      }
    }
    return [
      ...(usedModelNames.some((name) => sharedNamespaceModelNames.has(name))
        ? [this.parts.methodImportService.importSharedNamespace(fromPath, model)]
        : []),
      ...[...importedByFile].map(([modelPath, names]) => ({
        ...this.parts.methodImportService.importFrom(fromPath, modelPath, [...names]),
        isTypeOnly: true,
      })),
    ];
  }

  /**
   * Declares the resource class: one property per written sub-resource, then one method member per
   * written SDK method, then one per written webhook-unwrap method. With `enable_treeshaking` it is
   * two declarations, a base class and the class that extends it (`splitResourceClass`).
   */
  private buildClassDeclarations(
    location: IResourceLocation,
    children: readonly IResourceLocation[],
    methods: readonly IMethodModel[],
    model: ISdkModel,
  ): ITypeScriptDeclaration[] {
    const { resource } = location;
    const declaration: ITypeScriptDeclaration = {
      kind: TypeScriptDeclarationKind.class,
      name: location.className,
      isExported: true,
      docComment: this.parts.sourceFileRendererService.buildDocComment(
        resource.description,
        resource.deprecation,
      ),
      heritage: 'APIResource',
      members: [
        ...children.map(({ className, propertyPath, resource: child }) => ({
          docComment: this.parts.sourceFileRendererService.buildDocComment(null, child.deprecation),
          code: `${propertyPath.at(-1) ?? ''}: ${className}API.${className} = new ${className}API.${className}(this._client);`,
        })),
        ...methods.map((method) =>
          this.parts.resourceMethodService.buildMethodMember(
            {
              path: location.names.join('.'),
              clientReference: 'this._client',
              defaultHeaders: resource.defaultHeaders,
            },
            method,
            model,
          ),
        ),
        ...this.parts.webhookMethodService.buildMethodMembers(location, model),
      ],
      initializer: null,
    };
    return model.client.isTreeShakable
      ? splitResourceClass(declaration, location, children.length)
      : [declaration];
  }
}
