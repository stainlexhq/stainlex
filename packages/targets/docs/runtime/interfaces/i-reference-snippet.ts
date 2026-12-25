import type { IDocsSnippetResponse } from './i-docs-sdk-json.js';

/** One snippet as a page or its Markdown twin shows it. */
export interface IReferenceSnippet {
  /** The tab or heading: the tool for an HTTP snippet, the example's name for a custom one. */
  readonly label: string;
  /** The language the code is highlighted as. */
  readonly fence: string;
  /** The program. */
  readonly content: string;
}

/** One example response as a page shows it. */
export interface IReferenceResponse extends IDocsSnippetResponse {
  /** The example's name; `undefined` for the response of the default snippet. */
  readonly label: string | undefined;
}
