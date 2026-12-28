import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import {
  buildSourceFileHeader,
  type ICheckConfigContext,
  type IFormatter,
  type ILanguageProfile,
  type IOutputFile,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ISdkTargetWriter,
  type ITargetWriterContext,
  type IToolCommand,
  snippetUnitDirectory,
  TargetReleaseState,
  ToolchainKind,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { hasPerEndpointSecurity } from '../constants/auth-scheme-shapes.constant.js';
import {
  buildSnippetCheckPyrightConfig,
  snippetCheckPyrightConfigFileName,
} from '../constants/snippet-check-pyright-config.constant.js';
import { pythonCheckCommands } from '../constants/python-check-commands.constant.js';
import { pythonScriptOutputs } from '../constants/python-script-outputs.constant.js';
import { reservedTypeNames } from '../constants/python-keywords.constant.js';
import { hasJsonLinesMethod } from '../constants/runtime-templates.constant.js';
import { pythonCommentMarker, pythonTarget } from '../constants/python-target.constant.js';
import type { ISdkTestFiles } from '../interfaces/i-sdk-test-files.js';
import type { IPythonDeclarationSource } from '../interfaces/i-python-declaration-source.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { IPythonWriterParts } from '../interfaces/i-python-writer-parts.js';

/** The suffix of a Python source file: what is formatted and given the generated-file header. */
const pythonSourceSuffix = '.py';

/**
 * Writes the Python walking skeleton (M4 task 325): a synchronous client for the subset of the SDK
 * model `PythonUnwritableShapeFinder` admits, shaped like a Stainless Python SDK (F22).
 *
 * @remarks
 * - The output is `pyproject.toml`, the tooling files beside it (`.python-version`, `Brewfile` and, in
 *   the Rye form, `noxfile.py`), `scripts/` with `.github/workflows/ci.yml` (task 420) and `src/<package_name>/`: the generated modules, the bannered
 *   templates and the bannerless runtime core (see the services' remarks for each file's evidence).
 *   The runtime core includes `_response.py` and `_streaming.py`, whose slots are filled from the
 *   SDK model, and `_decoders/jsonl.py` when a JSON Lines method is written.
 * - Every generated Python file starts with `settings.file_header`, then
 *   `# File generated from our OpenAPI spec by stainlex <version>.`: the observed first line
 *   (`I _client.py:1@12b6674`) with stainlex as the generator, as the TypeScript writer writes it.
 *   The runtime core carries no header, as in the observed SDKs (tier 2).
 * - Every Python file is formatted by ruff (`RuffFormatter`, task 321), so the output is the same
 *   bytes on every platform and run (P3).
 * - It is `shipped` (ruling ON-22, task 520-P, 2026-12-05): `build`, `lint` and `watch` write an enabled
 *   `targets.python`, as well as `stainlex conformance --target python`. It was `preview` until the M5a
 *   gate (the Python lane proof) and F22 acceptance 5 (task 427) were met.
 * - Its check commands are `pyright` and `mypy .`, then `pytest` against the shipped mock server
 *   (`pythonCheckCommands`, M18 task 1350): a build runs them in the Python check environment core
 *   prepares when uv is found, and otherwise writes the SDK with one `Toolchain/NotFound` Warning.
 */
export class PythonWriter implements ISdkTargetWriter {
  readonly releaseState = TargetReleaseState.shipped;

  readonly target = pythonTarget;

  /** The PascalCase keywords (`None`, `True`, `False`). */
  readonly reservedTypeNames = reservedTypeNames;

  /** {@inheritDoc ITargetWriter.ownedPaths} The SDK writer owns its whole output path. */
  readonly ownedPaths = null;

  /** No README check yet: the README block check is TypeScript-shaped (M5 task 423). */
  readonly readmeCheckCommand: IToolCommand | null = null;

  /** pyright over the snippet units, with the check-only `pyrightconfig.json` (F36, task 717). */
  readonly snippetCheckCommand: IToolCommand | null = {
    command: 'pyright',
    toolchain: ToolchainKind.pyright,
    args: ['-p', snippetCheckPyrightConfigFileName],
  };

  /**
   * @param parts - the layout, the scope check, the file builders, the runtime and the formatter.
   * @param languageProfile - the Python language profile, built from the same layout.
   * @param formatter - formats every Python file.
   */
  constructor(
    private readonly parts: IPythonWriterParts,
    readonly languageProfile: ILanguageProfile,
    private readonly formatter: IFormatter,
  ) {}

  /** {@inheritDoc ITargetWriter.resolveCheckCommands} The same for every model. */
  resolveCheckCommands(): readonly ITargetCheckCommand[] {
    return pythonCheckCommands;
  }

  /**
   * No check-only configs: the check commands run in the SDK itself, under its own `pyproject.toml`.
   *
   * @returns none.
   */
  buildCheckConfigFiles(): readonly IOutputFile[] {
    return [];
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildSnippetCheckFiles}
   *
   * @remarks One `snippets/<stem>.py` per snippet, and the pyright config that finds the SDK.
   */
  buildSnippetCheckFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[] {
    const units = this.parts.snippetCheckUnitService.buildUnits(model).map(({ stem, content }) => ({
      path: `${snippetUnitDirectory}/${stem}.py`,
      content: `${content}\n`,
    }));
    return units.length === 0
      ? []
      : [
          ...units,
          {
            path: snippetCheckPyrightConfigFileName,
            content: buildSnippetCheckPyrightConfig(join(context.sdkPath, 'src')),
          },
        ];
  }

  /** {@inheritDoc ITargetWriter.listScriptOutputs} The same for every SDK. */
  listScriptOutputs(): readonly string[] {
    return pythonScriptOutputs;
  }

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns `false`: the Python SDK reads no SDKJSON.
   */
  isSdkJsonNeeded(): boolean {
    return false;
  }

  /** {@inheritDoc ITargetWriter.inspect} */
  inspect(model: ISdkModel): ITargetInspection {
    return this.inspectWritten(this.toWrittenModel(model));
  }

  /**
   * The model the writer writes: the one a `python` `type_name` has renamed, its type names
   * respelled as Python writes them. Its fields come in Stainless's order from the SDK model
   * (`applySchemaPropertyOrder`, F7).
   */
  private toWrittenModel(model: ISdkModel): ISdkModel {
    return this.parts.pythonNamingOverrideService.applyNamingOverrides(model);
  }

  /**
   * Inspects the model the writer writes: the one a `python` `type_name` has renamed, its type
   * names respelled as Python writes them.
   */
  private inspectWritten(model: ISdkModel): ITargetInspection {
    const inspection = this.parts.pythonUnwritableShapeFinder.inspect(model);
    if (inspection.shapes.length > 0) {
      return inspection;
    }
    const testWarnings = this.parts.pythonTestFileService.listOmissionWarnings(model);
    return { ...inspection, warnings: [...inspection.warnings, ...testWarnings] };
  }

  /**
   * Writes the source the SDK's methods and types are declared in, for its SDKJSON declarations to be
   * read back from (M20 task 1570): what `write` writes, before formatting and without the runtime.
   *
   * @param sdkModel - the SDK model, as `write` takes it.
   * @returns the resource and type modules, the written resources and the model they are written
   *   from; `null` for a model with a shape `inspect` lists, which is not written.
   */
  buildDeclarationSource(sdkModel: ISdkModel): IPythonDeclarationSource | null {
    const model = this.toWrittenModel(sdkModel);
    const { pythonLayoutService, pythonUnwritableShapeFinder, modelFileService } = this.parts;
    if (pythonUnwritableShapeFinder.inspect(model).shapes.length > 0) {
      return null;
    }
    const locations = pythonLayoutService.listWrittenResources(model);
    const modelsByName = modelFileService.mapModelsByName(model);
    return {
      model,
      locations,
      files: [
        ...locations.map((location) =>
          this.parts.resourceFileService.buildResourceFile(model, location, modelsByName),
        ),
        ...this.buildTypeModules(model).map(({ modulePath, content }) => ({
          path: pythonLayoutService.toModuleFilePath(model, modulePath),
          content,
        })),
      ],
    };
  }

  /**
   * Writes the SDK's files.
   *
   * @param sdkModel - the SDK model, with no shape `inspect` lists; the writer writes it with the
   *   declared models a `python` `type_name` renames renamed and its type names respelled as Python
   *   writes them.
   * @param context - the generator version, stamped into every generated file's header.
   * @returns the files, formatted.
   * @throws UnwritableSdkModelException, as an internal guard, for a model with a shape `inspect`
   *   lists, which core never writes.
   */
  async write(sdkModel: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]> {
    const model = this.toWrittenModel(sdkModel);
    const [unwritableShape] = this.inspectWritten(model).shapes;
    if (unwritableShape !== undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        unwritableShape.description,
        `listed by inspect (${unwritableShape.owner}); core does not write such a model`,
      );
    }
    const { pythonLayoutService, runtimeFilesService, runtimeTemplateService } = this.parts;
    const packageName = pythonLayoutService.requirePackageName(model);
    const isJsonLinesWritten = hasJsonLinesMethod(pythonLayoutService.listWrittenResources(model));
    const [coreFiles, templateFiles, jsonLinesFiles, oauthFiles, testFiles] = await Promise.all([
      runtimeFilesService.readRuntimeFiles(packageName, model.client.environmentVariablePrefix),
      runtimeFilesService.readTemplateFiles(packageName, model.client.className),
      isJsonLinesWritten ? runtimeFilesService.readJsonLinesFiles(packageName) : [],
      this.parts.clientSecurityService.hasTokenManager(model.client)
        ? runtimeFilesService.readOAuthFiles(packageName, model.client.className)
        : [],
      this.buildTestFiles(model, packageName),
    ]);
    const runtimeFiles = [
      ...coreFiles,
      ...runtimeTemplateService.fillTemplates(
        [...templateFiles.slotted, ...jsonLinesFiles],
        model.streamingHandlers,
        isJsonLinesWritten,
        hasPerEndpointSecurity(model.client),
      ),
      ...testFiles.bannerless,
    ];
    const header = buildSourceFileHeader(
      model.client.fileHeader,
      context.generatorVersion,
      pythonCommentMarker,
    );
    const typeModules = this.buildTypeModules(model);
    const generatedFiles = [
      ...templateFiles.bannered,
      ...oauthFiles,
      ...this.buildGeneratedFiles(model, typeModules),
      ...testFiles.bannered,
    ].map((file) => ({
      path: file.path,
      content: `${header}${file.content}`,
    }));
    return Promise.all(
      [...generatedFiles, ...runtimeFiles].map((file) =>
        file.path.endsWith(pythonSourceSuffix)
          ? this.formatter.format(file)
          : Promise.resolve(file),
      ),
    ).then((files) => [...files, ...this.buildUnformattedFiles(model, typeModules)]);
  }

  /**
   * The files written as they are built, with no header and no formatting: `pyproject.toml`, the
   * repository tooling, the scripts and the surface-positions sidecar.
   */
  private buildUnformattedFiles(
    model: ISdkModel,
    typeModules: readonly IPythonTypeModule[],
  ): IOutputFile[] {
    return [
      this.parts.pyprojectFileService.buildPyproject(model),
      this.parts.pyprojectFileService.buildDevLock(model),
      ...this.parts.repositoryToolingFileService.buildToolingFiles(model),
      ...this.parts.pythonScriptsService.buildScriptFiles(model),
      this.parts.pythonSurfacePositionService.buildFile(model, typeModules),
    ];
  }

  /**
   * The SDK's test suite (task 421): its templates read, then filled and joined by the resource tests.
   */
  private async buildTestFiles(model: ISdkModel, packageName: string): Promise<ISdkTestFiles> {
    const { client } = model;
    const templates = await this.parts.runtimeFilesService.readTestFiles(
      packageName,
      client.className,
      client.environmentVariablePrefix,
    );
    return this.parts.pythonTestFileService.buildTestFiles(model, templates);
  }

  /**
   * The `types/` package's modules: the models and their params twins, the methods' params types,
   * the methods' response types and the webhook event types.
   */
  private buildTypeModules(model: ISdkModel): IPythonTypeModule[] {
    const { pythonLayoutService, modelFileService, paramsFileService, webhookFileService } =
      this.parts;
    const resources = pythonLayoutService.listWrittenResources(model);
    const modelsByName = modelFileService.mapModelsByName(model);
    return [
      ...modelFileService.buildModelModules(model),
      ...paramsFileService.buildParamsModules(resources, {
        modelsByName,
        casing: model.casing,
        sortsRequestFields: model.sortsSchemaProperties,
      }),
      ...modelFileService.buildResponseModules(resources, modelsByName, model.casing),
      ...pythonLayoutService
        .listWebhookResources(model)
        .flatMap((location) =>
          webhookFileService.buildEventModules(location, modelsByName, model.casing),
        ),
    ];
  }

  /**
   * The generated Python modules: the client, the package files, the resources, and the `types/`
   * package (its modules, built by `buildTypeModules`, and the index files).
   */
  private buildGeneratedFiles(
    model: ISdkModel,
    typeModules: readonly IPythonTypeModule[],
  ): IOutputFile[] {
    const {
      pythonLayoutService,
      clientFileService,
      packageFileService,
      resourceFileService,
      modelFileService,
      paginationFileService,
      typesIndexService,
      webhookFileService,
    } = this.parts;
    const webhookResources = pythonLayoutService.listWebhookResources(model);
    const resources = pythonLayoutService.listWrittenResources(model);
    const topLevelResources = resources.filter(({ names }) => names.length === 1);
    const modelsByName = modelFileService.mapModelsByName(model);
    const paginationFile = paginationFileService.buildPaginationFile(model);
    return [
      clientFileService.buildClientFile(model, topLevelResources),
      ...packageFileService.buildPackageFiles(model),
      ...resources.map((location) =>
        resourceFileService.buildResourceFile(model, location, modelsByName),
      ),
      ...resources
        .filter(({ subresources }) => subresources.length > 0)
        .map((location) => resourceFileService.buildResourcePackageIndex(model, location)),
      ...webhookResources.map((location) => webhookFileService.buildWebhooksFile(model, location)),
      {
        path: pythonLayoutService.toModuleFilePath(model, ['resources', '__init__']),
        content: resourceFileService.buildResourcesIndex(model, topLevelResources),
      },
      ...typeModules.map(({ modulePath, content }) => ({
        path: pythonLayoutService.toModuleFilePath(model, modulePath),
        content,
      })),
      ...typesIndexService.buildIndexFiles(model, typeModules),
      ...(paginationFile === null ? [] : [paginationFile]),
    ];
  }
}
