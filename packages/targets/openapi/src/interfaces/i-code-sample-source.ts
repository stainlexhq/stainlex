import type { ISdkJson } from '@stainlex/writer-kit';

import type { ICodeSampleSettings } from './i-code-sample-settings.js';

/** What the code samples of one build are written from. */
export interface ICodeSampleSource {
  /** The build's SDKJSON, whose snippets the samples are. */
  sdkJson: ISdkJson;
  /** Which of them to write, and where. */
  settings: ICodeSampleSettings;
}
