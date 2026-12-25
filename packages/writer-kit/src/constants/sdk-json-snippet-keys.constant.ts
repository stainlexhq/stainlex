/**
 * The language SDKJSON keys HTTP snippets and responses by, and that docs-ui routes without a prefix
 * (docs-platform `packages/docs-ui/src/routing.ts:50-52,208@5ae2b1f`).
 */
export const sdkJsonHttpLanguage = 'http';

/** The snippet key of a method's curl snippet (E-17). */
export const sdkJsonCurlSnippetKey = 'http.curl';

/** The prefix of a named snippet's or response's key, `custom:<name>` (E-17, U-5). */
export const sdkJsonCustomSnippetPrefix = 'custom:';

/**
 * Gives the snippet key of a language's generated snippets, `<language>.default` (docs-platform
 * `packages/docs-ui/src/routing.ts:50-52@5ae2b1f`, E-17).
 *
 * @param language - the snippet language, such as `typescript`.
 * @returns the key, such as `typescript.default`.
 */
export function toSdkJsonSnippetKey(language: string): string {
  return `${language}.default`;
}
