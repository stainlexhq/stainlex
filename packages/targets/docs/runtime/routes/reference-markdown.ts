import type { GetStaticPaths } from 'astro';

import { listMarkdownPaths } from '../lib/markdown-route.js';

export { GET } from '../lib/markdown-route.js';

/** Serves `<url>.md` for every reference page but the HTTP overview, which `<base>.md` serves. */
export const getStaticPaths = (): ReturnType<GetStaticPaths> => listMarkdownPaths(false);
