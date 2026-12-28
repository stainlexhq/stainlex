import type { ISdkJsonSnippetSource } from '@stainlex/sdk-json';

import type { RecordingSnippetRenderer } from '../services/recording-snippet-renderer.service.js';

/** A target's snippet source whose renderer records the samples it leaves out. */
export interface IRecordedSnippetSource extends ISdkJsonSnippetSource {
  /** Renders the snippets, and logs each one left out. */
  codeSnippetService: RecordingSnippetRenderer;
}
