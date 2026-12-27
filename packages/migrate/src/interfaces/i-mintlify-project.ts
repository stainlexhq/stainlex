/**
 * What the Mintlify importer reads from a `docs.json` or `mint.json` (Mintlify settings reference,
 * https://www.mintlify.com/docs/organize/settings-api, retrieved 2026-12-24).
 */
export interface IMintlifyProject {
  /** `name`, the site's name, or `null` when the file has none. */
  name: string | null;
  /** Whether the file has an `api` block. */
  hasApiBlock: boolean;
  /** Whether `$schema` names Mintlify. */
  declaresMintlifySchema: boolean;
  /** The OpenAPI sources `api.openapi` names (a string, a list, or the object form's `source`), in order; paths or URLs. */
  specSources: readonly string[];
  /** The Overlay documents the object form's `overlays` lists, in order; paths or URLs. */
  overlaySources: readonly string[];
  /** `api.examples.languages`, in order. */
  exampleLanguages: readonly string[];
  /** The top-level settings that are site content or look (navigation, theme, colors, footer), in file order. */
  siteKeys: readonly string[];
  /** The `api` settings that only change Mintlify's pages (playground, params, mdx, url, the object form's `directory`), in file order. */
  docsOnlyApiKeys: readonly string[];
}
