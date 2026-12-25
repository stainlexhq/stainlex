/// <reference types="astro/client" />
/// <reference types="@astrojs/starlight" />

declare module 'virtual:stainlex-docs/options' {
  /** The options `stainlexDocs()` resolved. Read them through `lib/runtime-options.ts`, which gives them their type. */
  const options: unknown;
  export default options;
}
