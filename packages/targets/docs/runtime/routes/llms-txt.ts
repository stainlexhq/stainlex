import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import options from 'virtual:stainlex-docs/options';

import type { IGuideEntry } from '../interfaces/i-llms.js';
import { buildLlmsTxt } from '../lib/llms.js';
import { sdk } from '../lib/sdk.js';

/**
 * Serves `/llms.txt` (the guides and the reference) and `<basePath>/llms.txt` (the reference only, for
 * `starlight-llms-txt`'s `optionalLinks`).
 */
export const GET: APIRoute = async ({ routePattern, site }) => {
  const includeGuides = routePattern !== `${options.basePath}/llms.txt`;
  const entries = includeGuides ? await getCollection('docs') : [];
  const guides: IGuideEntry[] = entries
    .filter((entry) => entry.data.draft !== true)
    .filter((entry) => !options.nonRootLocales.some((locale) => entry.id.startsWith(`${locale}/`)))
    .map((entry) => ({
      slug: entry.id,
      title: entry.data.title,
      description: entry.data.description,
    }));
  const text = buildLlmsTxt({
    siteTitle: options.siteTitle,
    sdk,
    basePath: options.basePath,
    guides,
    includeGuides,
    baseUrl: import.meta.env.BASE_URL,
    site: site?.origin,
  });
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
