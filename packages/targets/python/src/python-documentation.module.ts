import type { ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { type CodeSnippetService, createCodeSnippetService } from '@stainlex/writer-kit';

import type { IPythonDeclarationSource } from './interfaces/i-python-declaration-source.js';
import type { IPythonLanguageProfileParts } from './interfaces/i-python-language-profile-parts.js';
import type { ITypesFileParts } from './interfaces/i-types-file-parts.js';
import type { ModelFileService } from './services/model-file.service.js';
import type { PythonWriter } from './services/python.writer.js';
import { PythonApiMdLineService } from './services/python-api-md-line.service.js';
import { PythonDeclarationWriter } from './services/python-declaration.writer.js';
import { PythonLanguageProfile } from './services/python.language-profile.js';
import { PythonSourceReaderService } from './services/python-source-reader.service.js';
import { PythonTypeReaderService } from './services/python-type-reader.service.js';
import { PythonTestValueTypeReader } from './services/python.test-value-type-reader.js';

/**
 * Builds the Python snippet renderer (F36, D173) over the writer's profile, its values read through
 * the reader the generated tests use (`PythonTestValueTypeReader`).
 *
 * @param pythonWriter - the Python writer, whose profile writes the snippets.
 * @param modelFileService - maps the written models by name, for the reader.
 * @returns the renderer.
 */
export function createPythonCodeSnippetService(
  pythonWriter: PythonWriter,
  modelFileService: ModelFileService,
): CodeSnippetService {
  return createCodeSnippetService(
    pythonWriter.languageProfile,
    (model) => new PythonTestValueTypeReader(modelFileService.mapModelsByName(model)),
  );
}

/**
 * Builds the Python SDKJSON declaration writer (F45, M20 task 1570).
 *
 * @param typesFileParts - its layout and naming services find a method, an argument and a model by the
 *   name the writer gives it.
 * @param buildSource - writes the source to read, `PythonWriter.buildDeclarationSource`.
 * @returns the writer.
 */
export function createPythonDeclarationWriter(
  { pythonLayoutService, pythonNamingService }: ITypesFileParts,
  buildSource: (model: ISdkModel) => IPythonDeclarationSource | null,
): PythonDeclarationWriter {
  return new PythonDeclarationWriter(
    buildSource,
    new PythonSourceReaderService(new PythonTypeReaderService()),
    pythonLayoutService,
    pythonNamingService,
  );
}

/**
 * Wires the language profile the artefacts read, with the API reference line writer it renders
 * `api.md` lines through.
 *
 * @param modelNamingService - cases the class names.
 * @param typesFileParts - its naming and layout services name the Python types and list the written
 *   resources and methods.
 * @param writerParts - the writer's own service that renames the models a `type_name` renames, and
 *   the SDKJSON declaration writer.
 * @returns the language profile.
 */
export function createPythonLanguageProfile(
  modelNamingService: ModelNamingService,
  typesFileParts: ITypesFileParts,
  writerParts: Omit<IPythonLanguageProfileParts, 'pythonApiMdLineService'>,
): PythonLanguageProfile {
  const { pythonNamingService, pythonLayoutService } = typesFileParts;
  return new PythonLanguageProfile(modelNamingService, pythonNamingService, pythonLayoutService, {
    pythonApiMdLineService: new PythonApiMdLineService(pythonLayoutService, pythonNamingService),
    ...writerParts,
  });
}
