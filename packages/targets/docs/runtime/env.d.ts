/// <reference types="astro/client" />
/// <reference types="@astrojs/starlight" />

declare module 'virtual:stainlex-docs/options' {
  import type { IRuntimeDocsOptions } from './interfaces/i-stainlex-docs-options.js';

  /** The options `stainlexDocs()` resolved, for the routes and the sidebar middleware. */
  const options: IRuntimeDocsOptions;
  export default options;
}
