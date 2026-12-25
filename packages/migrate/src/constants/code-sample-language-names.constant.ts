/**
 * The names a docs platform gives a code-sample language, and the `openapi.code_sample_languages`
 * key each becomes (F36), shared by the Mintlify importer and the `x-readme` rules.
 *
 * @remarks
 * UNCONFIRMED language-name table (from Mintlify §1 of the migration map): the platforms' own
 * language lists are not pinned, so only names that are a stainlex target, `curl`, or the two
 * JavaScript spellings (`node`, `javascript`: the TypeScript SDK's snippets) are mapped. A name
 * outside the table is reported, never guessed.
 */
export const codeSampleLanguageNames: Readonly<Record<string, string>> = {
  curl: 'curl',
  csharp: 'csharp',
  go: 'go',
  java: 'java',
  javascript: 'typescript',
  kotlin: 'kotlin',
  node: 'typescript',
  php: 'php',
  python: 'python',
  ruby: 'ruby',
  typescript: 'typescript',
};
