import type {
  IResolvedDocsOptions,
  IStainlexDocsOptions,
} from '../interfaces/i-stainlex-docs-options.js';

/** What a base path may not hold: whitespace, `?`, `#`, a backslash, an empty segment, or a `.` or `..` segment. */
const invalidBasePath = /[\s?#\\]|\/\/|(^|\/)\.{1,2}(\/|$)/u;

/**
 * Applies the defaults of `stainlexDocs()`: `/api` and a whole-site `llms.txt`.
 *
 * @param options - what the user passed.
 * @returns the options with a base path that has a leading slash and none trailing.
 * @throws {Error} `Docs/InvalidBasePath` when the base path is empty, `/`, or not a plain path.
 */
export function resolveDocsOptions(options: IStainlexDocsOptions): IResolvedDocsOptions {
  const rawBasePath = options.basePath ?? '/api';
  const trimmed = rawBasePath.replace(/^\/+|\/+$/gu, '');
  if (trimmed === '' || invalidBasePath.test(trimmed)) {
    throw new Error(
      `Docs/InvalidBasePath: stainlexDocs({ basePath: ${JSON.stringify(rawBasePath)} }) must be a path such as /api: at least one segment, and no spaces, ?, #, backslash, empty segment or . and .. segment.`,
    );
  }
  return {
    basePath: `/${trimmed}`,
    llmsTxt: options.llmsTxt ?? true,
  };
}
