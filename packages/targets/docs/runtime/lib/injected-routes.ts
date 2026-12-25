import type { IInjectedRoute } from '../interfaces/i-injected-route.js';

/**
 * Lists the routes the integration injects: the reference pages, their Markdown twins (`<url>.md` and
 * `<url>/index.md`, plus `<basePath>.md` for the overview, which a rest parameter cannot express), and `llms.txt`.
 * No root `/[...slug].md` is injected, so a twin plugin for the guides does not collide with it.
 *
 * @param basePath - where the reference lives.
 * @param llmsTxt - whether `/llms.txt` lists the whole site; the reference-only `${basePath}/llms.txt` is always injected.
 * @returns the routes, in injection order.
 */
export function listInjectedRoutes(basePath: string, llmsTxt: boolean): IInjectedRoute[] {
  const llmsRoute = (pattern: string): IInjectedRoute => ({
    pattern,
    entrypoint: 'routes/llms-txt.ts',
  });
  return [
    { pattern: `${basePath}/[...slug]`, entrypoint: 'routes/reference.astro' },
    { pattern: `${basePath}/[...slug].md`, entrypoint: 'routes/reference-markdown.ts' },
    { pattern: `${basePath}/[...slug]/index.md`, entrypoint: 'routes/reference-markdown-index.ts' },
    { pattern: `${basePath}.md`, entrypoint: 'routes/reference-markdown.ts' },
    ...(llmsTxt ? [llmsRoute('/llms.txt')] : []),
    llmsRoute(`${basePath}/llms.txt`),
  ];
}
