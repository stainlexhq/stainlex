import type { ISdkModel } from '@stainlex/sdk-model';
import {
  buildSourceFileHeader,
  mockLogFileName,
  type ICheckConfigContext,
  type ILanguageProfile,
  type IOutputFile,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ISdkTargetWriter,
  type ITargetWriterContext,
  type IToolCommand,
  TargetReleaseState,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { settleModelParamsFields } from '../constants/go-clashing-params.constant.js';
import {
  buildSnippetCheckModuleFiles,
  buildSnippetUnitPath,
  snippetCheckWorkspaceVariable,
} from '../constants/snippet-check-module-files.constant.js';
import {
  goCheckCommands,
  goReadonlyModulesVariable,
} from '../constants/go-check-commands.constant.js';
import {
  streamUnconfiguredEventStream,
  streamUnconfiguredEventStreams,
} from '../constants/go-streaming.constant.js';
import { goCommentMarker, goTarget } from '../constants/go-target.constant.js';
import {
  listWholeBodyModelNames,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclarationSource } from '../interfaces/i-go-declaration-source.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoWriterParts } from '../interfaces/i-go-writer-parts.js';

/**
 * The Go target writer (F23, M4 task 326): the walking skeleton. The v1 surface is selected by
 * default (M5b task 444) and written: its types and params (task 454), its services and client
 * (task 455).
 *
 * @remarks
 * - It writes `go.mod`, the scripts and the CI file (task 466), `internal/version.go`, `aliases.go`,
 *   one file per written resource, sub-resources included (on v2
 *   with `shared/constant/constants.go` after them, task 448), and
 *   the runtime: the fixed runtime of the surface unchanged and the bannered templates filled for
 *   the SDK. On v1 each resource file holds its service, its methods, then its types and params,
 *   and `shared/union.go` follows them when a union has a primitive variant. `shared/shared.go`
 *   holds the `$shared` models on both surfaces (task 636 B3-v1 for v1). The stream runtime's
 *   loops take the SDK's `on_event` handlers (task 456), and `packages/jsonl` ships only beside a
 *   JSON Lines method. The generated tests come last (task 466): a `<resource>_test.go` per written
 *   resource, `client_test.go` and `usage_test.go`.
 * - Its source is gofmt-canonical as written: no formatter runs (the gofmt check in the specs
 *   proves it, task 322).
 * - `inspect` is `GoUnwritableShapeFinder`'s (task 460): it refuses every shape the writer does not
 *   write (`Unsupported/NotYetWritten`), warns of every client behaviour it leaves out
 *   (`Unsupported/BehaviourNotWritten`), lists `Go/NameNotAllowed` for an enum value no pin names
 *   and `Config/NotYetHonoured` for an unhonoured spec extension, each beside its refused shape, so
 *   nothing is dropped silently (P1).
 * - Its check commands are `go build`, `go vet` and `go test` (task 1351): a build of a config that
 *   enables `go` runs them when the Go toolchain is found, and otherwise writes the SDK with one
 *   `Toolchain/NotFound` Warning. A TypeScript-only build never needs Go installed.
 * - It reserves no type names: no observed Go output qualifies a global inside a nested type
 *   (UNCONFIRMED), so it leaves the other targets' nested names unchanged.
 */
export class GoWriter implements ISdkTargetWriter {
  readonly target = goTarget;

  /**
   * Shipped (ruling ON-22, task 520-G, 2026-12-06): `build`, `lint`, `watch` and the action write an
   * enabled `targets.go`, as well as `stainlex conformance --target go`. It was `preview` until the
   * M5b gate (the Go lane proof, task 472) was met.
   */
  readonly releaseState = TargetReleaseState.shipped;

  readonly reservedTypeNames: readonly string[] = [];

  /** {@inheritDoc ITargetWriter.ownedPaths} The SDK writer owns its whole output path. */
  readonly ownedPaths = null;

  /** The skeleton writes no README, so there are no README code blocks to check. */
  readonly readmeCheckCommand: IToolCommand | null = null;

  /**
   * `go vet` over the snippet units (F36, task 717), which build them against the SDK first. Like the
   * SDK's own checks it resolves no module the written `go.sum` does not hold, and it names the
   * check-only `go.work` that joins the units to the SDK, which a `GOWORK=off` in the environment
   * would otherwise hide (an empty `GOWORK` means: look for it).
   */
  readonly snippetCheckCommand: IToolCommand | null = {
    command: 'go',
    toolchain: ToolchainKind.go,
    args: ['vet', './snippets/...'],
    env: [goReadonlyModulesVariable, snippetCheckWorkspaceVariable],
  };

  /**
   * @param parts - the writer's services and its language profile.
   */
  constructor(private readonly parts: IGoWriterParts) {}

  /** {@inheritDoc ITargetWriter.listScriptOutputs} The mock server's log alone: Go keeps its caches elsewhere. */
  listScriptOutputs(): readonly string[] {
    return [`/${mockLogFileName}`];
  }

  /** {@inheritDoc ITargetWriter.resolveCheckCommands} The same for every model. */
  resolveCheckCommands(): readonly ITargetCheckCommand[] {
    return goCheckCommands;
  }

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns `false`: the Go SDK reads no SDKJSON.
   */
  isSdkJsonNeeded(): boolean {
    return false;
  }

  /** {@inheritDoc ISdkTargetWriter.languageProfile} */
  get languageProfile(): ILanguageProfile {
    return this.parts.goLanguageProfile;
  }

  /**
   * {@inheritDoc ITargetWriter.inspect}
   *
   * @remarks
   * With no shape refused, the generated tests' findings follow the finder's: what the endpoint and
   * usage tests leave out (`Test/ValueOmitted`), each test file not written (`Test/NotWritten`) and
   * the README sections left without a code example (`Unsupported/ReadmeBlockOmitted`).
   * A refused model writes no SDK, so it has no tests to report on. A test value no value satisfies is
   * a shape (`listUnwritableShapes`), as for the other targets.
   */
  inspect(model: ISdkModel): ITargetInspection {
    const v2Model = this.toWrittenModel(model);
    const inspection = this.parts.goUnwritableShapeFinder.inspect(v2Model);
    if (inspection.shapes.length > 0) {
      return inspection;
    }
    const sdk = this.buildSdkContext(v2Model, '');
    const testShapes = this.parts.goTestFileService.listUnwritableShapes(sdk);
    if (testShapes.length > 0) {
      return { ...inspection, shapes: testShapes };
    }
    return {
      ...inspection,
      warnings: [
        ...inspection.warnings,
        ...this.parts.goTestFileService.listFindings(sdk),
        ...this.parts.goExampleTestService.listFindings(sdk),
        ...this.parts.goReadmeExampleService.listFindings(sdk),
      ],
    };
  }

  /**
   * {@inheritDoc ITargetWriter.write}
   *
   * @throws UnwritableSdkModelException when the package name or the module path is missing, which
   *   `inspect` reports first.
   */
  async write(model: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]> {
    const sdk = this.buildSdkContext(this.toWrittenModel(model), context.generatorVersion);
    const { goClientFileService, goRuntimeFilesService, sharedFileService } = this.parts;
    const isV2 = sdk.namingContext.surface === GoSurface.v2;
    const sharedAliases = sharedFileService.listAliasDeclarations(sdk);
    const sharedFile = sharedFileService.buildFile(sdk);
    const paginationFile = isV2
      ? this.parts.paginationFileService.buildFile(sdk)
      : this.parts.v1PaginationFileService.buildFile(sdk);
    const typeFiles =
      sdk.namingContext.surface === GoSurface.v1
        ? this.parts.v1ResourceFileService.listFiles(sdk)
        : this.listV2TypeFiles(sdk);
    const exampleTestFiles = this.parts.goExampleTestService.listFiles(sdk);
    const streamSlots = this.parts.goStreamHandlerRenderer.buildSlots(model.streamingHandlers);
    return Promise.resolve([
      this.parts.goSurfacePositionService.buildFile(sdk),
      ...this.parts.goPackageFilesService.listFiles(sdk),
      goClientFileService.buildVersionFile(sdk),
      goClientFileService.buildAliasesFile(sdk, sharedAliases),
      ...typeFiles,
      ...(sharedFile === null ? [] : [sharedFile]),
      ...(paginationFile === null ? [] : [paginationFile]),
      ...goRuntimeFilesService.listOptionalFiles(
        sdk,
        [
          ...goClientFileService.listOptionalFilePaths(sdk),
          ...this.parts.goStreamingMethodService.listOptionalFilePaths(sdk.model),
        ],
        new Map([...goClientFileService.buildOptionalSlots(sdk), ...streamSlots]),
      ),
      ...goRuntimeFilesService.listFiles(
        sdk,
        new Map([...goClientFileService.buildSlots(sdk), ...streamSlots]),
      ),
      ...this.parts.goTestFileService.listFiles(
        sdk,
        exampleTestFiles.map(({ path }) => path),
      ),
      ...exampleTestFiles,
    ]);
  }

  /**
   * Writes the source the SDK's methods and types are declared in, for its SDKJSON declarations to be
   * read back from (M20 task 1570), exactly as `write` writes it.
   *
   * @param model - the SDK model, as `write` takes it.
   * @returns the resource files and `shared/shared.go`, and what they are written from; `null` for a
   *   model with a shape `inspect` lists, which is not written.
   */
  buildDeclarationSource(model: ISdkModel): IGoDeclarationSource | null {
    const writtenModel = this.toWrittenModel(model);
    if (this.parts.goUnwritableShapeFinder.inspect(writtenModel).shapes.length > 0) {
      return null;
    }
    const context = this.buildSdkContext(writtenModel, '');
    const typeFiles =
      context.namingContext.surface === GoSurface.v1
        ? this.parts.v1ResourceFileService.listFiles(context)
        : this.listV2TypeFiles(context);
    const sharedFile = this.parts.sharedFileService.buildFile(context);
    return { context, files: [...typeFiles, ...(sharedFile === null ? [] : [sharedFile])] };
  }

  /**
   * The v2 type files: one per written resource, then `shared/constant/constants.go`, which every
   * v2 SDK ships (H:shared/constant/constants.go@8dd4897), holding each constant once.
   *
   * @param sdk - the SDK.
   * @returns the files.
   */
  private listV2TypeFiles(sdk: IGoSdkContext): IOutputFile[] {
    const { goResourceFileService, constantFileService } = this.parts;
    return [
      ...listWrittenResources(sdk.model.resources).map((resource) =>
        goResourceFileService.buildFile(resource, sdk),
      ),
      constantFileService.buildFile(constantFileService.listConstants(sdk), sdk),
    ];
  }

  /**
   * Turns the SDK model into the one the SDK is written from, which the writer, the shape finder and
   * the conformance driver read: the model as Go writes it (the profile's `applyNamingOverrides`:
   * Go's model names, without the declared models Go does not write, D113), each field of a composed
   * body in one place and each params field under its own name (`settleParamsFields`), then read as the surface
   * writes it (`toV2Model`).
   *
   * @param model - the SDK model.
   * @returns the written model.
   */
  toWrittenModel(model: ISdkModel): ISdkModel {
    const { goLanguageProfile, goNamingService, surfaceSelectionService } = this.parts;
    return this.toV2Model(
      settleModelParamsFields(
        {
          model: goLanguageProfile.applyNamingOverrides(model),
          namingContext: surfaceSelectionService.resolveNamingContext(model),
        },
        goNamingService,
      ),
    );
  }

  /**
   * Reads the SDK model as v2 writes it (task 639); v1 reads it unchanged:
   * - each `text/event-stream` response with no `streaming` block streams
   *   (`streamUnconfiguredEventStreams`), as H writes `LogsStreaming`;
   * - each model v2 holds a method's body whole as (`findWholeBodyModelName`) is request-used, which
   *   the SDK model does not count, since it flattens the body (`ModelWireUseService`): so its params
   *   form is written and, when nothing else reaches it, no response struct, as H writes
   *   `StandbyInstanceRequestParam` and no `StandbyInstanceRequest` (H:instance.go:1281@8dd4897).
   *
   * @param model - the SDK model.
   * @returns the model the writer and the shape finder read.
   */
  private toV2Model(model: ISdkModel): ISdkModel {
    if (this.parts.surfaceSelectionService.resolveNamingContext(model).surface !== GoSurface.v2) {
      return model;
    }
    const resources = streamUnconfiguredEventStreams(model.resources);
    const client = {
      ...model.client,
      methods: model.client.methods.map(streamUnconfiguredEventStream),
    };
    const names = listWholeBodyModelNames(client, resources);
    const tree = { resources, clientMethods: client.methods };
    const models =
      names.length === 0
        ? model.models
        : this.parts.modelWireUseService.recordWireUse(tree, model.models, names);
    return { ...model, client, resources, models };
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildCheckConfigFiles}
   *
   * @remarks
   * Go: none, because the check commands run in the SDK itself.
   */
  buildCheckConfigFiles(): readonly IOutputFile[] {
    return [];
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildSnippetCheckFiles}
   *
   * @remarks
   * One `snippets/<stem>/main.go` per snippet, and a `go.mod` and `go.work` that join them to the SDK.
   */
  buildSnippetCheckFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[] {
    const units = this.parts.snippetCheckUnitService.buildUnits(model).map(({ stem, content }) => ({
      path: buildSnippetUnitPath(stem),
      content: `${content}\n`,
    }));
    if (units.length === 0) {
      return [];
    }
    const { goVersion } = this.parts.modulePathService.requireModuleIdentity(model.goTarget);
    return [...units, ...buildSnippetCheckModuleFiles(goVersion, context.sdkPath)];
  }

  /**
   * Resolves what every file of the SDK is written from.
   *
   * @param model - the SDK model.
   * @param generatorVersion - the stainlex version, for the file header.
   * @returns the context.
   * @throws UnwritableSdkModelException when the package name or the module path is missing.
   */
  buildSdkContext(model: ISdkModel, generatorVersion: string): IGoSdkContext {
    return {
      model,
      ...this.parts.modulePathService.requireModuleIdentity(model.goTarget),
      namingContext: this.parts.surfaceSelectionService.resolveNamingContext(model),
      header: buildSourceFileHeader(model.client.fileHeader, generatorVersion, goCommentMarker),
    };
  }
}
