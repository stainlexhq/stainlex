/// <reference types="astro/client" />
/// <reference types="@astrojs/starlight" />

declare module 'virtual:stainlex-docs/options' {
  /** The options `stainlexDocs()` resolved, for the routes and the sidebar middleware. */
  const options: import('./interfaces/i-stainlex-docs-options.js').IRuntimeDocsOptions;
  export default options;
}
