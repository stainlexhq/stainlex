import type { HttpSnippetService } from '@stainlex/writer-kit';

/** What writes SDKJSON's curl and PowerShell snippets: `HttpSnippetService`, or core's recording of it (R-N). */
export type SdkJsonHttpSnippetRenderer = Pick<
  HttpSnippetService,
  'renderCurl' | 'renderPowerShell'
>;
