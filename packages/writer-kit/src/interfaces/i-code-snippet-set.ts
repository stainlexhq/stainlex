import type { INamedSnippet } from './i-named-snippet.js';
import type { ITargetWarning } from './i-target-warning.js';

/**
 * The snippets of one method in one language, as `CodeSnippetService` renders them (F36, D173).
 *
 * @remarks
 * Rendered output. The SDK model's `ICodeSnippetModel { target; code }` is an input: the method's
 * hand-written `x-stainless-snippets`, which take the place of the generated default.
 */
export interface ICodeSnippetSet {
  /** The language, the profile's `snippetLanguage`, such as `typescript`. */
  language: string;
  /**
   * The method's `x-stainless-snippets` entry for the language, verbatim, else the generated
   * snippet; `null` when neither exists, because a required value cannot be derived or the target
   * cannot write the call (`warnings` says why when it is a value).
   */
  defaultSnippet: string | null;
  /** One per `x-stainless-examples` entry carrying the language, in spec order (task 721). */
  customSnippets: readonly INamedSnippet[];
  /** `Test/ValueOmitted` for each required value no snippet could be written with, in the order met. */
  warnings: readonly ITargetWarning[];
}
