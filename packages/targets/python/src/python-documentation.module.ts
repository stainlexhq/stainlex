import { type CodeSnippetService, createCodeSnippetService } from '@stainlex/writer-kit';

import type { ModelFileService } from './services/model-file.service.js';
import type { PythonWriter } from './services/python.writer.js';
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
