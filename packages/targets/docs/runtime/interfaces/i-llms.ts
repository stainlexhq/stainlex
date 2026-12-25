import type { IDocsSdkJson } from './i-docs-sdk-json.js';

/** One guide page, as `llms.txt` lists it. */
export interface IGuideEntry {
  /** The page's slug in the docs collection, for example `getting-started`; `index` for the home page. */
  readonly slug: string;
  /** The page title. */
  readonly title: string;
  /** The page description, when it has one. */
  readonly description?: string;
}

/** What `buildLlmsTxt` needs. */
export interface ILlmsInput {
  /** The site title, the first line. */
  readonly siteTitle: string;
  /** The SDK document. */
  readonly sdk: IDocsSdkJson;
  /** Where the reference lives. */
  readonly basePath: string;
  /** The guides, root locale only. */
  readonly guides: readonly IGuideEntry[];
  /** Whether to list the guides: `false` for the reference-only file. */
  readonly includeGuides: boolean;
  /** `import.meta.env.BASE_URL`. */
  readonly baseUrl: string;
  /** Astro's `site`; links are absolute when it is set. */
  readonly site: string | undefined;
}
