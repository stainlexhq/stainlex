import type { IOpenApiPublicationModel, ISdkModel } from '@stainlex/sdk-model';
import {
  type IOutputFile,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ITargetWriter,
  type ITargetWriterContext,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { openApiTarget } from '../constants/openapi-target.constant.js';
import { CodeSampleSdkJsonMissingException } from '../exceptions/code-sample-sdk-json-missing.exception.js';
import { OpenApiPublicationMissingException } from '../exceptions/openapi-publication-missing.exception.js';
import type { ICodeSampleSource } from '../interfaces/i-code-sample-source.js';
import type { IOpenApiWriterParts } from '../interfaces/i-openapi-writer-parts.js';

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

  /** {@inheritDoc ITargetWriter.ownedPaths} The whole output path. */
  readonly ownedPaths: readonly string[] | null = null;

  /**
   * @param parts - the services that read the settings and write the spec files.
   */
  constructor(private readonly parts: IOpenApiWriterParts) {}

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns `true` when the config names a docs tool to write code samples for: they are SDKJSON's
   *   snippets.
   */
  isSdkJsonNeeded({ openapiPublication }: ISdkModel): boolean {
    return (
      openapiPublication !== null &&
      this.parts.codeSampleSettingsService.listProviders(openapiPublication).length > 0
    );
  }

  /** {@inheritDoc ITargetWriter.resolveCheckCommands} None: a published spec has no toolchain. */
  resolveCheckCommands(): readonly ITargetCheckCommand[] {
    return [];
  }

  /**
   * {@inheritDoc ITargetWriter.inspect}
   *
   * @returns no shape, as every spec the loader accepts can be published; a Note when several files
   *   are published as one; and the code samples that are not written, by setting and by method.
   */
  inspect(model: ISdkModel): ITargetInspection {
    const publication = this.requirePublication(model);
    const { codeSampleFindingService, methodSampleFindingService, publishedFileService } =
      this.parts;
    const files = publishedFileService.listFiles(publication, this.isSdkJsonNeeded(model));
    return {
      shapes: [],
      warnings: [
        ...publishedFileService.listFindings(publication),
        ...codeSampleFindingService.listFindings(model, publication),
        ...methodSampleFindingService.listFindings(model, publication, files),
      ],
    };
  }

  /**
   * {@inheritDoc ITargetWriter.write}
   *
   * @param model - the SDK model, whose `openapiPublication` is written.
   * @param context - the SDKJSON the code samples are read from.
   * @returns the spec files.
   * @throws OpenApiPublicationMissingException when the model has nothing to publish, and
   *   CodeSampleSdkJsonMissingException when there are samples to write and core passed no SDKJSON:
   *   internal faults.
   */
  write(model: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]> {
    return Promise.resolve(
      this.parts.publishedFileService.buildFiles(
        this.requirePublication(model),
        this.resolveCodeSampleSource(model, context),
      ),
    );
  }

  private resolveCodeSampleSource(
    model: ISdkModel,
    { sdkJson }: ITargetWriterContext,
  ): ICodeSampleSource | null {
    if (!this.isSdkJsonNeeded(model)) {
      return null;
    }
    if (sdkJson === null) {
      throw new CodeSampleSdkJsonMissingException();
    }
    return {
      sdkJson,
      settings: this.parts.codeSampleSettingsService.resolveSettings(
        model,
        this.requirePublication(model),
        sdkJson,
      ),
    };
  }

  private requirePublication({ openapiPublication }: ISdkModel): IOpenApiPublicationModel {
    if (openapiPublication === null) {
      throw new OpenApiPublicationMissingException();
    }
    return openapiPublication;
  }
}
