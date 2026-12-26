import resolvedOptions from 'virtual:stainlex-docs/options';

import type { IRuntimeDocsOptions } from '../interfaces/i-stainlex-docs-options.js';

/**
 * The options `stainlexDocs()` resolved, for the routes and the sidebar middleware. The virtual module holds what
 * `index.ts` wrote into it from an `IRuntimeDocsOptions`, which is why the type can be stated here.
 */
export const options = resolvedOptions as IRuntimeDocsOptions;
