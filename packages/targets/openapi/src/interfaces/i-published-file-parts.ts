import type { CodeSampleService } from '../services/code-sample.service.js';
import type { SpecDocumentService } from '../services/spec-document.service.js';
import type { SpecDocumentUpdateService } from '../services/spec-document-update.service.js';
import type { SpecTextService } from '../services/spec-text.service.js';

/** The services that turn the publication model into files. */
export interface IPublishedFileParts {
  /** Reads the spec into a document that keeps the user's own notation. */
  specDocumentService: SpecDocumentService;
  /** Applies the transforms' changes to that document. */
  specDocumentUpdateService: SpecDocumentUpdateService;
  /** Adds the SDK code samples to that document. */
  codeSampleService: CodeSampleService;
  /** Writes the document as YAML or JSON. */
  specTextService: SpecTextService;
}
