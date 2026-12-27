import type { ICodeSampleLanguage } from '../interfaces/i-code-sample-language.js';

/** The languages whose samples are raw HTTP calls, which are off unless the config turns them on. */
export const httpSampleLanguages: readonly string[] = ['curl', 'powershell'];

/** The config's name for both raw-HTTP languages, as a `skip` or `only` list names them (F36). */
export const httpLanguageGroup = 'http';

/**
 * The names of each language that has snippets today.
 *
 * @remarks
 * - `sampleName`: Stainless's decorated example shows `JavaScript` for the TypeScript SDK and `Python`
 *   (https://www.stainless.com/docs/docs-integrations/, Wayback, retrieved 2026-12-26). The other three
 *   follow the same form and are UNCONFIRMED against Stainless.
 * - `readmeName`: ReadMe's own language list (https://docs.readme.com/main/docs/openapi-extensions,
 *   retrieved 2026-12-26).
 */
const codeSampleLanguages: readonly ICodeSampleLanguage[] = [
  {
    language: 'typescript',
    sampleName: 'JavaScript',
    readmeName: 'node',
    otherNames: ['javascript', 'js', 'node', 'node.js', 'nodejs', 'ts'],
  },
  { language: 'python', sampleName: 'Python', readmeName: 'python', otherNames: ['py', 'python3'] },
  { language: 'go', sampleName: 'Go', readmeName: 'go', otherNames: ['golang'] },
  {
    language: 'curl',
    sampleName: 'Shell',
    readmeName: 'shell',
    otherNames: ['bash', 'sh', 'shell'],
  },
  {
    language: 'powershell',
    sampleName: 'PowerShell',
    readmeName: 'powershell',
    otherNames: ['ps1', 'pwsh'],
  },
];

/**
 * Finds a language by any of its names, in any letter case.
 *
 * @param name - the name, such as `Node.js`.
 * @returns the language; one named as given, in lower case, when the table has none.
 */
export const resolveSampleLanguage = (name: string): ICodeSampleLanguage => {
  const lowerName = name.toLowerCase();
  return (
    codeSampleLanguages.find(
      ({ language, otherNames }) => language === lowerName || otherNames.includes(lowerName),
    ) ?? { language: lowerName, sampleName: name, readmeName: lowerName, otherNames: [] }
  );
};
