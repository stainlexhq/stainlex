import { compareOrdinal, type ISdkModel } from '@stainlex/sdk-model';
import {
  goTarget,
  type ICheckConfigContext,
  type ILanguageProfile,
  type IOutputFile,
  type ISdkTargetWriter,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ITargetWriterContext,
  type IToolCommand,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { cliCheckCommands } from '../constants/cli-check-commands.constant.js';
import {
  checkWorkspaceFileName,
  renderCheckWorkspace,
} from '../constants/cli-check-workspace.constant.js';
import { listCliScriptOutputs } from '../constants/cli-scripts.constant.js';
import { cliTarget } from '../constants/cli-target.constant.js';
import type { ICliWriterParts } from '../interfaces/i-cli-writer-parts.js';

/**
 * The CLI target's writer (F30, M10 task 816; design §4.2): a Go program over the Go SDK, in a repository of
 * its own.
 *
 * @remarks
 * - `preview`: `build`, `lint` and `watch` raise one `Config/NotYetHonoured` Warning and write nothing (ruling
 *   ON-22). M10 task 831 moves it to `shipped`.
 * - `write` gives the commands with their tests, the package files and the fixed runtime. The README and the
 *   other documents are the artefacts package's; the release files are the publisher's (M10 task 820).
 * - Core gives it the Go SDK's skips (M8 task 733), and refuses it when the Go SDK is refused.
 */
export class CliWriter implements ISdkTargetWriter {
  readonly target = cliTarget;

  readonly releaseState = TargetReleaseState.preview;

  readonly reservedTypeNames: readonly string[] = [];

  /** {@inheritDoc ITargetWriter.ownedPaths} `null`, as every SDK writer's. */
  readonly ownedPaths = null;

  /** None: a CLI README holds shell commands, which no compiler checks. */
  readonly readmeCheckCommand: IToolCommand | null = null;

  /**
   * None: a CLI snippet is a shell command, which no compiler checks (M8 task 717).
   */
  readonly snippetCheckCommand: IToolCommand | null = null;

  /**
   * @param parts - the services the CLI is assembled from.
   */
  constructor(private readonly parts: ICliWriterParts) {}

  /** {@inheritDoc ISdkTargetWriter.languageProfile} */
  get languageProfile(): ILanguageProfile {
    return this.parts.cliLanguageProfile;
  }

  /** {@inheritDoc ITargetWriter.resolveCheckCommands} The same for every model. */
  resolveCheckCommands(): readonly ITargetCheckCommand[] {
    return cliCheckCommands;
  }

  /** {@inheritDoc ITargetWriter.listScriptOutputs} What its `.gitignore` names. */
  listScriptOutputs(model: ISdkModel): readonly string[] {
    return listCliScriptOutputs(this.parts.cliWriteContextService.buildContext(model, '').identity);
  }

  /** {@inheritDoc ITargetWriter.isSdkJsonNeeded} The CLI reads no SDKJSON. */
  isSdkJsonNeeded(): boolean {
    return false;
  }

  /** {@inheritDoc ITargetWriter.inspect} Through `CliShapeFinder` (M10 task 793). */
  inspect(model: ISdkModel): ITargetInspection {
    return this.parts.cliShapeFinder.inspect(model);
  }

  /**
   * {@inheritDoc ITargetWriter.write}
   *
   * @remarks
   * The files are sorted by path, so their order does not follow the config's (P3).
   */
  write(
    model: ISdkModel,
    { dependencyReleases, generatorVersion }: ITargetWriterContext,
  ): Promise<readonly IOutputFile[]> {
    const { parts } = this;
    const context = parts.cliWriteContextService.buildContext(
      model,
      generatorVersion,
      dependencyReleases,
    );
    const files = [
      parts.cliRootCommandService.buildFile(context),
      parts.cliEntryPointService.buildMainFile(context),
      parts.cliEntryPointService.buildVersionFile(context),
      ...parts.cliResourceFileService.buildFiles(context),
      ...parts.cliTestFileService.buildFiles(context),
      ...parts.cliPackageFilesService.listFiles(context, dependencyReleases),
      ...parts.cliRuntimeFilesService.listFiles(context),
    ];
    return Promise.resolve(files.sort((first, second) => compareOrdinal(first.path, second.path)));
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildCheckConfigFiles}
   *
   * @remarks
   * The CLI: the `go.work` that gives it the Go SDK written beside it, which may not be published yet, so
   * the CLI's own `go.mod` holds no local path (M10 task 815).
   */
  buildCheckConfigFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[] {
    // No file it writes has a header, so the generator's version is not read.
    const { identity } = this.parts.cliWriteContextService.buildContext(model, '');
    return [
      {
        path: checkWorkspaceFileName,
        content: renderCheckWorkspace(
          identity,
          context.sdkPath,
          context.resolveDependencyOutputPath(goTarget),
        ),
      },
    ];
  }

  /**
   * {@inheritDoc ISdkTargetWriter.buildSnippetCheckFiles} None: the CLI's snippets are not
   * compiled.
   */
  buildSnippetCheckFiles(_model: ISdkModel): readonly IOutputFile[] {
    return [];
  }
}
