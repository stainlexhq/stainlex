/** The list most docs tools read samples from (F36). */
export const codeSamplesField = 'x-codeSamples';

/** Its other spelling, which some docs pages use; it is read as {@link codeSamplesField}. */
export const hyphenatedCodeSamplesField = 'x-code-samples';

/** Stainless's own mapping of language to code (F36). */
export const snippetsField = 'x-stainless-snippets';

/** ReadMe's extension, and its two keys: the languages shown, and the code of each. */
export const readmeField = 'x-readme';
export const readmeLanguagesField = 'samples-languages';
export const readmeSamplesField = 'code-samples';

/**
 * The same setting as an extension of its own, on an operation or at the root. ReadMe reads it only
 * where `x-readme` lacks the key (`getExtension`, https://github.com/readmeio/oas
 * `packages/oas/src/extensions.ts`, read 2026-12-26). The one for the code is
 * {@link hyphenatedCodeSamplesField}.
 */
export const readmeLanguagesExtension = 'x-samples-languages';
