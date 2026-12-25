import type { IOpenApiPublicationModel, ISdkModel } from '@stainlex/sdk-model';
import {
  type IOutputFile,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ITargetWriter,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { openApiTarget } from '../constants/openapi-target.constant.js';
import { OpenApiPublicationMissingException } from '../exceptions/openapi-publication-missing.exception.js';
import type { PublishedFileService } from './published-file.service.js';

/**
 * The OpenAPI target's writer (F32, M20 task 1556): a target with no language profile, whose output is
 * the spec itself, unchanged and decorated.
 *
 * @remarks
 * - Preview until the proof (task 1568), so `build`, `lint` and `watch` do not build it yet
 *   (ruling ON-22).
 * - It reads the spec and the settings from `ISdkModel.openapiPublication`, never the config (R56).
 */
export class OpenApiWriter implements ITargetWriter {
  /** {@inheritDoc ITargetWriter.target} */
  readonly target = openApiTarget;

  /** {@inheritDoc ITargetWriter.releaseState} */
  readonly releaseState = TargetReleaseState.preview;

  /** {@inheritDoc ITargetWriter.checkCommands} None: a published spec has no toolchain. */
  readonly checkCommands: readonly ITargetCheckCommand[] = [];

  /** {@inheritDoc ITargetWriter.ownedPaths} The whole output path. */
  readonly ownedPaths: readonly string[] | null = null;

  /**
   * @param publishedFileService - writes the spec files.
   */
  constructor(private readonly publishedFileService: PublishedFileService) {}

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns `true` when the config names a code sample provider: the samples are SDKJSON's snippets.
   */
  isSdkJsonNeeded(model: ISdkModel): boolean {
    return (model.openapiPublication?.codeSamples?.providers ?? []).length > 0;
  }

  /**
   * {@inheritDoc ITargetWriter.inspect}
   *
   * @returns nothing: every spec the loader accepts can be published.
   */
  inspect(): ITargetInspection {
    return { shapes: [], warnings: [] };
  }

  /**
   * {@inheritDoc ITargetWriter.write}
   *
   * @param model - the SDK model, whose `openapiPublication` is written.
   * @returns the spec files.
   * @throws OpenApiPublicationMissingException when the model has nothing to publish, an internal
   *   fault.
   */
  write(model: ISdkModel): Promise<readonly IOutputFile[]> {
    return Promise.resolve(this.publishedFileService.buildFiles(this.requirePublication(model)));
  }

  private requirePublication({ openapiPublication }: ISdkModel): IOpenApiPublicationModel {
    if (openapiPublication === null) {
      throw new OpenApiPublicationMissingException();
    }
    return openapiPublication;
  }
}
