/** The options of `stainlexDocs()`. */
export interface IStainlexDocsOptions {
  /** Where the reference lives, from the site root. Default `/api`. */
  readonly basePath?: string;
  /** Whether `/llms.txt` lists the whole site. Default `true`; `false` still serves `${basePath}/llms.txt`. */
  readonly llmsTxt?: boolean;
}

/** The options after their defaults, as the routes read them through `virtual:stainlex-docs/options`. */
export interface IResolvedDocsOptions {
  /** Where the reference lives, from the site root, with a leading slash and none trailing. */
  readonly basePath: string;
  /** Whether `/llms.txt` lists the whole site. */
  readonly llmsTxt: boolean;
}

/** What `virtual:stainlex-docs/options` holds: the resolved options and what the plugin read from Starlight's config. */
export interface IRuntimeDocsOptions extends IResolvedDocsOptions {
  /** The site title, for `llms.txt`. */
  readonly siteTitle: string;
  /** The locale codes other than the root locale, whose guides `llms.txt` and the twins leave out. */
  readonly nonRootLocales: readonly string[];
}
