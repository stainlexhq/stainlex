import type { IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import type { IReferenceResponse, IReferenceSnippet } from '../interfaces/i-reference-snippet.js';
import { resolveFenceLanguage } from './languages.js';
import { httpLanguage } from './routes.js';

/** The name of a method's generated or hand-written snippet. */
const defaultSnippetName = 'default';

/** What a named example's snippet and response are keyed with, before its name. */
const customSnippetPrefix = 'custom:';

/** The HTTP snippet keys a page shows, in order, each with its label and the language it is highlighted as. */
const httpSnippetKinds = [
  { key: 'http.curl', label: 'curl', fence: 'bash' },
  { key: 'http.powershell', label: 'PowerShell', fence: 'powershell' },
];

/**
 * Lists the names of a snippet or response set in display order: `default` first, unless a custom example called
 * `default` takes its place.
 *
 * @param names - the set's keys.
 * @returns the keys to show.
 */
function listShownNames(names: readonly string[]): string[] {
  const isReplaced = names.includes(`${customSnippetPrefix}${defaultSnippetName}`);
  return names.filter((name) => !isReplaced || name !== defaultSnippetName);
}

/**
 * Takes the `custom:` prefix off a snippet's name.
 *
 * @param name - the key in the set.
 * @returns the example's name, or `undefined` for the default.
 */
function toExampleName(name: string): string | undefined {
  const custom = name.startsWith(customSnippetPrefix)
    ? name.slice(customSnippetPrefix.length)
    : name;
  return custom === defaultSnippetName ? undefined : custom;
}

/**
 * Lists the snippets a method's page shows: curl and PowerShell on the HTTP page, else the language's default snippet
 * and one per named example.
 *
 * @param sdk - the SDK document.
 * @param language - the page's language.
 * @param methodPath - the method's `stainlessPath`.
 * @returns the snippets, in display order; empty when the language has none.
 */
export function listSnippets(
  sdk: IDocsSdkJson,
  language: string,
  methodPath: string,
): IReferenceSnippet[] {
  const kinds =
    language === httpLanguage
      ? httpSnippetKinds
      : [{ key: `${language}.default`, label: 'Default', fence: resolveFenceLanguage(language) }];
  return kinds.flatMap(({ key, label, fence }) => {
    const set = sdk.snippets[key]?.[methodPath] ?? {};
    return listShownNames(Object.keys(set)).map((name) => {
      const example = toExampleName(name);
      const exampleLabel = language === httpLanguage ? `${label}: ${example ?? ''}` : example;
      return {
        label: example === undefined ? label : (exampleLabel ?? label),
        fence,
        content: set[name]?.content ?? '',
      };
    });
  });
}

/**
 * Lists the example responses of a method, which are the same in every language.
 *
 * @param sdk - the SDK document.
 * @param methodPath - the method's `stainlessPath`.
 * @returns the responses, the default one first.
 */
export function listExampleResponses(sdk: IDocsSdkJson, methodPath: string): IReferenceResponse[] {
  const set = sdk.snippetResponses[httpLanguage]?.[methodPath] ?? {};
  return listShownNames(Object.keys(set)).flatMap((name) =>
    (set[name] ?? []).map((response) => ({ ...response, label: toExampleName(name) })),
  );
}
