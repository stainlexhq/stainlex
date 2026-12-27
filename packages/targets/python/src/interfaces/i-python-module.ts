import type { CodeSnippetService } from '@stainlex/writer-kit';

import type { PythonConformanceDriver } from '../services/python.conformance-driver.js';
import type { PythonWriter } from '../services/python.writer.js';
import type { RuffFormatter } from '../services/ruff.formatter.js';

/**
 * The services the target-python package wires up, handed to the composition root.
 */
export interface IPythonModule {
  /** The `python` target writer, to register with the target writer registry. */
  pythonWriter: PythonWriter;
  /** The formatter the writer uses. */
  ruffFormatter: RuffFormatter;
  /** The `python` conformance driver (F20, D69). */
  pythonConformanceDriver: PythonConformanceDriver;
  /** Renders each method's Python snippet (F36, D173), reading values as the generated tests do. */
  codeSnippetService: CodeSnippetService;
}
