/** One route `stainlexDocs()` injects. */
export interface IInjectedRoute {
  /** The Astro route pattern, from the site root. */
  readonly pattern: string;
  /** The route module, relative to the runtime root. */
  readonly entrypoint: string;
}
