import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type IOutputFile,
  type IProjectCheck,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ITargetWriter,
  type ITargetWriterContext,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { docsOwnedPath, docsTarget } from '../constants/docs-target.constant.js';
import type { IDocsWriterParts } from '../interfaces/i-docs-writer-parts.js';

/**
 * The docs site's target writer (F45, M20 task 1546): a target with no language profile, which owns
 * `src/stainlex/` of the user's Astro project and writes the rest once, as scaffold files (D222).
 *
 * @remarks
 * - Preview until the proof (task 1568), so `build`, `lint` and `watch` do not build it yet
 *   (ruling ON-22).
 * - It reads every enabled language's snippets and declarations from SDKJSON, never another target
 *   (D221), so it always asks core for SDKJSON.
 * - What its check runs depends on the user's site, so it has a `projectCheck` and no check commands.
 */
export class DocsWriter implements ITargetWriter {
  /** {@inheritDoc ITargetWriter.target} */
  readonly target = docsTarget;

  /** {@inheritDoc ITargetWriter.releaseState} */
  readonly releaseState = TargetReleaseState.preview;

  /** {@inheritDoc ITargetWriter.projectCheck} Installs and builds the site, then checks its pages. */
  readonly projectCheck: IProjectCheck;

  /** {@inheritDoc ITargetWriter.ownedPaths} Only `src/stainlex/`: the rest of the site is the user's. */
  readonly ownedPaths: readonly string[] = [docsOwnedPath];

  /**
   * @param parts - the services that build the site's files.
   */
  constructor(private readonly parts: IDocsWriterParts) {
    this.projectCheck = parts.docsSiteCheckService;
  }

  /** {@inheritDoc ITargetWriter.resolveCheckCommands} None: `projectCheck` runs what the site needs. */
  resolveCheckCommands(): readonly ITargetCheckCommand[] {
    return [];
  }

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns always `true`: every page is rendered from SDKJSON.
   */
  isSdkJsonNeeded(): boolean {
    return true;
  }

  /**
   * {@inheritDoc ITargetWriter.inspect}
   *
   * @returns the resource and method names no page can be served under, and no warning: the site
   *   renders every model the SDK targets accept, and its reduced forms are refusal registry rows,
   *   not shapes.
   */
  inspect(model: ISdkModel): ITargetInspection {
    return { shapes: this.parts.docsPageNameService.findShapes(model), warnings: [] };
  }

  /**
   * {@inheritDoc ITargetWriter.write}
   *
   * @param model - the SDK model, whose organisation titles the site.
   * @param context - the generator version, and the SDKJSON every page is rendered from.
   * @returns the owned files under `src/stainlex/` (`sdk.json`, the README and the runtime) and the
   *   scaffold files around them.
   * @throws SdkJsonMissingException when core passed no SDKJSON, an internal fault.
   */
  write(model: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]> {
    const { docsRuntimeFileService, docsScaffoldFileService, docsSiteFileService } = this.parts;
    return Promise.resolve([
      docsSiteFileService.buildSdkJsonFile(context.sdkJson),
      docsSiteFileService.buildReadmeFile(context.generatorVersion),
      ...docsRuntimeFileService.listFiles(),
      ...docsScaffoldFileService.listFiles(model.organizationName),
    ]);
  }
}
