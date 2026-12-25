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
