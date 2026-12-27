import type { ISdkModel } from '@stainlex/sdk-model';
import type { CodeSnippetService, ILanguageProfile } from '@stainlex/writer-kit';

/**
 * One configured target's snippets, as SDKJSON reads them (F36, F45, D172).
 *
 * @remarks
 * Core gives one per configured target whose profile writes a snippet language (task 720), in the
 * config's target order, which is the order of `docs.languages`.
 */
export interface ISdkJsonSnippetSource {
  /** The snippet language, the profile's `snippetLanguage`, such as `typescript`. */
  language: string;
  /** The target's snippet renderer. */
  codeSnippetService: Pick<CodeSnippetService, 'renderMethodSnippets'>;
  /** The target's profile: its target name and its optional declaration writer. */
  languageProfile: ILanguageProfile;
  /**
   * The model the target writes, which its declarations and snippets are read from: its `--skip-unsupported`
   * copy. Absent when it writes the SDK model itself.
   */
  targetModel?: ISdkModel;
}
