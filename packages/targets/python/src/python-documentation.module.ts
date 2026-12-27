import type { ModelNamingService } from '@stainlex/sdk-model';
import {
  type CodeSnippetService,
  createCodeSnippetService,
  type ILanguageProfile,
  ModelRenameService,
} from '@stainlex/writer-kit';

import type { IPythonProfileParts } from './interfaces/i-python-profile-parts.js';
import type { ITypesFileParts } from './interfaces/i-types-file-parts.js';
import type { ModelFileService } from './services/model-file.service.js';
import { PythonApiMdLineService } from './services/python-api-md-line.service.js';
import { PythonDeclarationWriter } from './services/python-declaration.writer.js';
import { PythonLanguageProfile } from './services/python.language-profile.js';
import { PythonNamingOverrideService } from './services/python-naming-override.service.js';
import type { PythonWriter } from './services/python.writer.js';
import { PythonSourceReaderService } from './services/python-source-reader.service.js';
import { PythonTypeReaderService } from './services/python-type-reader.service.js';
import { PythonTestValueTypeReader } from './services/python.test-value-type-reader.js';

/**
 * Builds the Python snippet renderer (F36, D173) over the writer's profile, its values read through
 * the reader the generated tests use (`PythonTestValueTypeReader`).
 *
 * @param languageProfile - the Python profile, which writes the snippets.
 * @param modelFileService - maps the written models by name, for the reader.
 * @returns the renderer.
 */
export function createPythonCodeSnippetService(
  languageProfile: ILanguageProfile,
  modelFileService: ModelFileService,
): CodeSnippetService {
  return createCodeSnippetService(
    languageProfile,
    (model) => new PythonTestValueTypeReader(modelFileService.mapModelsByName(model)),
  );
}

/**
 * Builds the Python SDKJSON declaration writer (F45, M20 task 1570).
 *
 * @param typesFileParts - its layout and naming services find a method, an argument and a model by the
 *   name the writer gives it.
 * @param getWriter - gives the Python writer, whose source is read.
 * @returns the writer.
 */
function createDeclarationWriter(
  { pythonLayoutService, pythonNamingService }: ITypesFileParts,
  getWriter: () => PythonWriter,
): PythonDeclarationWriter {
  return new PythonDeclarationWriter(
    (model) => getWriter().buildDeclarationSource(model),
    new PythonSourceReaderService(new PythonTypeReaderService()),
    pythonLayoutService,
    pythonNamingService,
  );
}

/**
 * Wires the language profile the artefacts read, with the API reference line writer it renders
 * `api.md` lines through, the service that renames the models a `python` `type_name` renames, and
 * the SDKJSON declaration writer.
 *
 * @param modelNamingService - cases the class names.
 * @param typesFileParts - its naming and layout services name the Python types and list the written
 *   resources and methods.
 * @param getWriter - gives the Python writer, whose source the declarations are read from; a
 *   function, because the writer is built with the profile.
 * @returns the language profile, and the renaming service, which the writer shares.
 */
export function createPythonProfile(
  modelNamingService: ModelNamingService,
  typesFileParts: ITypesFileParts,
  getWriter: () => PythonWriter,
): IPythonProfileParts {
  const { pythonNamingService, pythonLayoutService } = typesFileParts;
  const pythonNamingOverrideService = new PythonNamingOverrideService(
    pythonNamingService,
    new ModelRenameService(),
  );
  const parts = {
    pythonApiMdLineService: new PythonApiMdLineService(pythonLayoutService, pythonNamingService),
    pythonNamingOverrideService,
    declarationWriter: createDeclarationWriter(typesFileParts, getWriter),
  };
  return {
    pythonNamingOverrideService,
    profile: new PythonLanguageProfile(
      modelNamingService,
      pythonNamingService,
      pythonLayoutService,
      parts,
    ),
  };
}
