import type { IOpenApiPublicationModel, IOpenApiPublishedFileModel } from '@stainlex/sdk-model';
import { DiagnosticSeverity, type IOutputFile, type ITargetWarning } from '@stainlex/writer-kit';
import type { Document } from 'yaml';

import {
  jsonSpecFileName,
  sampledSpecFileName,
  transformedSpecFileName,
  yamlSpecFileName,
} from '../constants/openapi-target.constant.js';
import { SpecFormat } from '../enums/spec-format.enum.js';
import type { ICodeSampleSource } from '../interfaces/i-code-sample-source.js';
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
   * @param codeSampleSource - what the code samples are written from, or `null` for none.
   * @returns the files, in the order they are named.
   */
  buildFiles(
    publication: IOpenApiPublicationModel,
    codeSampleSource: ICodeSampleSource | null,
  ): IOutputFile[] {
    return this.listFiles(publication, codeSampleSource !== null).map((file) =>
      this.buildFile(publication, file, codeSampleSource),
    );
  }

  /**
   * Says what the files do not hold as the user wrote it.
   *
   * @param publication - what the target publishes.
   * @returns a Note when the spec was read from several files; else nothing.
   */
  listFindings({ sourceDocument }: IOpenApiPublicationModel): ITargetWarning[] {
    return sourceDocument === null
      ? [
          {
            code: 'Docs/SpecBundled',
            severity: DiagnosticSeverity.note,
            specPointer: null,
            description:
              'the spec is made of several files, so it is published bundled into one, without their comments and layout',
          },
        ]
      : [];
  }

  /**
   * Lists the files.
   *
   * @param publication - what the target publishes.
   * @param hasSamples - whether there are code samples to write.
   * @returns the files, each with what is applied to it: the custom ones, else the default ones.
   */
  listFiles(
    publication: IOpenApiPublicationModel,
    hasSamples: boolean,
  ): readonly IOpenApiPublishedFileModel[] {
    const { files, hasTransforms } = publication;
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
    return defaultFiles.filter(
      (file) => (hasTransforms || !file.hasTransforms) && (hasSamples || !file.hasCodeSamples),
    );
  }

  private buildFile(
    publication: IOpenApiPublicationModel,
    file: IOpenApiPublishedFileModel,
    codeSampleSource: ICodeSampleSource | null,
  ): IOutputFile {
    const { sourceDocument } = publication;
    const { fileName } = file;
    const format = fileName.toLowerCase().endsWith(jsonFileExtension)
      ? SpecFormat.json
      : SpecFormat.yaml;
    const isTransformed = file.hasTransforms && publication.hasTransforms;
    const fileSampleSource = file.hasCodeSamples ? codeSampleSource : null;
    const isUnchanged = !isTransformed && fileSampleSource === null;
    if (isUnchanged && sourceDocument !== null && format === this.resolveInputFormat(publication)) {
      return { path: fileName, content: sourceDocument.text, isVerbatim: true };
    }
    const document = this.buildDocument(publication, isTransformed, fileSampleSource);
    return { path: fileName, content: this.parts.specTextService.write(document, format) };
  }

  /** Reads the input and applies one file's features to it. */
  private buildDocument(
    publication: IOpenApiPublicationModel,
    isTransformed: boolean,
    codeSampleSource: ICodeSampleSource | null,
  ): Document {
    const { codeSampleService, specDocumentService, specDocumentUpdateService } = this.parts;
    const { exactNumbers, transformedDocument } = publication;
    const document = specDocumentService.readInput(publication);
    if (isTransformed) {
      specDocumentUpdateService.applyData({ document, exactNumbers }, transformedDocument);
    }
    if (codeSampleSource !== null) {
      codeSampleService.decorate(document, codeSampleSource);
    }
    return document;
  }

  /** The input's own format; YAML for an input of several files, which is written as one. */
  private resolveInputFormat({ sourceDocument }: IOpenApiPublicationModel): SpecFormat {
    return sourceDocument !== null && this.parts.specDocumentService.isJson(sourceDocument.text)
      ? SpecFormat.json
      : SpecFormat.yaml;
  }
}
