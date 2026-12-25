import type { IOpenApiPublicationModel, IOpenApiPublishedFileModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  jsonSpecFileName,
  sampledSpecFileName,
  transformedSpecFileName,
  yamlSpecFileName,
} from '../constants/openapi-target.constant.js';
import { SpecFormat } from '../enums/spec-format.enum.js';
import type { IPublishedFileParts } from '../interfaces/i-published-file-parts.js';

/** The extension that makes a custom file JSON; every other file is YAML. */
const jsonFileExtension = '.json';

/**
 * Decides which spec files the target writes, and writes each one (F32).
 *
 * @remarks
 * - `options.files` replaces the default files. The default code-sample file has no transforms, as
 *   Stainless's own example of a file with both is a custom one
 *   (https://www.stainless.com/docs/openapi/generate-repo/, Wayback, retrieved 2026-12-26).
 * - A file nothing is applied to is the input itself, byte for byte, when it is in the input's format.
 *   Its format is its extension's.
 */
export class PublishedFileService {
  /**
   * @param parts - the services that read, change and write the spec.
   */
  constructor(private readonly parts: IPublishedFileParts) {}

  /**
   * Writes every file.
   *
   * @param publication - what the target publishes.
   * @returns the files, in the order they are named.
   */
  buildFiles(publication: IOpenApiPublicationModel): IOutputFile[] {
    return this.listFiles(publication).map((file) => this.buildFile(publication, file));
  }

  /**
   * Lists the files of a publication: the custom ones, else the default ones.
   *
   * @param publication - what the target publishes.
   * @returns each file with what is applied to it.
   */
  listFiles(publication: IOpenApiPublicationModel): readonly IOpenApiPublishedFileModel[] {
    const { files, hasTransforms, codeSamples } = publication;
    if (files.length > 0) {
      return files;
    }
    const inputFileName =
      this.resolveInputFormat(publication) === SpecFormat.json
        ? jsonSpecFileName
        : yamlSpecFileName;
    const defaultFiles = [
      { fileName: inputFileName, hasTransforms: false, hasCodeSamples: false },
      { fileName: transformedSpecFileName, hasTransforms: true, hasCodeSamples: false },
      { fileName: sampledSpecFileName, hasTransforms: false, hasCodeSamples: true },
    ];
    const hasSamples = (codeSamples?.providers ?? []).length > 0;
    return defaultFiles.filter(
      (file) => (hasTransforms || !file.hasTransforms) && (hasSamples || !file.hasCodeSamples),
    );
  }

  private buildFile(
    publication: IOpenApiPublicationModel,
    file: IOpenApiPublishedFileModel,
  ): IOutputFile {
    const { sourceDocument, exactNumbers, transformedDocument } = publication;
    const { specDocumentService, specDocumentUpdateService, specTextService } = this.parts;
    const { fileName } = file;
    const format = fileName.toLowerCase().endsWith(jsonFileExtension)
      ? SpecFormat.json
      : SpecFormat.yaml;
    const isTransformed = file.hasTransforms && publication.hasTransforms;
    const isUnchanged = !isTransformed && !file.hasCodeSamples;
    if (isUnchanged && sourceDocument !== null && format === this.resolveInputFormat(publication)) {
      return { path: fileName, content: sourceDocument.text, isVerbatim: true };
    }
    const document = specDocumentService.readInput(publication);
    if (isTransformed) {
      specDocumentUpdateService.applyData({ document, exactNumbers }, transformedDocument);
    }
    return { path: fileName, content: specTextService.write(document, format) };
  }

  /** The input's own format; YAML for an input of several files, which is written as one. */
  private resolveInputFormat({ sourceDocument }: IOpenApiPublicationModel): SpecFormat {
    return sourceDocument !== null && this.parts.specDocumentService.isJson(sourceDocument.text)
      ? SpecFormat.json
      : SpecFormat.yaml;
  }
}
