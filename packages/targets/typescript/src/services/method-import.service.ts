import {
  type IHeaderEntryModel,
  type IMethodModel,
  isHeaderSentByMethod,
  type ISdkModel,
  RequestEncoding,
} from '@stainlex/sdk-model';

import { resolveAcceptMediaType } from '../constants/accept-media-type.constant.js';
import { resolveContentTypeMediaType } from '../constants/content-type-media-type.constant.js';
import { hasModeAliases } from '../constants/params-argument.constant.js';
import { findPathTransportOption } from '../constants/path-transport.constant.js';
import { toModuleAlias } from '../constants/resource-file-paths.constant.js';
import { isStreamReturned } from '../constants/streaming-method.constant.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScriptImport } from '../interfaces/i-typescript-import.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import type { SourceFileRendererService } from './source-file-renderer.service.js';
import type { TypePositionService } from './type-position.service.js';

/**
 * Imports the runtime helpers a file's HTTP methods call, for a resource file and for
 * `src/client.ts`: `buildHeaders`, the error classes, what a non-JSON body is sent with (F15) and
 * what a stream is read with (F14); and the models other files declare. Each import is written only
 * when the file needs it.
 * Unconfirmed name.
 */
export class MethodImportService {
  /**
   * @param sourceFileRendererService - describes the import statements.
   * @param resourceLayoutService - writes the import specifiers and places each model's file.
   * @param typePositionService - finds a used model, and the namespace it is named through.
   */
  constructor(
    private readonly sourceFileRendererService: SourceFileRendererService,
    private readonly resourceLayoutService: ResourceLayoutService,
    private readonly typePositionService: TypePositionService,
  ) {}

  /**
   * Imports `buildHeaders` from the runtime when a method of the file sends a header: an `Accept` of
   * its own (`resolveAcceptMediaType`: erratum 40-R2, T12), a `Content-Type` of its own
   * (`resolveContentTypeMediaType`), a header parameter (F19) or its resource's default headers
   * (F10, M2a task 27), which it merges under the caller's headers; none otherwise.
   *
   * @param fromPath - the importing file's path.
   * @param methods - the file's written methods.
   * @param resourceHeaders - the headers the file's resource sends; empty for the client file.
   * @returns the import, or none.
   */
  buildHeaderImports(
    fromPath: string,
    methods: readonly IMethodModel[],
    resourceHeaders: readonly IHeaderEntryModel[],
  ): ITypeScriptImport[] {
    const isResourceHeaderSent = resourceHeaders.length > 0 && methods.length > 0;
    return isResourceHeaderSent ||
      methods.some(
        (method) =>
          resolveAcceptMediaType(method) !== null ||
          resolveContentTypeMediaType(method) !== null ||
          method.parameters.some(isHeaderSentByMethod),
      )
      ? [this.importFrom(fromPath, 'src/internal/headers.ts', ['buildHeaders'])]
      : [];
  }

  /**
   * Imports what the file's methods need to send a non-JSON body (F15): `Uploadable` when the file
   * names it, `multipartFormRequestOptions` for a multipart body, and `stringifyQuery` with the SDK's
   * `queryFormat` for a form-urlencoded body; none otherwise.
   *
   * @param fromPath - the importing file.
   * @param methods - the file's written methods.
   * @param isUploadableNamed - whether the file writes a file type: any file parameter for a resource
   *   file, which declares its params types too (`isFileSent`); only a positional one for
   *   `src/client.ts`, whose params types live in `top-level.ts` (`isFileArgumentSent`).
   * @returns the import statements.
   */
  buildUploadImports(
    fromPath: string,
    methods: readonly IMethodModel[],
    isUploadableNamed: boolean,
  ): ITypeScriptImport[] {
    const isEncodedAs = (encoding: RequestEncoding): boolean =>
      methods.some(({ requestEncoding }) => requestEncoding === encoding);
    return [
      ...(isUploadableNamed ? [this.importUploadable(fromPath)] : []),
      ...(isEncodedAs(RequestEncoding.multipart)
        ? [this.importFrom(fromPath, 'src/internal/uploads.ts', ['multipartFormRequestOptions'])]
        : []),
      ...(isEncodedAs(RequestEncoding.formUrlEncoded)
        ? [
            this.importFrom(fromPath, 'src/internal/utils/query.ts', [
              'queryFormat',
              'stringifyQuery',
            ]),
          ]
        : []),
    ];
  }

  /**
   * Imports what the file's streaming methods return (F14): `Stream`, and `JSONLDecoder` for a JSON
   * Lines response with no block (MB-1); none otherwise.
   */
  buildStreamImports(fromPath: string, methods: readonly IMethodModel[]): ITypeScriptImport[] {
    return [
      ...(isStreamReturned(methods, false)
        ? [this.importFrom(fromPath, 'src/core/streaming.ts', ['Stream'])]
        : []),
      ...(isStreamReturned(methods, true)
        ? [this.importFrom(fromPath, 'src/internal/decoders/jsonl.ts', ['JSONLDecoder'])]
        : []),
    ];
  }

  /**
   * Imports resource modules as namespaces, each named by `toModuleAlias`: every child resource's
   * file (`* as BatchesAPI from './messages/batches'`), then the file itself when one of its methods
   * re-declares its mode types through it, as AN's `messages.ts` imports
   * `* as MessagesAPI from './messages'` (AN-M2b 10).
   *
   * @param filePath - the importing file.
   * @param className - the file's resource class name, or `TopLevel` for `top-level.ts`.
   * @param children - the resource's written sub-resources; none for `top-level.ts`.
   * @param methods - the file's written methods.
   * @returns the imports; the self import only when a method is dual-mode (`hasModeAliases`).
   */
  buildModuleImports(
    filePath: string,
    className: string,
    children: readonly IResourceLocation[],
    methods: readonly IMethodModel[],
  ): ITypeScriptImport[] {
    return [
      ...children.map((child) => this.importModule(filePath, child.filePath, child.className)),
      ...(methods.some(hasModeAliases) ? [this.importModule(filePath, filePath, className)] : []),
    ];
  }

  /** Imports one resource module as the namespace `toModuleAlias` names. */
  private importModule(fromPath: string, toPath: string, className: string): ITypeScriptImport {
    return this.sourceFileRendererService.buildNamespaceImport(
      this.resourceLayoutService.toModuleSpecifier(fromPath, toPath),
      toModuleAlias(className),
    );
  }

  /**
   * Imports, by name, every used model another file declares. A model named through its module's
   * namespace (`TypePositionService.qualifyModelName`) is reached through that namespace instead
   * (`importModelNamespace`). A use of a model TypeScript
   * does not write is listed by the unwritable-shape finder first.
   *
   * @param fromPath - the importing file.
   * @param usedModelNames - the models its declarations and methods name, possibly repeated.
   * @param model - the SDK model.
   * @returns the import statements, the namespaces first.
   */
  buildModelImports(
    fromPath: string,
    usedModelNames: readonly string[],
    model: ISdkModel,
  ): ITypeScriptImport[] {
    const modelNamespaces = this.typePositionService.mapModelNamespaces(model.models);
    const pathsByNamespace = new Map<string, string>();
    const importedByFile = new Map<string, Set<string>>();
    for (const modelName of usedModelNames) {
      const definition = this.typePositionService.findModel(modelName, model.models);
      const modelPath =
        definition === undefined
          ? fromPath
          : this.resourceLayoutService.resolveModelFilePath(definition.resourcePath, model);
      const namespace = modelNamespaces.get(modelName);
      if (namespace !== undefined) {
        pathsByNamespace.set(namespace, modelPath);
      } else if (modelPath !== fromPath) {
        importedByFile.set(modelPath, (importedByFile.get(modelPath) ?? new Set()).add(modelName));
      }
    }
    return [
      ...[...pathsByNamespace].map(([namespace, modelPath]) =>
        this.importModelNamespace(fromPath, modelPath, namespace),
      ),
      ...[...importedByFile].map(([modelPath, names]) => ({
        ...this.importFrom(fromPath, modelPath, [...names]),
        isTypeOnly: true,
      })),
    ];
  }

  /**
   * Imports the file that declares a model as the namespace the model is named through, when it is
   * named like a written resource class: `Shared` for the `$shared` models file (F21; U-54), as
   * grid-js-sdk-417cbde7 `src/resources/beneficial-owners.ts:4` imports it, or a resource's file as
   * `<Resource>API` (H-M7 7).
   *
   * @param fromPath - the importing file; the declaring file imports itself, as grid-js-sdk-417cbde7
   *   `src/resources/shared.ts:3` does.
   * @param modelPath - the file that declares the model.
   * @param namespace - the namespace (`mapModelNamespaces`).
   * @returns the import statement.
   */
  private importModelNamespace(
    fromPath: string,
    modelPath: string,
    namespace: string,
  ): ITypeScriptImport {
    return this.sourceFileRendererService.buildNamespaceImport(
      this.resourceLayoutService.toModuleSpecifier(fromPath, modelPath),
      namespace,
    );
  }

  /** Imports the runtime's `Uploadable` type, which a file parameter is written as (F15). */
  importUploadable(fromPath: string): ITypeScriptImport {
    return this.importFrom(fromPath, 'src/core/uploads.ts', ['type Uploadable']);
  }

  /**
   * Imports the error classes as `Errors` when a method of the file checks a path parameter a client
   * option fills, which throws `<Client>Error` when neither the call nor the option gives it (F10
   * contract 6). The client file's own methods use the template's `Errors` import.
   */
  buildErrorImports(
    fromPath: string,
    methods: readonly IMethodModel[],
    model: ISdkModel,
  ): ITypeScriptImport[] {
    const isErrorThrown = methods.some(({ parameters }) =>
      parameters.some(
        (parameter) => findPathTransportOption(parameter, model.client) !== undefined,
      ),
    );
    return isErrorThrown
      ? [
          this.sourceFileRendererService.buildNamespaceImport(
            this.resourceLayoutService.toModuleSpecifier(fromPath, 'src/core/error.ts'),
            'Errors',
          ),
        ]
      : [];
  }

  /**
   * Imports named bindings of one generated file into another. Public so the resource file writer
   * imports through the same helper, rather than keeping a copy of it (integration review finding 5).
   *
   * @param fromPath - the importing file.
   * @param toPath - the imported file.
   * @param namedBindings - the bindings, each optionally `type`-prefixed.
   * @returns the import statement.
   */
  importFrom(
    fromPath: string,
    toPath: string,
    namedBindings: readonly string[],
  ): ITypeScriptImport {
    return this.sourceFileRendererService.buildNamedImport(
      this.resourceLayoutService.toModuleSpecifier(fromPath, toPath),
      namedBindings,
    );
  }
}
