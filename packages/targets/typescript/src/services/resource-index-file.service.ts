import { posix } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { IResourceIndexFileParts } from '../interfaces/i-resource-index-file-parts.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScriptImport } from '../interfaces/i-typescript-import.js';
import type { ITypeScriptSourceFile } from '../interfaces/i-typescript-source-file.js';
import {
  resourceIndexFilePath,
  topLevelFilePath,
} from '../constants/resource-file-paths.constant.js';
import { toBaseClassName } from '../constants/tree-shaking.constant.js';

/**
 * Builds the files that only re-export: `src/resources/index.ts`, and for each resource with
 * sub-resources its directory's `index.ts` and the file of its name beside that directory, in the
 * layout of a Stainless SDK (`resources/messages.ts` is `export * from './messages/index'`); and the
 * root modules that only re-export (`src/error.ts`, `src/resources.ts`, ...).
 */
export class ResourceIndexFileService {
  /**
   * @param parts - say what is written and where, name each resource's method, websocket and
   *   webhook types and each model's Param form, and describe the re-export statements.
   */
  constructor(private readonly parts: IResourceIndexFileParts) {}

  /**
   * Builds `src/resources/index.ts`: one re-export per top-level resource of its class and its
   * types, then one per models-only file of its models, then the client methods' types. A model
   * used on both sides of the wire is re-exported with its Param form (TS-2, OD-64).
   *
   * @param locations - every written resource.
   * @param model - the SDK model.
   * @returns the source file.
   */
  buildResourceIndexFile(
    locations: readonly IResourceLocation[],
    model: ISdkModel,
  ): ITypeScriptSourceFile {
    const { resourceLayoutService } = this.parts;
    const resourceExports = locations
      .filter(({ names }) => names.length === 1)
      .map((location) =>
        this.buildLocationExport(
          resourceIndexFilePath,
          location,
          this.listClassNames(location, model),
          model,
        ),
      );
    const modelOnlyExports = resourceLayoutService
      .listModelOnlyResourcePaths(model)
      .map((resourcePath) =>
        this.buildReExport(
          resourceIndexFilePath,
          resourceLayoutService.toModelOnlyFilePath(resourcePath),
          this.parts.resourceNamespaceService
            .listModelTypeNames(resourcePath, model)
            .map((name) => `type ${name}`),
        ),
      );
    const clientMethods = resourceLayoutService.listWrittenMethods(model.client.methods);
    const fileOnlyTypeNames =
      this.parts.resourceTypeDeclarationService.listFileOnlyTypeNames(clientMethods);
    const topLevelTypeNames = this.parts.resourceTypeDeclarationService
      .listMethodTypeNames(clientMethods, model)
      .filter((name) => !fileOnlyTypeNames.includes(name));
    return {
      path: resourceIndexFilePath,
      imports: [
        ...resourceExports,
        ...modelOnlyExports,
        ...(topLevelTypeNames.length === 0
          ? []
          : [
              this.buildReExport(
                resourceIndexFilePath,
                topLevelFilePath,
                topLevelTypeNames.map((name) => `type ${name}`),
              ),
            ]),
      ],
      declarations: [],
    };
  }

  /**
   * Builds, for each resource with written sub-resources, its directory's `index.ts`, which
   * re-exports its sub-resources and itself, and the file of its name beside the directory, which
   * re-exports that index.
   *
   * @param locations - every written resource.
   * @param model - the SDK model.
   * @returns two files per resource with sub-resources, in resource order.
   */
  buildSubresourceIndexFiles(
    locations: readonly IResourceLocation[],
    model: ISdkModel,
  ): ITypeScriptSourceFile[] {
    return locations
      .filter(({ hasSubresources }) => hasSubresources)
      .flatMap((location) => {
        const directory = posix.dirname(location.filePath);
        const indexPath = `${directory}/index.ts`;
        const children = this.parts.resourceLayoutService.listChildren(location, locations);
        return [
          {
            path: indexPath,
            imports: [
              ...children.map((child) =>
                this.buildLocationExport(
                  indexPath,
                  child,
                  // The index names the resource's own type of that name, as its namespace does.
                  this.parts.resourceNamespaceService.listChildClassNames(
                    child.className,
                    location,
                    model,
                  ),
                  model,
                ),
              ),
              this.buildLocationExport(
                indexPath,
                location,
                this.listClassNames(location, model),
                model,
              ),
            ],
            declarations: [],
          },
          {
            path: `${directory}.ts`,
            imports: [this.buildReExport(`${directory}.ts`, indexPath, [])],
            declarations: [],
          },
        ];
      });
  }

  /**
   * Builds AN's root modules that only re-export, so each `<pkg>/<name>` subpath AN publishes resolves
   * (AN-M2c 6; M2c task 105 derives the `exports` map from the written paths): `src/<name>.ts`, a
   * deprecated `export *` of `./core/<name>`, for `api-promise`, `error`, `resource`, `streaming` and
   * `uploads` (with a pagination scheme `PaginationFileService` writes `src/pagination.ts`, and with none
   * no page module ships at all, as in H and I, H-M7 11); and `src/resources.ts`, an `export *` of
   * `./resources/index` (AN-M2c 13). AN `src/api-promise.ts`, `error.ts`, `pagination.ts`,
   * `resource.ts`, `resources.ts`, `streaming.ts` and `uploads.ts`, read in the installed package.
   *
   * @returns the files, rendered without the generated-file header.
   */
  buildRootModuleFiles(): IOutputFile[] {
    const renderer = this.parts.sourceFileRendererService;
    const coreModuleNames = ['api-promise', 'error', 'resource', 'streaming', 'uploads'];
    const coreReExports = coreModuleNames.map((name) => {
      const { path, content } = renderer.render({
        path: `src/${name}.ts`,
        imports: [this.buildReExport(`src/${name}.ts`, `src/core/${name}.ts`, [])],
        declarations: [],
      });
      return {
        path,
        content: `${renderer.renderDocComment(`@deprecated Import from ./core/${name} instead`)}${content}`,
      };
    });
    return [
      ...coreReExports,
      renderer.render({
        path: 'src/resources.ts',
        imports: [this.buildReExport('src/resources.ts', resourceIndexFilePath, [])],
        declarations: [],
      }),
    ];
  }

  /** Names a resource's class, with its base class under `enable_treeshaking`. */
  private listClassNames({ className }: IResourceLocation, model: ISdkModel): string[] {
    return [className, ...(model.client.isTreeShakable ? [toBaseClassName(className)] : [])];
  }

  /**
   * Re-exports a resource's classes, as the index names them, and its types from
   * the file that declares them, or, for a resource with sub-resources, from its directory's index,
   * which holds theirs too.
   */
  private buildLocationExport(
    fromPath: string,
    location: IResourceLocation,
    classNames: readonly string[],
    model: ISdkModel,
  ): ITypeScriptImport {
    const methods = this.parts.resourceLayoutService.listWrittenMethods(location.resource.methods);
    // `resources/index.ts` leaves out the types only their file exports; a directory index keeps
    // them, UNCONFIRMED: AN's `messages/index.ts` lists `MessageCreateParamsBase`, Beta's does not.
    const isTopIndex = fromPath === resourceIndexFilePath;
    const omittedTypeNames = isTopIndex
      ? this.parts.resourceTypeDeclarationService.listFileOnlyTypeNames(methods)
      : [];
    // A model named like its own resource's class merges with it in the one file, so the class's
    // binding exports both (H `src/resources/index.ts:71`, H-M7 7).
    const typeNames = this.parts.resourceNamespaceService
      .listExportedTypeNames(location, model)
      .filter((name) => !omittedTypeNames.includes(name) && name !== location.className);
    return this.buildReExport(fromPath, location.filePath, [
      ...classNames,
      ...typeNames.map((typeName) => `type ${typeName}`),
    ]);
  }

  /**
   * Re-exports some bindings of one file from another; no bindings is `export * from`.
   */
  private buildReExport(
    fromPath: string,
    toPath: string,
    bindings: readonly string[],
  ): ITypeScriptImport {
    return {
      ...this.parts.sourceFileRendererService.buildNamedImport(
        this.parts.resourceLayoutService.toModuleSpecifier(fromPath, toPath),
        bindings,
      ),
      isReExport: true,
    };
  }
}
