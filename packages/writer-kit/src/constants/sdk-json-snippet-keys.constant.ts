import type { IMethodExampleModel } from '@stainlex/sdk-model';

/**
 * The language SDKJSON keys HTTP snippets and responses by, and that docs-ui routes without a prefix
 * (docs-platform `packages/docs-ui/src/routing.ts:50-52,208@5ae2b1f`).
 */
export const sdkJsonHttpLanguage = 'http';

/** The snippet key of a method's curl snippet (E-17). */
export const sdkJsonCurlSnippetKey = 'http.curl';

/** The key of the PowerShell snippets, after curl's (docs-ui `sdk.tsx:91-92@5ae2b1f`; M20 task 1571). */
export const sdkJsonPowerShellSnippetKey = 'http.powershell';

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

/** The word a numbered example's name starts with, when it has no title (U-5). */
const untitledExampleWord = 'Example';

/**
 * Names a method's `x-stainless-examples` entries, as SDKJSON keys their snippets and responses:
 * `custom:<name>` (F36, D174, U-5).
 *
 * @param examples - the method's examples, in spec order.
 * @returns one name per example, in the same order: its title, else `Example <n>` by its place
 *   among the examples, counting from 1 (UNCONFIRMED: Stainless's name for an untitled example). A
 *   name an earlier example already took gets ` 2`, ` 3`, ... until it is free, so no example's
 *   snippet or response overwrites another's (UNCONFIRMED: Stainless's rule for a repeated title).
 */
export function listSdkJsonExampleNames(examples: readonly IMethodExampleModel[]): string[] {
  const names: string[] = [];
  examples.forEach(({ title }, index) => {
    const name = title ?? `${untitledExampleWord} ${index + 1}`;
    let candidate = name;
    for (let suffix = 2; names.includes(candidate); suffix += 1) {
      candidate = `${name} ${suffix}`;
    }
    names.push(candidate);
  });
  return names;
}
