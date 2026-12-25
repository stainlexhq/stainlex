import type { ILanguageSearchTag } from '../interfaces/i-language-search-tag.js';

/**
 * The names the site shows for the languages SDKs are written in, and `http` for the language-neutral page.
 * A language not listed shows its key with the first letter capitalised.
 */
const languageLabels: Readonly<Record<string, string>> = {
  cli: 'CLI',
  csharp: 'C#',
  go: 'Go',
  http: 'HTTP',
  java: 'Java',
  javascript: 'JavaScript',
  kotlin: 'Kotlin',
  php: 'PHP',
  python: 'Python',
  ruby: 'Ruby',
  terraform: 'Terraform',
  typescript: 'TypeScript',
};

/**
 * Gives the name the site shows for a language.
 *
 * @param language - the language key from `docs.languages`, for example `typescript`.
 * @returns its label, for example `TypeScript`.
 */
export function resolveLanguageLabel(language: string): string {
  return languageLabels[language] ?? `${language.charAt(0).toUpperCase()}${language.slice(1)}`;
}

/**
 * Gives the language a program is highlighted as: the language itself, but for the CLI, whose programs are shell.
 *
 * @param language - the language key from `docs.languages`.
 * @returns the highlighter's language name.
 */
export function resolveFenceLanguage(language: string): string {
  return language === 'cli' ? 'bash' : language;
}

/**
 * Lists the head tags that put a page into the search results of every language: a guide belongs to all of them, so
 * the language filter that is on by default on a reference page does not hide it.
 *
 * @param languages - the site's languages.
 * @returns one tag per language, as Starlight's `head` takes them; Pagefind reads the filter's value in `content`.
 */
export function listLanguageSearchTags(languages: readonly string[]): ILanguageSearchTag[] {
  return languages.map((language) => ({
    tag: 'meta',
    attrs: { 'data-pagefind-filter': 'language[content]', content: language },
  }));
}
