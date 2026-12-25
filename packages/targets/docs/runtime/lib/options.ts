import type {
  IResolvedDocsOptions,
  IStainlexDocsOptions,
} from '../interfaces/i-stainlex-docs-options.js';

/**
 * Applies the defaults of `stainlexDocs()`: `/api` and a whole-site `llms.txt`.
 *
 * @param options - what the user passed.
 * @returns the options with a base path that has a leading slash and none trailing.
 */
export function resolveDocsOptions(options: IStainlexDocsOptions): IResolvedDocsOptions {
  const rawBasePath = options.basePath ?? '/api';
  return {
    basePath: `/${rawBasePath.replace(/^\/+|\/+$/gu, '')}`,
    llmsTxt: options.llmsTxt ?? true,
  };
}
