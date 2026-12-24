import { type IModelDefinition, type ISdkModel, ResponseKind } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { hasPerEndpointSecurity } from '../constants/auth-scheme-shapes.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { IResourceClassNames } from '../interfaces/i-resource-class-names.js';
import type { IResourceFileParts } from '../interfaces/i-resource-file-parts.js';
import type { IResourceExportedNames } from '../interfaces/i-resource-exported-names.js';
import type { ISubresourceAccessor } from '../interfaces/i-subresource-accessor.js';

/**
 * Writes the resource modules (`resources/<name>.py`) and `resources/__init__.py`.
 *
 * @remarks
 * The layout is the observed one (`wiki/03-stainless-reference/python-output-observed-v1-2.md`,
 * topic 6; `O resources/agency.py@b90fe1f`, `I resources/embeddings.py@12b6674`):
 * `from __future__ import annotations`, `import httpx`, the relative imports, `__all__` naming the
 * sync and async class, then the sync class (its wrapper properties, then its methods), the async
 * twin, and the four wrapper classes. The methods are `ResourceMethodService`'s and the wrappers
 * `ResourceWrapperService`'s; the import order is the formatter's (the observed isort keys).
 *
 * `resources/__init__.py` imports each top-level resource's classes and lists them in `__all__`, in
 * resource order, six per resource (`I resources/__init__.py:3-75@12b6674`; the module imports are
 * sorted by the formatter). A resource with sub-resources is a package whose `__init__.py` does the
 * same for its non-standalone sub-resources' classes and its own (`buildResourcePackageIndex`), and
 * whose classes reach each sub-resource through a cached property (`ResourceWrapperService`).
 */
export class ResourceFileService {
  /**
   * @param parts - the naming, layout, method, wrapper and import services.
   */
  constructor(private readonly parts: IResourceFileParts) {}

  /**
   * Builds one resource's module.
   *
   * @param model - the SDK model, inside the writer's scope.
   * @param location - the resource, its file and its written sub-resources.
   * @param modelsByName - the written models.
   * @returns the file, unformatted and without its header.
   * @throws UnwritableSdkModelException for a method the writer does not write yet (the scope check
   *   refuses it first).
   */
  buildResourceFile(
    model: ISdkModel,
    location: IPythonResourceLocation,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
  ): IOutputFile {
    const { resource } = location;
    const classNames = this.parts.pythonNamingService.toResourceClassNames(
      resource.name,
      model.casing,
    );
    const methods = this.parts.pythonLayoutService.listWrittenMethods(resource.methods);
    const renderMethods = (isAsync: boolean): IPythonCodeBlock[] =>
      methods.map((method) =>
        this.parts.resourceMethodService.renderMethod(method, {
          modelsByName,
          arrayFormat: model.multipartSettings.arrayFormat,
          isAsync,
          isPerEndpointSecurity: hasPerEndpointSecurity(model.client),
          hasIdempotencyHeader: model.client.idempotencyHeader !== null,
          casing: model.casing,
          resourceHeaders: resource.defaultHeaders,
          typesDirectory: location.typesDirectory,
          streamingHandlers: model.streamingHandlers,
          sortsRequestFields: model.sortsSchemaProperties,
        }),
      );
    const subresources = this.listSubresourceAccessors(model, location);
    const { resourceWrapperService } = this.parts;
    const renderClass = (isAsync: boolean): IPythonCodeBlock =>
      this.renderResourceClass(
        classNames,
        isAsync,
        this.renderPropertyBlocks(model, classNames, subresources, isAsync),
        renderMethods(isAsync),
      );
    const classBlocks = [
      renderClass(false),
      renderClass(true),
      ...resourceWrapperService.renderWrapperClasses(
        location.propertyPath.at(-1) ?? '',
        classNames,
        methods.map(({ name, responseKind }) => ({
          name,
          isBinaryResponse: responseKind === ResponseKind.binary,
        })),
        subresources,
      ),
    ];
    const publicNames = [classNames.sync, classNames.async];
    return {
      path: location.filePath,
      content: this.assembleModule(
        classBlocks,
        publicNames,
        methods.length > 0,
        location.modulePath.slice(0, -1),
      ),
    };
  }

  /**
   * Builds the `__init__.py` of a resource with sub-resources: the six classes of each sub-resource
   * that is not standalone, in config order, then the resource's own six, each imported from its
   * module and listed in `__all__` (`A resources/messages/__init__.py:3-34`,
   * `resources/beta/__init__.py@40155da`). A standalone sub-resource's classes are not re-exported
   * (`I resources/classifications/__init__.py:3-19@12b6674`). Keying the difference on
   * `standalone_api`, as the `types/` layout is keyed (`PythonLayoutService`), is UNCONFIRMED: every
   * I sub-resource is standalone and no A sub-resource is, so no pinned SDK has both kinds (F22 notes).
   *
   * @param model - the SDK model, whose casing names the classes.
   * @param location - a resource with written sub-resources.
   * @returns the file, unformatted and without its header.
   */
  buildResourcePackageIndex(model: ISdkModel, location: IPythonResourceLocation): IOutputFile {
    const exported = [
      ...location.subresources.filter(({ resource }) => !resource.isStandaloneApi),
      location,
    ].map((exportedLocation) => this.toExportedNames(model, exportedLocation));
    return {
      path: this.parts.pythonLayoutService.toModuleFilePath(model, [
        ...location.modulePath.slice(0, -1),
        '__init__',
      ]),
      content: this.renderIndex(exported),
    };
  }

  /** How a resource's module reaches each of its written sub-resources. */
  private listSubresourceAccessors(
    model: ISdkModel,
    location: IPythonResourceLocation,
  ): ISubresourceAccessor[] {
    return location.subresources.map(({ resource, modulePath, propertyPath }) => ({
      propertyName: propertyPath.at(-1) ?? '',
      modulePath: modulePath.join('.'),
      classNames: this.parts.pythonNamingService.toResourceClassNames(resource.name, model.casing),
    }));
  }

  /**
   * Builds `resources/__init__.py`.
   *
   * @param model - the SDK model, whose casing names the classes.
   * @param resources - the written top-level resources, in config order.
   * @returns the file's content, unformatted and without its header.
   */
  buildResourcesIndex(model: ISdkModel, resources: readonly IPythonResourceLocation[]): string {
    return this.renderIndex(resources.map((location) => this.toExportedNames(model, location)));
  }

  /** A resource's six classes, under the module its package imports them from: its Python name. */
  private toExportedNames(
    model: ISdkModel,
    { resource, propertyPath }: IPythonResourceLocation,
  ): IResourceExportedNames {
    return {
      resourceName: propertyPath.at(-1) ?? '',
      names: this.listExportedClassNames(
        this.parts.pythonNamingService.toResourceClassNames(resource.name, model.casing),
      ),
    };
  }

  /** A resources package's index: each module's classes imported, then all of them in `__all__`. */
  private renderIndex(namesByResource: readonly IResourceExportedNames[]): string {
    const publicNames = namesByResource.flatMap(({ names }) => names);
    return [
      ...namesByResource.map(
        ({ resourceName, names }) => `from .${resourceName} import ${names.join(', ')}`,
      ),
      '',
      `__all__ = [${publicNames.map((name) => JSON.stringify(name)).join(', ')}]`,
      '',
    ].join('\n');
  }

  /** The classes a resource module declares, in declaration order. */
  private listExportedClassNames(classNames: IResourceClassNames): string[] {
    return [
      classNames.sync,
      classNames.async,
      classNames.rawResponse,
      classNames.asyncRawResponse,
      classNames.streamingResponse,
      classNames.asyncStreamingResponse,
    ];
  }

  /**
   * The property blocks of one resource class: its sub-resources', then its wrappers', whose
   * docstrings link to `targets.python.production_repo` (task 432-M).
   */
  private renderPropertyBlocks(
    model: ISdkModel,
    classNames: IResourceClassNames,
    subresources: readonly ISubresourceAccessor[],
    isAsync: boolean,
  ): IPythonCodeBlock[] {
    const { resourceWrapperService } = this.parts;
    return [
      resourceWrapperService.renderSubresourceProperties(subresources, isAsync),
      resourceWrapperService.renderWrapperProperties(
        classNames,
        isAsync,
        model.pythonTarget?.repositorySlug ?? null,
      ),
    ];
  }

  /**
   * One resource class: the sub-resource properties and the wrapper properties, each block that has
   * lines, then the methods, each member after a blank line; `pass` when it has none.
   */
  private renderResourceClass(
    classNames: IResourceClassNames,
    isAsync: boolean,
    propertyBlocks: readonly IPythonCodeBlock[],
    methodBlocks: readonly IPythonCodeBlock[],
  ): IPythonCodeBlock {
    const members = [...propertyBlocks.filter(({ lines }) => lines.length > 0), ...methodBlocks];
    const base = isAsync ? pythonImports.asyncApiResource : pythonImports.syncApiResource;
    return {
      lines: [
        `class ${isAsync ? classNames.async : classNames.sync}(${base.name}):`,
        ...(members.length === 0
          ? ['    pass']
          : members.flatMap(({ lines }, index) => [...(index === 0 ? [] : ['']), ...lines])),
      ],
      imports: [base, ...members.flatMap(({ imports }) => imports)],
    };
  }

  /**
   * The module: the imports, written relative to its directory, `__all__`, then each class after
   * two blank lines.
   */
  private assembleModule(
    classBlocks: readonly IPythonCodeBlock[],
    publicNames: readonly string[],
    hasMethods: boolean,
    directory: readonly string[],
  ): string {
    const importLines = this.parts.typesModuleService.renderImports(
      classBlocks.flatMap(({ imports }) => imports),
      directory,
    );
    return [
      'from __future__ import annotations',
      '',
      ...(hasMethods ? ['import httpx', ''] : []),
      ...importLines,
      '',
      `__all__ = [${publicNames.map((name) => JSON.stringify(name)).join(', ')}]`,
      ...classBlocks.flatMap(({ lines }) => ['', '', ...lines]),
      '',
    ].join('\n');
  }
}
