import { availableParallelism } from 'node:os';

import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type ICheckConfigContext,
  type ILanguageProfile,
  type IOutputFile,
  type ITargetCheckCommand,
  type ISdkTargetWriter,
  type ITargetWriterContext,
  TargetReleaseState,
  type ITargetInspection,
  type IToolCommand,
  type IUnwritableShape,
  snippetUnitDirectory,
  TargetCheckStep,
  ToolchainKind,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { isSecuritySelectionWritten } from '../constants/client-credentials-scheme.constant.js';
import { resolveJestWorkerCount } from '../constants/jest-worker-count.constant.js';
import { isQueryStringLibraryShipped } from '../constants/query-string-library.constant.js';
import { readmeCheckTsconfigFileName } from '../constants/readme-check-tsconfig.constant.js';
import { snippetCheckTsconfigFileName } from '../constants/snippet-check-tsconfig.constant.js';
import { topLevelTestFilePath } from '../constants/resource-file-paths.constant.js';
import { reservedTypeNames } from '../constants/reserved-type-names.constant.js';
import { listTypeScriptScriptOutputs } from '../constants/typescript-script-outputs.constant.js';
import {
  typescriptCompilerCommand,
  typescriptTarget,
} from '../constants/typescript-target.constant.js';
import { hasWrittenWebSocketMethod } from '../constants/web-socket-method.constant.js';
import type { IClientNamespaceSource } from '../interfaces/i-client-namespace-source.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScriptDeclarationSource } from '../interfaces/i-typescript-declaration-source.js';
import type { ITypeScriptSourceFile } from '../interfaces/i-typescript-source-file.js';
import type { ITypeScriptWriterParts } from '../interfaces/i-typescript-writer-parts.js';

/**
 * Whether a runtime file ships exactly as written, with no generated-file header and no Prettier
 * pass: a file that is not TypeScript, such as the vendored qs's `LICENSE.md` and `README.md`, which
 * keep the neoqs notice byte for byte as hypeman-ts `22f83f9d` ships it.
 */
const isShippedAsWritten = ({ path }: IOutputFile): boolean => !path.endsWith('.ts');

/**
 * Writes a TypeScript SDK shaped like a Stainless-generated one (lithic-node v0.143.0) from the SDK
 * model alone (F21).
 *
 * @remarks
 * Only the client, the entry point, the resource files, the WebSocket classes (F14), the page
 * classes and the root modules that only re-export (M2c task 118) are generated in `src/`; everything else there is a runtime file copied from `runtime/src/`. The client file starts
 * with the client base template, `runtime/src/client-base.ts`, filled from the SDK model (D71). Each resource also gets an endpoint test file
 * under `tests/api-resources/` (F35), and `tests/` holds the client-core unit tests built from
 * `runtime/tests/` (Gate TS-8, M2c task 125). Every TypeScript file is stamped with the generator
 * version and formatted by Prettier, so the output is the same bytes on every platform and run (P3);
 * a runtime file that is not TypeScript ships as written (`isShippedAsWritten`).
 *
 * The check commands are package bin specifiers, resolved from stainlex's own installation and run
 * with Node, so checking an SDK needs no network and no shell. They run from a directory holding
 * check-only configs that point them at the output (ruling G42), so `tsconfig.json` and Jest's
 * config there are those configs, not the SDK's own.
 *
 * Jest runs `min(4, max(CPUs - 1, 1))` workers (`resolveJestWorkerCount`): each ts-jest worker
 * type-checks the whole SDK, about 830 MB for Cloudflare's 3,400 methods, and Jest's default of one
 * worker per core but one took 11 GB on the benchmark. The cap lowers the count on machines with
 * 6 or more CPUs and never raises it above Jest's default on smaller ones; it changes nothing the
 * SDK ships.
 */
export class TypeScriptWriter implements ISdkTargetWriter {
  readonly releaseState = TargetReleaseState.shipped;

  readonly target = typescriptTarget;

  readonly reservedTypeNames = reservedTypeNames;

  /** {@inheritDoc ITargetWriter.ownedPaths} The SDK writer owns its whole output path. */
  readonly ownedPaths = null;

  readonly checkCommands: readonly ITargetCheckCommand[] = [
    {
      step: TargetCheckStep.lint,
      command: typescriptCompilerCommand,
      toolchain: ToolchainKind.nodePackage,
      args: ['--noEmit', '-p', 'tsconfig.json'],
    },
    {
      step: TargetCheckStep.test,
      command: 'jest/bin/jest.js',
      toolchain: ToolchainKind.nodePackage,
      args: ['--ci', `--maxWorkers=${resolveJestWorkerCount(availableParallelism())}`],
    },
  ];

  /** tsc over the README units, with the check-only `tsconfig.readme.json` (Gate TS-6, OD-61). */
  readonly readmeCheckCommand: IToolCommand = {
    command: typescriptCompilerCommand,
    toolchain: ToolchainKind.nodePackage,
    args: ['--noEmit', '--pretty', 'false', '-p', readmeCheckTsconfigFileName],
  };

  /** tsc over the snippet units, with the check-only `tsconfig.snippets.json` (F36, task 717). */
  readonly snippetCheckCommand: IToolCommand = {
    command: typescriptCompilerCommand,
    toolchain: ToolchainKind.nodePackage,
    args: ['--noEmit', '--pretty', 'false', '-p', snippetCheckTsconfigFileName],
  };

  /**
   * @param parts - the file builders, the renderer and the formatter.
   * @param languageProfile - the TypeScript language profile, built from the same services as
   *   `parts`, so the files beside the source name and place what this writer writes.
   */
  constructor(
    private readonly parts: ITypeScriptWriterParts,
    readonly languageProfile: ILanguageProfile,
  ) {}

  /** {@inheritDoc ITargetWriter.listScriptOutputs} Only the MCP bundle's name differs between SDKs. */
  readonly listScriptOutputs = (model: ISdkModel): readonly string[] =>
    listTypeScriptScriptOutputs(this.parts.mcpNamingService.toBundleFileName(model));

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns `true` only when the config sets `mcp_server` (`typescriptTarget.mcpServer`), whose
   *   docs-search index (M9) is projected from SDKJSON (M8 task 720, D172); an SDK without it needs
   *   none, so its build builds none.
   */
  isSdkJsonNeeded(model: ISdkModel): boolean {
    return (model.typescriptTarget?.mcpServer ?? null) !== null;
  }

  /** {@inheritDoc ITargetWriter.inspect} */
  inspect(model: ISdkModel): ITargetInspection {
    const writtenModel = this.toWrittenModel(model);
    const inspection = this.parts.unwritableShapeFinderService.inspect(writtenModel);
    const mcpWarnings = this.parts.mcpServerWriterService.listWarnings(writtenModel);
    return { ...inspection, warnings: [...inspection.warnings, ...mcpWarnings] };
  }

  /**
   * Lists the shapes of the SDK model this writer cannot write yet: `inspect`'s shapes.
   *
   * @param model - the SDK model.
   * @returns the shapes, in model order, each once.
   */
  findUnwritableShapes(model: ISdkModel): readonly IUnwritableShape[] {
    return this.inspect(model).shapes;
  }

  /**
   * Turns the SDK model into the one the writer writes: the declared models a TypeScript `type_name`
   * renames renamed, then the members excluded from TypeScript omitted.
   */
  private toWrittenModel(model: ISdkModel): ISdkModel {
    return this.parts.memberExclusionService.omitExcludedMembers(
      this.parts.namingOverrideService.applyTypeNameOverrides(model),
    );
  }

  /**
   * Lists the written resources and records their class names for the type scopes, so a `$shared`
   * model of such a name is written `Shared.<name>` rather than imported beside the class (F21).
   *
   * @param model - the written SDK model.
   * @returns the written resources, as `ResourceLayoutService.listWrittenResources` lists them.
   */
  private listWrittenResources(model: ISdkModel): IResourceLocation[] {
    const locations = this.parts.resourceLayoutService.listWrittenResources(model);
    this.parts.typePositionService.recordResourceClassNames(
      model.models,
      new Set(locations.map(({ className }) => className)),
    );
    return locations;
  }

  /**
   * Writes the source the SDK's methods and types are declared in, for its SDKJSON declarations to be
   * read back from (M20 task 1570): what `write` writes, before formatting and without the runtime.
   *
   * @param sdkModel - the SDK model, as `write` takes it.
   * @returns the files, the written resources and the model they are written from; `null` for a
   *   model with a shape `findUnwritableShapes` lists, which is not written.
   */
  buildDeclarationSource(sdkModel: ISdkModel): ITypeScriptDeclarationSource | null {
    if (this.findUnwritableShapes(sdkModel).length > 0) {
      return null;
    }
    const { clientFileService, resourceFileService, sourceFileRendererService } = this.parts;
    const model = this.toWrittenModel(sdkModel);
    const locations = this.listWrittenResources(model);
    const pagesFile = this.parts.paginationFileService.buildPagesFile(model);
    const files = [
      clientFileService.buildClientClassFile(model),
      ...locations.map((location) =>
        resourceFileService.buildResourceFile(location, locations, model),
      ),
      ...resourceFileService.buildModelOnlyFiles(model),
      resourceFileService.buildTopLevelFile(model),
      ...(pagesFile === null ? [] : [pagesFile]),
    ].map((sourceFile) => sourceFileRendererService.render(sourceFile));
    return { model, locations, files };
  }

  /**
   * Writes the SDK's source files.
   *
   * @param sdkModel - the SDK model, with no shape `findUnwritableShapes` lists; the writer writes
   *   it with the declared models a TypeScript `type_name` renames renamed and the members excluded
   *   from TypeScript omitted.
   * @param context - the generator version, stamped into every file's header, and the SDKJSON the MCP
   *   server's docs index is projected from.
   * @returns the generated and runtime files, formatted, then the package files (`package.json`,
   *   the tsconfigs, Jest, the scripts and the CI workflow) as their service writes them: not
   *   formatted, with `settings.file_header` but no generated-file line, and an `exports` map
   *   built from the paths of the files above. The package files are built from `sdkModel` as
   *   given, not the model the source is written from. The MCP server's files come last, only when
   *   the config sets `mcp_server` (F31).
   * @throws UnwritableSdkModelException, as an internal guard, for a model with a shape
   *   `findUnwritableShapes` lists, which core never writes: a shape is refused, never written as
   *   code that compiles and cannot work (P1).
   */
  async write(sdkModel: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]> {
    this.refuseUnwritableModel(sdkModel);
    const model = this.toWrittenModel(sdkModel);
    const {
      clientFileService,
      resourceFileService,
      resourceIndexFileService,
      runtimeFilesService,
      sourceFileRendererService,
    } = this.parts;
    const locations = this.listWrittenResources(model);
    const topLevelFile = resourceFileService.buildTopLevelFile(model);
    const pagesFile = this.parts.paginationFileService.buildPagesFile(model);
    const [clientBaseTemplate, runtimeFiles] = await Promise.all([
      runtimeFilesService.readClientBaseTemplate(),
      this.buildRuntimeFiles(model),
    ]);
    const resourceIndexFile = resourceIndexFileService.buildResourceIndexFile(locations, model);
    const clientFile = this.buildClientFile(model, clientBaseTemplate, {
      resourceIndexFile,
      pagesFile,
    });
    const generatedFiles = [
      clientFileService.buildIndexFile(model),
      ...locations.map((location) =>
        resourceFileService.buildResourceFile(location, locations, model),
      ),
      ...resourceIndexFileService.buildSubresourceIndexFiles(locations, model),
      ...this.buildWebSocketFiles(locations, model),
      ...resourceFileService.buildModelOnlyFiles(model),
      topLevelFile,
      ...(pagesFile === null ? [] : [pagesFile]),
      resourceIndexFile,
    ].map((sourceFile) => sourceFileRendererService.render(sourceFile));
    const clientCoreTestFiles = await this.parts.clientCoreTestFileService.buildTestFiles(model);
    const sourceFiles = await this.formatSourceFiles(model, context, [
      clientFile,
      ...generatedFiles,
      ...resourceIndexFileService.buildRootModuleFiles(),
      ...runtimeFiles.filter((file) => !isShippedAsWritten(file)),
      ...clientCoreTestFiles,
      ...this.buildTestFiles(locations, model),
    ]);
    return [
      ...sourceFiles,
      ...runtimeFiles.filter(isShippedAsWritten),
      ...this.parts.typeScriptPackageFilesService.build(
        sdkModel,
        sourceFiles.map(({ path }) => path),
      ),
      this.parts.surfacePositionService.buildFile(model),
      ...(await this.parts.mcpServerWriterService.write(model, context)),
    ];
  }

  /**
   * Refuses a model with a shape `findUnwritableShapes` lists.
   *
   * @throws UnwritableSdkModelException for the first such shape.
   */
  private refuseUnwritableModel(sdkModel: ISdkModel): void {
    const [unwritableShape] = this.findUnwritableShapes(sdkModel);
    if (unwritableShape !== undefined) {
      throw new UnwritableSdkModelException(
        typescriptTarget,
        unwritableShape.description,
        `listed by findUnwritableShapes (${unwritableShape.owner}); core does not write such a model`,
      );
    }
  }

  /**
   * Stamps every source file with the generated-file header and formats it with Prettier.
   *
   * @param model - the SDK model, as the writer writes it, for `settings.file_header`.
   * @param context - the generator version the header names.
   * @param files - the source, runtime and test files, unformatted.
   * @returns the files, formatted, in the same order.
   */
  private formatSourceFiles(
    model: ISdkModel,
    context: ITargetWriterContext,
    files: readonly IOutputFile[],
  ): Promise<IOutputFile[]> {
    const header = this.parts.fileHeaderService.buildSourceFileHeader(
      model.client.fileHeader,
      context.generatorVersion,
    );
    return Promise.all(
      files.map((file) =>
        this.parts.formatter.format({ path: file.path, content: `${header}${file.content}` }),
      ),
    );
  }

  /** {@inheritDoc ISdkTargetWriter.buildCheckConfigFiles} */
  buildCheckConfigFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[] {
    return this.parts.typeScriptPackageFilesService.buildCheckConfigFiles(model, context);
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildSnippetCheckFiles}
   *
   * @remarks One `snippets/<stem>.ts` per snippet, compiled by `tsconfig.snippets.json`.
   */
  buildSnippetCheckFiles(model: ISdkModel): readonly IOutputFile[] {
    const units = this.parts.snippetCheckUnitService.buildUnits(model).map(({ stem, content }) => ({
      path: `${snippetUnitDirectory}/${stem}.ts`,
      content: `${content}\n`,
    }));
    return units.length === 0
      ? []
      : [...units, this.parts.typeScriptPackageFilesService.buildSnippetCheckConfigFile()];
  }

  /**
   * Builds `src/client.ts`: the filled client base, the client class, then the resource statics and
   * the namespace merged with the class (M2c task 118).
   *
   * @param model - the SDK model, as the writer writes it.
   * @param clientBaseTemplate - the client base template, as read.
   * @param namespaceSource - the written resource index and pages files the namespace names.
   * @returns the client file, unformatted.
   */
  private buildClientFile(
    model: ISdkModel,
    clientBaseTemplate: string,
    namespaceSource: IClientNamespaceSource,
  ): IOutputFile {
    return this.parts.clientFileService.buildClientFile(
      model,
      this.parts.clientBaseTemplateService.buildClientBase(model, clientBaseTemplate),
      this.parts.clientNamespaceService.renderClientNamespace(model, namespaceSource),
    );
  }

  /**
   * Reads the runtime files the SDK ships and fills their templates from the model: the query
   * format (F19), the streaming handlers (F14), the multipart array format (F15) and tree shaking (F21).
   *
   * @param model - the SDK model, as the writer writes it.
   * @returns the runtime files, filled; the WebSocket runtime only for an SDK with a written
   *   websocket method, and the vendored qs only for one with a non-primitive query parameter.
   */
  private async buildRuntimeFiles(model: ISdkModel): Promise<readonly IOutputFile[]> {
    const { runtimeFilesService } = this.parts;
    const runtimeFiles = await runtimeFilesService.readRuntimeFiles(
      model.client.className,
      hasWrittenWebSocketMethod(model),
      model.client.securitySchemes,
      {
        isTreeShakable: model.client.isTreeShakable,
        isPaged: model.paginationSchemes.length > 0,
      },
    );
    const runtimeTemplates = isQueryStringLibraryShipped(model)
      ? await runtimeFilesService.addQueryStringLibrary(runtimeFiles)
      : runtimeFiles;
    const { clientBaseTemplateService } = this.parts;
    const isSecurityOptionSent =
      isSecuritySelectionWritten(model.client) || hasWrittenWebSocketMethod(model);
    return this.parts.multipartFormatFillService.fillUploadsTemplate(
      model,
      this.parts.streamingHandlerFillService.fillStreamingTemplate(
        model,
        clientBaseTemplateService.fillRequestOptions(
          isSecurityOptionSent,
          clientBaseTemplateService.fillQueryFormat(
            model.querySettings,
            clientBaseTemplateService.fillResourceTemplate(
              model.client.isTreeShakable,
              clientBaseTemplateService.fillParseTemplate(
                model.paginationSchemes.length > 0,
                runtimeTemplates,
              ),
            ),
          ),
        ),
      ),
    );
  }

  /**
   * Builds every written resource's WebSocket class files (F14).
   *
   * @param locations - every written resource.
   * @param model - the SDK model, as the writer writes it.
   * @returns the files, in resource order; none for an SDK without a written websocket method.
   */
  private buildWebSocketFiles(
    locations: readonly IResourceLocation[],
    model: ISdkModel,
  ): ITypeScriptSourceFile[] {
    return locations.flatMap((location) =>
      this.parts.webSocketFileService.buildWebSocketFiles(location, model),
    );
  }

  /**
   * Builds the endpoint test files: one per written resource with a written method, so none is
   * empty (P6), then `top-level.test.ts` for the client's own written methods, when it has any.
   */
  private buildTestFiles(locations: readonly IResourceLocation[], model: ISdkModel): IOutputFile[] {
    const { endpointTestFileService, resourceLayoutService } = this.parts;
    const clientMethods = resourceLayoutService.listWrittenMethods(model.client.methods);
    return [
      ...locations.flatMap((location) =>
        location.testFilePath === null
          ? []
          : [
              endpointTestFileService.buildTestFile(
                {
                  path: location.testFilePath,
                  receiver: ['client', ...location.propertyPath].join('.'),
                  title: `resource ${location.resource.name}`,
                  methods: resourceLayoutService.listWrittenMethods(location.resource.methods),
                  treeShakableResource: model.client.isTreeShakable ? location : null,
                },
                model,
              ),
            ],
      ),
      ...(clientMethods.length === 0
        ? []
        : [
            endpointTestFileService.buildTestFile(
              {
                path: topLevelTestFilePath,
                receiver: 'client',
                title: 'top level methods',
                methods: clientMethods,
                treeShakableResource: null,
              },
              model,
            ),
          ]),
    ];
  }
}
