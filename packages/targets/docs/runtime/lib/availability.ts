import type { IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import { httpLanguage } from './routes.js';

/**
 * Says whether a language has a method: every method is an HTTP endpoint, and an SDK has the ones it declares or shows
 * a snippet for.
 *
 * @param sdk - the SDK document.
 * @param language - the language.
 * @param methodPath - the method's `stainlessPath`.
 * @returns `true` when the language's page has something to show.
 */
export function isMethodAvailable(
  sdk: IDocsSdkJson,
  language: string,
  methodPath: string,
): boolean {
  return (
    language === httpLanguage ||
    sdk.decls[language]?.[methodPath] !== undefined ||
    sdk.snippets[`${language}.default`]?.[methodPath] !== undefined
  );
}
