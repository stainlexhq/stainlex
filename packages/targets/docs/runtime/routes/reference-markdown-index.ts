import type { GetStaticPaths } from 'astro';

import { listMarkdownPaths } from '../lib/markdown-route.js';

export { GET } from '../lib/markdown-route.js';

/** Serves `<url>/index.md` for every reference page, the HTTP overview included. */
export const getStaticPaths = (): ReturnType<GetStaticPaths> => listMarkdownPaths(true);
