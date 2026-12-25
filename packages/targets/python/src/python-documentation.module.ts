import {
  type CodeSnippetService,
  createCodeSnippetService,
  type ILanguageProfile,
} from '@stainlex/writer-kit';

import type { ModelFileService } from './services/model-file.service.js';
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
